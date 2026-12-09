import Link from "next/link";
import { Paperclip, UserX } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { ReviewForm } from "@/components/review-form";
import { getSession } from "@/lib/session";
import { formatDateTime, formatNumber, formatPct } from "@/lib/format";
import { normaliseMilestone, type MilestoneRow } from "@/lib/status";

interface PendingRow {
  id: string;
  milestone_id: string;
  metric_value: string | null;
  note: string | null;
  created_at: string;
  submitted_by: string | null;
  evidence: { id: string; storage_path: string; mime_type: string; has_consent: boolean }[];
  milestones: { project_id: string };
}

export default async function ApprovalsPage() {
  const { supabase, ctx } = await getSession();
  const staffProjects = Object.entries(ctx.roles).filter(([, r]) => r === "partnerships").map(([id]) => id);

  if (!ctx.isAdmin && staffProjects.length === 0) {
    return (
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Approvals</h1>
        <p className="mt-2 text-sm text-muted-foreground">Only the Partnerships team on a project can approve updates.</p>
      </div>
    );
  }

  let query = supabase
    .from("progress_updates")
    .select("id, milestone_id, metric_value, note, created_at, submitted_by, evidence(id, storage_path, mime_type, has_consent), milestones!inner(project_id)")
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (!ctx.isAdmin) query = query.in("milestones.project_id", staffProjects);
  const { data } = await query;
  const rows = (data ?? []) as unknown as PendingRow[];

  const milestoneIds = Array.from(new Set(rows.map((r) => r.milestone_id)));
  const submitterIds = Array.from(new Set(rows.map((r) => r.submitted_by).filter(Boolean))) as string[];
  const paths = rows.flatMap((r) => r.evidence.map((e) => e.storage_path));

  const [{ data: ms }, { data: people }, signedRes] = await Promise.all([
    milestoneIds.length
      ? supabase.from("milestone_status").select("*").in("milestone_id", milestoneIds)
      : Promise.resolve({ data: [] }),
    submitterIds.length
      ? supabase.from("profiles").select("id, full_name").in("id", submitterIds)
      : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    paths.length ? supabase.storage.from("evidence").createSignedUrls(paths, 600) : Promise.resolve({ data: [] }),
  ]);

  const milestone = new Map<string, MilestoneRow>(
    (ms ?? []).map((m) => normaliseMilestone(m as Record<string, unknown>)).map((m) => [m.milestone_id, m]),
  );
  const nameOf = new Map((people ?? []).map((p) => [p.id, p.full_name]));
  const signed = new Map<string, string>();
  for (const s of (signedRes.data ?? []) as { path: string | null; signedUrl: string }[]) {
    if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
  }

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Approvals</h1>
        <p className="text-sm text-muted-foreground">
          Field updates waiting for you. Only approved figures count toward milestones and donor editions.
        </p>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        {rows.map((u) => {
          const m = milestone.get(u.milestone_id);
          const value = Number(u.metric_value ?? 0);
          const after = m?.target_value ? ((m.approved_actual ?? 0) + value) / m.target_value : null;
          return (
            <Card key={u.id} className="gap-3 py-4">
              <CardHeader className="px-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      +{formatNumber(value)} {m?.metric_unit} · {m?.title}
                    </CardTitle>
                    <CardDescription>
                      <Link href={`/projects/${u.milestones.project_id}`} className="hover:underline">
                        {m?.project_title}
                      </Link>{" "}
                      · {m?.donor_name}
                    </CardDescription>
                  </div>
                  {m && <StatusBadge status={m.status} />}
                </div>
              </CardHeader>
              <CardContent className="space-y-3 px-4">
                {u.note && <p className="text-sm">{u.note}</p>}
                {m?.target_value != null && (
                  <p className="rounded-md bg-muted p-2 text-sm">
                    If approved: {formatNumber((m.approved_actual ?? 0) + value)} of {formatNumber(m.target_value)}{" "}
                    {m.metric_unit} <span className="text-muted-foreground">({formatPct(m.progress ?? 0)} → {formatPct(after)})</span>
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>
                    {nameOf.get(u.submitted_by ?? "") ?? "Ops Manager"} · {formatDateTime(u.created_at)}
                  </span>
                  {u.evidence.map((e) =>
                    signed.get(e.storage_path) ? (
                      <a
                        key={e.id}
                        href={signed.get(e.storage_path)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 hover:bg-accent"
                      >
                        <Paperclip className="size-3" aria-hidden />
                        {e.mime_type === "application/pdf" ? "PDF" : "Photo"}
                        {e.mime_type !== "application/pdf" && !e.has_consent ? " (no consent: internal only)" : ""}
                      </a>
                    ) : null,
                  )}
                  {u.evidence.length === 0 && <span>No evidence attached</span>}
                </div>
                {u.submitted_by === ctx.userId ? (
                  <p className="flex items-start gap-2 rounded-md border border-dashed p-2 text-sm text-muted-foreground">
                    <UserX className="mt-0.5 size-4 shrink-0" aria-hidden />
                    You submitted this update, so someone else must review it: another Partnerships member on this project or an admin.
                    Nobody approves their own figures.
                  </p>
                ) : (
                  <ReviewForm updateId={u.id} />
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
      {rows.length === 0 && (
        <Card className="py-10">
          <CardContent className="text-center text-sm text-muted-foreground">All caught up: nothing waiting for approval.</CardContent>
        </Card>
      )}
    </>
  );
}

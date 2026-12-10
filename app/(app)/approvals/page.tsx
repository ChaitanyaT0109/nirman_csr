import { redirect } from "next/navigation";
import Link from "next/link";
import { Paperclip, UserX } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { ReviewForm } from "@/components/review-form";
import { getSession, landingPath } from "@/lib/session";
import { formatDateTime, formatNumber, formatPct } from "@/lib/format";
import { normaliseMilestone, type MilestoneRow, type MilestoneStatus } from "@/lib/status";

const REPORTED: Record<NonNullable<PendingRow["reported_status"]>, MilestoneStatus> = {
  on_track: "on_track",
  at_risk: "at_risk",
  delayed: "delayed",
  completed: "complete",
};

interface PendingRow {
  id: string;
  milestone_id: string;
  metric_value: string | null;
  value_form: "exact" | "qualified" | "status";
  reported_status: "on_track" | "at_risk" | "delayed" | "completed" | null;
  reported_text: string | null;
  period_month: string;
  note: string | null;
  created_at: string;
  submitted_by: string | null;
  evidence: { id: string; storage_path: string; mime_type: string; has_consent: boolean }[];
  milestones: { project_id: string };
}

export default async function ApprovalsPage() {
  const { supabase, ctx } = await getSession();
  const staffProjects = Object.entries(ctx.roles).filter(([, r]) => r === "partnerships").map(([id]) => id);

  if (!ctx.isAdmin && staffProjects.length === 0) redirect(landingPath(ctx));

  // Filter to my projects here: an .in() list of hundreds of project ids would overflow the URL
  const staffSet = new Set(staffProjects);
  const { data } = await supabase
    .from("progress_updates")
    .select(
      "id, milestone_id, metric_value, value_form, reported_status, reported_text, period_month, note, created_at, submitted_by, evidence(id, storage_path, mime_type, has_consent), milestones!inner(project_id)",
    )
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(1000);
  const rows = ((data ?? []) as unknown as PendingRow[]).filter(
    (r) => ctx.isAdmin || staffSet.has((r as unknown as { milestones: { project_id: string } }).milestones.project_id),
  );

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
      <h1 className="text-2xl font-semibold tracking-tight">Approvals</h1>

      <div className="grid gap-3 xl:grid-cols-2">
        {rows.map((u) => {
          const m = milestone.get(u.milestone_id);
          const hasFigure = u.value_form === "exact" && u.metric_value != null;
          const value = Number(u.metric_value ?? 0);
          const after = hasFigure && m?.target_value ? ((m.approved_actual ?? 0) + value) / m.target_value : null;
          const month = new Date(`${u.period_month}T00:00:00+05:30`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
          return (
            <Card key={u.id} className="gap-3 py-4">
              <CardHeader className="px-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      {hasFigure && `+${formatNumber(value)} ${m?.metric_unit ?? ""} · `}
                      {m?.title}
                    </CardTitle>
                    <CardDescription>
                      <Link href={`/projects/${u.milestones.project_id}`} className="hover:underline">
                        {m?.project_title}
                      </Link>{" "}
                      · {month}
                    </CardDescription>
                  </div>
                  {u.reported_status ? <StatusBadge status={REPORTED[u.reported_status]} /> : m && <StatusBadge status={m.status} />}
                </div>
              </CardHeader>
              <CardContent className="space-y-3 px-4">
                {u.note && <p className="text-sm">{u.note}</p>}
                {u.reported_text && <p className="text-sm font-medium">{u.reported_text}</p>}
                {hasFigure && m?.target_value != null && (
                  <p className="rounded-md bg-muted p-2 text-sm">
                    If approved: {formatNumber((m.approved_actual ?? 0) + value)} of {formatNumber(m.target_value)}{" "}
                    {m.metric_unit} <span className="text-muted-foreground">(from {formatPct(m.progress ?? 0)} to {formatPct(after)})</span>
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

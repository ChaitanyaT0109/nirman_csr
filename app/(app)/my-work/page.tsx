import { redirect } from "next/navigation";
import Link from "next/link";
import { CornerDownLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge, UpdateStateBadge } from "@/components/status-badge";
import { MilestoneProgress } from "@/components/milestone-progress";
import { getSession, landingPath } from "@/lib/session";
import { openReturnedUpdates } from "@/lib/queries";
import { daysUntil, formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { normaliseMilestone, STATUS_META } from "@/lib/status";
import { selectAll } from "@/lib/portfolio";

interface MyUpdate {
  id: string;
  metric_value: string | null;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  review_note: string | null;
  created_at: string;
  milestone_id: string;
  milestones: { title: string; project_id: string; projects: { title: string } | null; metrics: { unit: string } | null };
}

export default async function MyWorkPage() {
  const { supabase, ctx } = await getSession();
  const opsProjects = Object.entries(ctx.roles).filter(([, r]) => r === "operations").map(([id]) => id);

  if (opsProjects.length === 0) redirect(landingPath(ctx));

  const opsSet = new Set(opsProjects);
  const [msData, { data: mine }, returned] = await Promise.all([
    // Paged and filtered here: an Ops lead can have hundreds of projects and thousands of line items
    selectAll<Record<string, unknown>>((f, t) =>
      supabase.from("milestone_status").select("*").eq("is_reference", false).eq("is_tracked", true).neq("status", "complete").order("due_date").range(f, t),
    ),
    supabase
      .from("progress_updates")
      .select("id, metric_value, note, status, review_note, created_at, milestone_id, milestones(title, project_id, projects(title), metrics(unit))")
      .eq("submitted_by", ctx.userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false }),
    openReturnedUpdates(supabase, ctx.userId),
  ]);

  const pending = (mine ?? []) as unknown as MyUpdate[];
  const open = msData
    .map(normaliseMilestone)
    .filter((m) => opsSet.has(m.project_id) && m.status !== "complete" && m.project_status !== "completed" && m.project_status !== "cancelled")
    .sort((a, b) => {
      const r = STATUS_META[a.status].rank - STATUS_META[b.status].rank;
      return r !== 0 ? r : (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");
    });
  const tasks = open.slice(0, 40);

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">My work</h1>

      {returned.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Returned for changes ({returned.length})</h2>
          {returned.map((u) => (
            <Card key={u.id} className="gap-2 border-status-delayed/40 py-4">
              <CardHeader className="px-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-base">{u.milestones.title}</CardTitle>
                  <UpdateStateBadge status="rejected" />
                </div>
                <CardDescription>
                  {u.milestones.projects?.title} · you submitted {formatNumber(u.metric_value)} {u.milestones.metrics?.unit} on{" "}
                  {formatDateTime(u.created_at)}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 px-4">
                <p className="rounded-md bg-muted p-2 text-sm">
                  <span className="font-medium">Reviewer&apos;s note:</span> {u.review_note ?? "No reason given."}
                </p>
                <Button asChild size="sm">
                  <Link href={`/updates/new?project=${u.milestones.project_id}&milestone=${u.milestone_id}&revise=${u.id}`}>
                    <CornerDownLeft aria-hidden /> Revise and resubmit
                  </Link>
                </Button>
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">
          Most urgent line items{" "}
          <span className="text-sm font-normal text-muted-foreground">
            ({tasks.length} of {open.length} open)
          </span>
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          {tasks.map((m) => {
            const d = daysUntil(m.due_date);
            return (
              <Card key={m.milestone_id} className="gap-3 py-4">
                <CardHeader className="px-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{m.title}</CardTitle>
                      <CardDescription>
                        <Link href={`/projects/${m.project_id}`} className="hover:underline">
                          {m.project_title}
                        </Link>{" "}
                        · due {formatDate(m.due_date)}
                        {d !== null && (d < 0 ? ` (${-d} days late)` : ` (in ${d} days)`)}
                      </CardDescription>
                    </div>
                    <StatusBadge status={m.status} />
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 px-4">
                  {m.kind === "number" && m.target_value != null ? (
                    <MilestoneProgress row={m} />
                  ) : (
                    m.latest_note && <p className="line-clamp-2 text-sm text-muted-foreground">“{m.latest_note}”</p>
                  )}
                  <Button asChild size="sm" variant="outline" className="h-11 w-full sm:h-8 sm:w-auto">
                    <Link href={`/updates/new?project=${m.project_id}&milestone=${m.milestone_id}`}>Log update</Link>
                  </Button>
                </CardContent>
              </Card>
            );
          })}
          {tasks.length === 0 && <p className="text-sm text-muted-foreground">Nothing open. Nice work.</p>}
        </div>
      </section>

      {pending.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Waiting for approval ({pending.length})</h2>
          <Card className="py-2">
            <CardContent className="divide-y px-4">
              {pending.map((u) => (
                <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>
                    <span className="font-medium tabular-nums">
                      {formatNumber(u.metric_value)} {u.milestones.metrics?.unit}
                    </span>{" "}
                    · {u.milestones.title}
                  </span>
                  <span className="text-xs text-muted-foreground">{formatDateTime(u.created_at)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </section>
      )}
    </>
  );
}

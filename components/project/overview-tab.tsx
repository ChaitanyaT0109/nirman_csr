import Link from "next/link";
import { CalendarClock, ChevronRight, FileText, ListChecks, Wallet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge, STATUS_ICONS } from "@/components/status-badge";
import { tabHref } from "@/components/project/tab-nav";
import { placeOf, type ProjectInfo, type Supabase } from "@/components/project/types";
import { daysUntil, formatDate, formatINR, formatNumber } from "@/lib/format";
import { projectHealth, RAG_STATUS, statusMeta, suggestRag, type MilestoneRow } from "@/lib/status";
import { verticalLabel } from "@/lib/verticals";
import { cn } from "@/lib/utils";

const TYPE_LABEL: Record<string, string> = { new: "New", renewal: "Renewal", multi_year: "Multi-year" };

/** The project at a glance: status and why, four numbers, key facts, latest reports. */
export async function OverviewTab({
  supabase,
  project,
  milestones,
  donorNames,
  team,
  names,
  spent,
  canSeeMoney,
  statusAction,
}: {
  supabase: Supabase;
  project: ProjectInfo;
  milestones: MilestoneRow[];
  donorNames: string[];
  team: { partnerships: string[]; operations: string[] } | null;
  names: Map<string, string>;
  spent: number | null;
  canSeeMoney: boolean;
  /** Partnerships: the Set status button */
  statusAction?: React.ReactNode;
}) {
  const id = project.id;
  const { data: reportData } = await supabase
    .from("donor_reports")
    .select("id, period_label, revision, issued_at, origin")
    .eq("project_id", id)
    .order("issued_at", { ascending: false })
    .limit(6);
  const reports = (reportData ?? []) as { id: string; period_label: string; revision: number; issued_at: string; origin: string }[];

  const health = projectHealth(project);
  const tracked = milestones.filter((m) => m.is_tracked && m.status !== "reference");
  const done = tracked.filter((m) => m.status === "complete").length;
  const late = tracked.filter((m) => m.status === "delayed").length;
  const risky = tracked.filter((m) => m.status === "at_risk").length;
  const open = tracked.filter((m) => m.status !== "complete" && m.due_date);
  const upcoming = open.filter((m) => (daysUntil(m.due_date) ?? -1) >= 0).sort((a, b) => a.due_date!.localeCompare(b.due_date!));
  const next = upcoming[0] ?? open.sort((a, b) => a.due_date!.localeCompare(b.due_date!))[0] ?? null;
  const nextDays = next ? daysUntil(next.due_date) : null;
  const budget = project.budget_inr == null ? null : Number(project.budget_inr);
  const usedPct = budget && spent != null ? Math.round((spent / budget) * 100) : null;
  const lastReport = reports[0] ?? null;
  const attention = tracked.filter((m) => m.status === "delayed" || m.status === "at_risk").slice(0, 5);
  const suggestion = project.is_reference ? null : suggestRag(milestones);
  const suggested = suggestion === "complete" ? "complete" : suggestion ? RAG_STATUS[suggestion] : null;
  const live = project.status !== "completed" && project.status !== "cancelled";

  const facts: [string, React.ReactNode][] = [
    ["Vertical", verticalLabel(project.vertical)],
    ["Programme", project.program],
    ["Place", placeOf(project) || "—"],
    ["People reached", project.beneficiaries != null ? formatNumber(project.beneficiaries) : "—"],
    ["Period", project.start_date || project.end_date ? `${formatDate(project.start_date)} – ${formatDate(project.end_date)}` : "—"],
    ["Type", project.project_type ? `${TYPE_LABEL[project.project_type] ?? project.project_type}${project.started_fy ? ` · since ${project.started_fy}` : ""}` : project.started_fy ?? "—"],
    [donorNames.length > 1 ? "Donors" : "Donor", donorNames.join(", ") || "—"],
  ];
  if (team) {
    facts.push(["Partnerships", team.partnerships.join(", ") || "Not assigned"]);
    facts.push(["Operations", team.operations.join(", ") || "Not assigned"]);
  }

  return (
    <div className="space-y-6">
      {!project.is_reference && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryCard
            href={tabHref(id, "items")}
            icon={ListChecks}
            label="Line items done"
            value={tracked.length ? `${done} of ${tracked.length}` : "None yet"}
            hint={late || risky ? [late && `${late} delayed`, risky && `${risky} at risk`].filter(Boolean).join(" · ") : tracked.length ? "Nothing late" : undefined}
            tone={late ? "bad" : risky ? "warn" : undefined}
          />
          <SummaryCard
            href={tabHref(id, "items")}
            icon={CalendarClock}
            label="Next due"
            value={next ? formatDate(next.due_date) : "—"}
            hint={next ? `${next.title}${nextDays != null && nextDays < 0 ? ` · ${-nextDays} days late` : ""}` : "No open line items"}
            tone={nextDays != null && nextDays < 0 ? "bad" : undefined}
          />
          <SummaryCard
            href={canSeeMoney ? tabHref(id, "money") : undefined}
            icon={Wallet}
            label="Money used"
            value={usedPct != null ? `${usedPct}%` : "—"}
            hint={usedPct != null ? `${formatINR(spent)} of ${formatINR(budget)}` : "No finance data"}
            tone={usedPct != null && usedPct > 100 ? "bad" : undefined}
          />
          <SummaryCard
            href={lastReport && lastReport.origin === "app" ? `/reports/${lastReport.id}` : undefined}
            icon={FileText}
            label="Last report"
            value={lastReport ? lastReport.period_label : "None yet"}
            hint={lastReport ? (lastReport.origin === "app" ? `Issued ${formatDate(lastReport.issued_at)}` : "Marked sent in the Ops tracker") : undefined}
          />
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="gap-4 lg:col-span-3">
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-base">Status</CardTitle>
            {statusAction}
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={health} className="px-2.5 py-1 text-sm" />
                {project.rag_set_at && (
                  <span className="text-xs text-muted-foreground">
                    Set {formatDate(project.rag_set_at)}
                    {project.rag_set_by && names.get(project.rag_set_by) ? ` by ${names.get(project.rag_set_by)}` : ""}
                  </span>
                )}
              </div>
              {project.rag_reason && live && <p className="text-sm">{project.rag_reason}</p>}
              {!project.rag && live && !project.is_reference && <p className="text-sm text-muted-foreground">No status set yet.</p>}
              {team && live && suggested && suggested !== health && (
                <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  Line items suggest <StatusBadge status={suggested} />
                </p>
              )}
            </div>

            {attention.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Needs attention</h3>
                <ul className="divide-y rounded-lg border">
                  {attention.map((m) => {
                    const Icon = STATUS_ICONS[m.status];
                    return (
                      <li key={m.milestone_id}>
                        <Link
                          href={tabHref(id, "items")}
                          className="flex items-start gap-2.5 px-3 py-2.5 text-sm transition-colors hover:bg-accent/60 focus-visible:bg-accent focus-visible:outline-none"
                        >
                          <Icon className={cn("mt-0.5 size-4 shrink-0", statusMeta(m.status).className.split(" ")[0])} aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium">
                              {m.title} <span className="sr-only">({statusMeta(m.status).label})</span>
                            </span>
                            {m.latest_note && <span className="line-clamp-1 text-xs text-muted-foreground">{m.latest_note}</span>}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">{formatDate(m.due_date)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {project.notes && <p className="text-sm text-muted-foreground">{project.notes}</p>}
          </CardContent>
        </Card>

        <Card className="gap-4 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Key facts</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              {facts.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="min-w-0 break-words">{v}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </div>

      {!project.is_reference && (
        <Card className="gap-3">
          <CardHeader>
            <CardTitle className="text-base">Reports</CardTitle>
          </CardHeader>
          <CardContent>
            {reports.length === 0 ? (
              <p className="text-sm text-muted-foreground">No reports yet.</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {reports.map((r) =>
                  r.origin === "app" ? (
                    <li key={r.id}>
                      <Link
                        href={`/reports/${r.id}`}
                        className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-accent/60"
                      >
                        <span className="min-w-0 truncate">
                          {r.period_label} <span className="text-muted-foreground">· Edition {String(r.revision).padStart(2, "0")}</span>
                        </span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      </Link>
                    </li>
                  ) : (
                    <li key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-sm">
                      <span className="min-w-0 truncate">{r.period_label}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">Ops tracker</span>
                    </li>
                  ),
                )}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function SummaryCard({
  href,
  icon: Icon,
  label,
  value,
  hint,
  tone,
}: {
  href?: string;
  icon: typeof Wallet;
  label: string;
  value: string;
  hint?: string;
  tone?: "warn" | "bad";
}) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Icon className="size-4" aria-hidden /> {label}
        </span>
        {href && <ChevronRight className="size-4 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />}
      </span>
      <span className="mt-2 block truncate text-xl font-semibold tabular-nums">{value}</span>
      {hint && (
        <span
          className={cn(
            "mt-0.5 block truncate text-xs text-muted-foreground",
            tone === "bad" && "text-status-delayed",
            tone === "warn" && "text-status-at-risk",
          )}
        >
          {hint}
        </span>
      )}
    </>
  );
  const cls = "group block min-w-0 rounded-xl border bg-card p-4 shadow-xs";
  return href ? (
    <Link href={href} className={cn(cls, "transition-all hover:border-primary/40 hover:shadow-md focus-visible:border-ring focus-visible:outline-none")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

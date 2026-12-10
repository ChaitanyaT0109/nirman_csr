import Link from "next/link";
import { CalendarDays, ChevronRight, List, Paperclip, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DetailPopup } from "@/components/detail-popup";
import { StatusBadge, STATUS_ICONS, UpdateStateBadge } from "@/components/status-badge";
import { MilestoneProgress } from "@/components/milestone-progress";
import { SourceLink, type SourceInfo } from "@/components/source-link";
import { AddLineItemDialog, EditLineItemDialog } from "@/components/line-item-dialog";
import { changeLines } from "@/lib/workflow";
import {
  ConfirmItemsDialog,
  DecideChangeDialog,
  ProposeChangeDialog,
  SendToOpsButton,
  WithdrawChangeButton,
} from "@/components/workflow-dialogs";
import { tabHref } from "@/components/project/tab-nav";
import type { ProjectInfo, Supabase } from "@/components/project/types";
import { namesFor } from "@/lib/queries";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { statusMeta, sortByRisk, type MilestoneRow, type MilestoneStatus } from "@/lib/status";
import type { LineItemValues, MetricOption } from "@/lib/line-items";
import { cn } from "@/lib/utils";

interface UpdateRow {
  id: string;
  milestone_id: string;
  origin: "live_entry" | "public_import" | "spreadsheet_import";
  value_form: "exact" | "qualified" | "status";
  metric_value: string | null;
  reported_text: string | null;
  reported_status: "on_track" | "at_risk" | "delayed" | "completed" | null;
  period_month: string;
  note: string | null;
  locator: string | null;
  status: "pending" | "approved" | "rejected";
  review_note: string | null;
  created_at: string;
  submitted_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  sources: SourceInfo | null;
  evidence: { id: string; storage_path: string; mime_type: string }[];
}

interface PendingChange {
  id: string;
  milestone_id: string;
  old_start_date: string | null;
  new_start_date: string | null;
  old_due_date: string | null;
  new_due_date: string | null;
  old_target_value: string | null;
  new_target_value: string | null;
  reason: string;
  raised_by: string;
  raised_at: string;
}

const ORIGIN_LABEL = {
  live_entry: "In app",
  public_import: "Published reference",
  spreadsheet_import: "Ops tracker",
} as const;

const REPORTED: Record<NonNullable<UpdateRow["reported_status"]>, MilestoneStatus> = {
  on_track: "on_track",
  at_risk: "at_risk",
  delayed: "delayed",
  completed: "complete",
};

const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

/** Indian financial year (April–March) that contains a date, as its starting year. */
function fyOf(d: string) {
  const [y, m] = d.split("-").map(Number);
  return m >= 4 ? y : y - 1;
}
const fyLabel = (y: number) => `FY ${y}-${String((y + 1) % 100).padStart(2, "0")}`;
const monthKey = (fy: number, i: number) => {
  const m = ((i + 3) % 12) + 1;
  const y = i < 9 ? fy : fy + 1;
  return `${y}-${String(m).padStart(2, "0")}-01`;
};
const monthLabel = (d: string) =>
  new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function todayIST() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** Line items: a list (click one for its full history) or a month-by-month grid like the Ops tracker. */
export async function ItemsTab({
  supabase,
  project,
  milestones,
  view,
  fyParam,
  isOps,
  editable,
  userId,
}: {
  supabase: Supabase;
  project: ProjectInfo;
  milestones: MilestoneRow[];
  view: "list" | "months";
  fyParam: string | undefined;
  isOps: boolean;
  editable: boolean;
  userId: string;
}) {
  const id = project.id;
  const [{ data: updData }, { data: rawItems }, { data: metricData }, { data: targetData }, { data: changeData }] = await Promise.all([
    supabase
      .from("progress_updates")
      .select(
        "id, milestone_id, origin, value_form, metric_value, reported_text, reported_status, period_month, note, locator, status, review_note, created_at, submitted_by, reviewed_by, reviewed_at, sources(publisher, title, url), evidence(id, storage_path, mime_type)",
      )
      .in(
        "milestone_id",
        milestones.map((m) => m.milestone_id),
      )
      .order("period_month", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1000),
    editable
      ? supabase.from("milestones").select("id, title, metric_id, start_date, due_date, target_value, scope_label, period_label").eq("project_id", id)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    editable ? supabase.from("metrics").select("id, name, unit").eq("project_id", id).order("name") : Promise.resolve({ data: [] as MetricOption[] }),
    project.is_reference
      ? supabase.from("milestones").select("id, target_locator, sources(publisher, title, url)").eq("project_id", id)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    editable || isOps
      ? supabase
          .from("change_requests")
          .select("id, milestone_id, old_start_date, new_start_date, old_due_date, new_due_date, old_target_value, new_target_value, reason, raised_by, raised_at")
          .eq("project_id", id)
          .eq("kind", "line_item")
          .eq("status", "pending")
          .order("raised_at")
      : Promise.resolve({ data: [] as PendingChange[] }),
  ]);
  const pending = (changeData ?? []) as PendingChange[];
  const pendingByItem = new Map(pending.map((c) => [c.milestone_id, c]));

  const updates = (updData ?? []) as unknown as UpdateRow[];
  const byItem = new Map<string, UpdateRow[]>();
  for (const u of updates) byItem.set(u.milestone_id, [...(byItem.get(u.milestone_id) ?? []), u]);

  const itemValues = new Map<string, LineItemValues>(
    ((rawItems ?? []) as Record<string, unknown>[]).map((r) => [
      r.id as string,
      {
        id: r.id as string,
        title: r.title as string,
        metric_id: r.metric_id as string,
        start_date: (r.start_date as string | null) ?? null,
        due_date: (r.due_date as string | null) ?? null,
        target_value: r.target_value == null ? null : Number(r.target_value),
        scope_label: (r.scope_label as string | null) ?? null,
        period_label: (r.period_label as string | null) ?? null,
        updates: byItem.get(r.id as string)?.length ?? 0,
      },
    ]),
  );
  const targetSource = new Map(
    ((targetData ?? []) as Record<string, unknown>[]).map((m) => [
      m.id as string,
      { source: m.sources as unknown as SourceInfo | null, locator: m.target_locator as string | null },
    ]),
  );
  const dialogProps = { projectId: id, projectStart: project.start_date, projectEnd: project.end_date, metrics: (metricData ?? []) as MetricOption[] };

  const sorted = sortByRisk(milestones);
  const drafts = sorted.filter((m) => !m.is_tracked && m.status !== "reference");
  const tracked = sorted.filter((m) => m.is_tracked || m.status === "reference");
  const toCheck = drafts.filter((m) => m.review_state === "draft");
  const canMonthly = !project.is_reference;
  const byId = new Map(milestones.map((m) => [m.milestone_id, m]));

  const toolbar = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {canMonthly ? (
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm" role="group" aria-label="View">
          <ViewLink href={tabHref(id, "items")} on={view === "list"} icon={List} label="List" />
          <ViewLink href={tabHref(id, "items", { view: "months" })} on={view === "months"} icon={CalendarDays} label="Monthly" />
        </div>
      ) : (
        <span />
      )}
      <div className="flex flex-wrap gap-2">
        {editable && toCheck.length > 0 && <SendToOpsButton projectId={id} count={toCheck.length} />}
        {isOps && !project.is_reference && toCheck.length > 0 && (
          <ConfirmItemsDialog projectId={id} items={toCheck.map((m) => ({ id: m.milestone_id, title: m.title, meta: itemMeta(m) }))} />
        )}
        {editable && milestones.length > 0 && <AddLineItemDialog {...dialogProps} />}
      </div>
    </div>
  );

  if (milestones.length === 0) {
    return (
      <div className="space-y-4">
        <Card className="items-center gap-3 border-dashed px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">No line items yet.</p>
          {editable && <AddLineItemDialog {...dialogProps} variant="default" />}
        </Card>
      </div>
    );
  }

  if (view === "months" && canMonthly) {
    return (
      <div className="space-y-4">
        {toolbar}
        <MonthlyGrid projectId={id} items={tracked} updates={updates} fyParam={fyParam} />
      </div>
    );
  }

  // Names and evidence links only for the list view (the pop-ups show who did what)
  const nameOf = await namesFor(
    supabase,
    updates.flatMap((u) => [u.submitted_by, u.reviewed_by]),
  );
  const paths = updates.flatMap((u) => u.evidence.map((e) => e.storage_path));
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data: urls } = await supabase.storage.from("evidence").createSignedUrls(paths, 600);
    for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
  }

  const renderList = (rows: MilestoneRow[], label: string) => (
    <Card className="gap-0 overflow-hidden py-0">
      <ul className="divide-y" aria-label={label}>
        {rows.map((m) => (
          <li key={m.milestone_id} className="flex items-center">
            <DetailPopup
              title={m.title}
              description={itemMeta(m)}
              trigger={
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/60 focus-visible:bg-accent focus-visible:outline-none sm:px-5"
                >
                  <StatusIcon status={m.status} className="hidden size-5 sm:block" />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 font-medium sm:line-clamp-1">{m.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{itemMeta(m)}</span>
                    {m.latest_note && <span className="mt-0.5 line-clamp-1 text-xs text-muted-foreground/90">“{m.latest_note}”</span>}
                  </span>
                  {pendingByItem.has(m.milestone_id) && (
                    <span className="hidden shrink-0 rounded-full bg-status-at-risk/10 px-2 py-0.5 text-xs font-medium text-status-at-risk md:inline">
                      Change suggested
                    </span>
                  )}
                  {m.pending_updates > 0 && (
                    <span className="hidden shrink-0 rounded-full bg-status-at-risk/10 px-2 py-0.5 text-xs font-medium text-status-at-risk md:inline">
                      {m.pending_updates} to approve
                    </span>
                  )}
                  <StatusBadge status={m.status} />
                  <ChevronRight className="hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden />
                </button>
              }
            >
              <ItemDetail
                row={m}
                updates={byItem.get(m.milestone_id) ?? []}
                names={nameOf}
                signed={signed}
                target={targetSource.get(m.milestone_id)}
                logHref={isOps && m.is_tracked && !m.is_reference ? `/updates/new?project=${id}&milestone=${m.milestone_id}` : null}
              />
            </DetailPopup>
            {isOps && !m.is_reference && m.status !== "complete" && !pendingByItem.has(m.milestone_id) && (
              <div className="pr-1">
                <ProposeChangeDialog
                  projectId={id}
                  item={{
                    id: m.milestone_id,
                    title: m.title,
                    kind: m.kind,
                    unit: m.metric_unit,
                    start: m.start_date,
                    due: m.due_date,
                    target: m.target_value == null ? null : Number(m.target_value),
                  }}
                />
              </div>
            )}
            {editable && itemValues.get(m.milestone_id) && (
              <div className="pr-2">
                <EditLineItemDialog {...dialogProps} item={itemValues.get(m.milestone_id)!} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );

  return (
    <div className="space-y-4">
      {toolbar}
      {pending.length > 0 && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <StatusIcon status="at_risk" className="size-4" /> Suggested changes ({pending.length})
          </h2>
          <Card className="gap-0 overflow-hidden border-status-at-risk/30 py-0">
            <ul className="divide-y" aria-label="Suggested changes">
              {pending.map((c) => {
                const item = byId.get(c.milestone_id);
                const lines = changeLines({ ...c, unit: item?.metric_unit });
                return (
                  <li key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:px-5">
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-1 font-medium">{item?.title ?? "Line item"}</p>
                      <p className="text-xs tabular-nums">{lines.join(" · ")}</p>
                      <p className="line-clamp-2 text-xs text-muted-foreground">
                        “{c.reason}” · {formatDate(c.raised_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {(editable || c.raised_by === userId) && <WithdrawChangeButton projectId={id} id={c.id} />}
                      {editable && (
                        <DecideChangeDialog projectId={id} request={{ id: c.id, kind: "line_item", title: item?.title ?? "Line item", lines, reason: c.reason }} />
                      )}
                      {!editable && <span className="self-center text-xs text-muted-foreground">Waiting for Partnerships</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>
        </section>
      )}
      {drafts.length > 0 && (
        <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-sm font-medium">
            <StatusIcon status="draft" className="size-4" /> Not agreed yet ({drafts.length})
            <span className="font-normal text-muted-foreground">· {isOps ? "check each one" : "Ops check these before they are tracked"}</span>
          </h2>
          {renderList(drafts, "Line items not agreed yet")}
        </section>
      )}
      <section className="space-y-2">
        {drafts.length > 0 && <h2 className="text-sm font-medium">Agreed ({tracked.length})</h2>}
        {tracked.length > 0 ? renderList(tracked, "Line items") : <p className="text-sm text-muted-foreground">None agreed yet.</p>}
      </section>
    </div>
  );
}

function ViewLink({ href, on, icon: Icon, label }: { href: string; on: boolean; icon: typeof List; label: string }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={on ? "page" : undefined}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground",
        on && "bg-card text-foreground shadow-xs",
      )}
    >
      <Icon className="size-4" aria-hidden /> {label}
    </Link>
  );
}

function StatusIcon({ status, className }: { status: MilestoneStatus; className?: string }) {
  const Icon = STATUS_ICONS[status];
  return <Icon className={cn("shrink-0", statusMeta(status).className.split(" ")[0], className)} aria-hidden />;
}

function itemMeta(m: MilestoneRow) {
  const what =
    m.kind === "deliverable"
      ? "Deliverable"
      : m.target_value != null
        ? `Target ${formatNumber(m.target_value)} ${m.metric_unit}`
        : m.metric_name;
  const when = m.due_date ? `due ${formatDate(m.due_date)}` : null;
  return [what, m.scope_label, when].filter(Boolean).join(" · ");
}

/** One line item: dates, progress and every update on it, with who submitted and who approved. */
function ItemDetail({
  row,
  updates,
  names,
  signed,
  target,
  logHref,
}: {
  row: MilestoneRow;
  updates: UpdateRow[];
  names: Map<string, string>;
  signed: Map<string, string>;
  target?: { source: SourceInfo | null; locator: string | null };
  logHref: string | null;
}) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={row.status} />
        {row.review_state === "change_proposed" && (
          <span className="rounded-full border border-dashed px-2 py-0.5 text-xs text-muted-foreground">Change proposed</span>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
        <Fact label="Starts" value={formatDate(row.start_date)} />
        <Fact label="Due" value={formatDate(row.due_date)} />
        {row.period_label && <Fact label="Period" value={row.period_label} />}
        {row.agreed_at && <Fact label="Agreed" value={formatDate(row.agreed_at)} />}
      </dl>
      {row.kind === "number" && <MilestoneProgress row={row} />}
      {target?.source && (
        <p className="text-xs text-muted-foreground">
          Target source: <SourceLink source={target.source} locator={target.locator} />
        </p>
      )}
      {logHref && (
        <Button asChild size="sm">
          <Link href={logHref}>
            <Plus aria-hidden /> Log progress
          </Link>
        </Button>
      )}

      <section className="space-y-3">
        <h3 className="text-sm font-semibold">Updates ({updates.length})</h3>
        {updates.length === 0 ? (
          <p className="text-sm text-muted-foreground">No updates yet.</p>
        ) : (
          <ol className="space-y-4 border-l pl-4">
            {updates.map((u) => (
              <li key={u.id} className="relative space-y-1">
                <span className="absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-background bg-muted-foreground/60" aria-hidden />
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">{monthLabel(u.period_month)}</span>
                  <span>· {ORIGIN_LABEL[u.origin]}</span>
                  {u.origin === "live_entry" && u.status !== "approved" && <UpdateStateBadge status={u.status} />}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  {u.reported_status && <StatusBadge status={REPORTED[u.reported_status]} />}
                  {u.value_form === "exact" && u.metric_value != null && (
                    <span className="font-semibold tabular-nums">
                      {formatNumber(u.metric_value)} {row.metric_unit !== "done" ? row.metric_unit : ""}
                    </span>
                  )}
                  {u.value_form === "qualified" && u.reported_text && <span className="font-semibold">“{u.reported_text}”</span>}
                </div>
                {u.note && <p className="text-sm whitespace-pre-line">{u.note}</p>}
                {u.status === "rejected" && u.review_note && (
                  <p className="rounded-md border border-status-delayed/30 bg-status-delayed/5 p-2 text-sm">Returned: {u.review_note}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {u.origin === "live_entry" && (
                    <span>
                      {names.get(u.submitted_by ?? "") ?? "Team member"}, {formatDateTime(u.created_at)}
                      {u.status === "pending"
                        ? " · waiting for approval"
                        : ` · ${u.status === "approved" ? "approved" : "returned"} by ${names.get(u.reviewed_by ?? "") ?? "Partnerships"}, ${formatDateTime(u.reviewed_at)}`}
                    </span>
                  )}
                  <SourceLink source={u.sources} locator={u.locator} />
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
                      </a>
                    ) : null,
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Line items × months (April–March), each cell the month's approved status and note, like the Ops sheet. */
function MonthlyGrid({
  projectId,
  items,
  updates,
  fyParam,
}: {
  projectId: string;
  items: MilestoneRow[];
  updates: UpdateRow[];
  fyParam: string | undefined;
}) {
  const today = todayIST();
  const currentFy = fyOf(today);
  const currentMonth = `${today.slice(0, 7)}-01`;
  const approved = updates.filter((u) => u.status === "approved");
  const fys = Array.from(new Set([currentFy, ...approved.map((u) => fyOf(u.period_month))])).sort((a, b) => b - a);
  const fy = fyParam && fys.includes(Number(fyParam)) ? Number(fyParam) : currentFy;
  const months = MONTHS.map((label, i) => ({ label, key: monthKey(fy, i) }));

  // Latest approved status/note per item and month; figures add up within the month
  const cells = new Map<string, { status: MilestoneStatus | null; note: string | null; text: string | null; value: number | null }>();
  for (const u of [...approved].reverse()) {
    const k = `${u.milestone_id}|${u.period_month}`;
    const prev = cells.get(k);
    const add = u.value_form === "exact" && u.metric_value != null ? Number(u.metric_value) : null;
    cells.set(k, {
      status: u.reported_status ? REPORTED[u.reported_status] : prev?.status ?? null,
      note: u.note?.trim() ? u.note : prev?.note ?? null,
      text: u.reported_text ?? prev?.text ?? null,
      value: add != null ? (prev?.value ?? 0) + add : prev?.value ?? null,
    });
  }

  return (
    <div className="space-y-3">
      {fys.length > 1 && (
        <nav className="flex flex-wrap gap-1.5" aria-label="Financial year">
          {fys.map((y) => (
            <Link
              key={y}
              href={tabHref(projectId, "items", { view: "months", fy: String(y) })}
              scroll={false}
              aria-current={y === fy ? "page" : undefined}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:bg-accent",
                y === fy && "border-primary bg-primary text-primary-foreground hover:bg-primary",
              )}
            >
              {fyLabel(y)}
            </Link>
          ))}
        </nav>
      )}
      <Card className="gap-0 overflow-hidden py-0">
        <div className="relative overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <caption className="sr-only">
              Monthly status of each line item, {fyLabel(fy)}
            </caption>
            <thead className="bg-muted/50 text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="sticky left-0 z-10 min-w-52 bg-muted px-4 py-2.5 font-medium">
                  Line item
                </th>
                {months.map((m) => (
                  <th
                    key={m.key}
                    scope="col"
                    className={cn(
                      "min-w-40 border-l px-3 py-2.5 font-medium",
                      m.key === currentMonth && "bg-primary/10 text-foreground",
                    )}
                  >
                    {m.label} {m.key.slice(2, 4)}
                    {m.key === currentMonth && <span className="sr-only"> (this month)</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {items.map((it) => (
                <tr key={it.milestone_id}>
                  <th scope="row" className="sticky left-0 z-10 min-w-52 bg-card px-4 py-3 align-top font-medium">
                    <span className="flex items-start gap-2">
                      <StatusIcon status={it.status} className="mt-0.5 size-4" />
                      <span>
                        {it.title}
                        <span className="block text-xs font-normal text-muted-foreground">due {formatDate(it.due_date)}</span>
                      </span>
                    </span>
                  </th>
                  {months.map((m) => {
                    const c = cells.get(`${it.milestone_id}|${m.key}`);
                    const future = m.key > currentMonth;
                    return (
                      <td
                        key={m.key}
                        className={cn("min-w-40 border-l px-3 py-3 align-top", future && "bg-muted/30", m.key === currentMonth && "bg-primary/5")}
                      >
                        {c ? (
                          <div className="space-y-1">
                            {c.status && <StatusBadge status={c.status} />}
                            {c.value != null && (
                              <p className="text-xs font-semibold tabular-nums">
                                {formatNumber(c.value)} {it.metric_unit !== "done" ? it.metric_unit : ""}
                              </p>
                            )}
                            {c.text && <p className="text-xs font-medium">“{c.text}”</p>}
                            {c.note && <p className="line-clamp-4 text-xs text-muted-foreground">{c.note}</p>}
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground/60" aria-label="No update">
                            —
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={13} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    No agreed line items yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

// Line-item status — mirrors the SQL view public.milestone_status (migration 008). Keep both in sync.
//
// Numbers (e.g. 120 students trained):
//   progress = approved_actual / target, expected = days_elapsed / total_days (capped 0..1)
//   complete : progress ≥ 1
//   delayed  : past due and not complete, OR progress < expected − 0.30
//   at risk  : due within 7 days and progress < 0.9, OR progress < expected − 0.10
//   on track : otherwise
// Deliverables (e.g. lab handed over) and numbers without figures yet:
//   the latest approved monthly status (completed / delayed / at risk / on track), and past due = delayed
// draft    : not yet agreed (Partnerships entered it; Ops haven't confirmed it's feasible)
// reference: published public data (no schedule judgement)
// no_data  : no update yet

export type MilestoneStatus =
  | "on_track"
  | "at_risk"
  | "delayed"
  | "complete"
  | "draft"
  | "reference"
  | "no_data";

export const STATUS_META: Record<MilestoneStatus, { label: string; className: string; rank: number }> = {
  delayed: { label: "Delayed", className: "text-status-delayed border-status-delayed/40 bg-status-delayed/10", rank: 0 },
  at_risk: { label: "At risk", className: "text-status-at-risk border-status-at-risk/40 bg-status-at-risk/10", rank: 1 },
  no_data: { label: "No update", className: "text-status-draft border-border bg-muted", rank: 2 },
  draft: { label: "Draft", className: "text-status-draft border-dashed border-status-draft/50 bg-transparent", rank: 3 },
  on_track: { label: "On track", className: "text-status-on-track border-status-on-track/40 bg-status-on-track/10", rank: 4 },
  complete: { label: "Completed", className: "text-status-complete border-status-complete/40 bg-status-complete/10", rank: 5 },
  reference: { label: "Published reference", className: "text-reference border-reference/40 bg-reference/10", rank: 6 },
};

/** Look up display info for any status string, falling back safely for unknown values. */
export function statusMeta(status: string) {
  return STATUS_META[(status in STATUS_META ? status : "no_data") as MilestoneStatus];
}

/** Project RAG as Nirmaan's Ops tracker uses it (Red / Amber / Green), shown in plain words. */
export type Rag = "red" | "amber" | "green";
export const RAG_STATUS: Record<Rag, MilestoneStatus> = { red: "delayed", amber: "at_risk", green: "on_track" };
export const RAG_LABEL: Record<Rag, string> = { red: "Delayed", amber: "At risk", green: "On track" };

/** One status per project for lists and filters: archived → Completed, else the RAG set by Partnerships. */
export function projectHealth(p: { status?: string | null; rag?: string | null; is_reference?: boolean | null }): MilestoneStatus {
  if (p.is_reference) return "reference";
  if (p.status === "completed" || p.status === "cancelled") return "complete";
  if (p.rag && p.rag in RAG_STATUS) return RAG_STATUS[p.rag as Rag];
  return "no_data";
}

/** What the line items suggest the project RAG should be (tracked items only). */
export function suggestRag(rows: Pick<MilestoneRow, "status" | "is_tracked">[]): Rag | "complete" | null {
  const tracked = rows.filter((r) => r.is_tracked !== false && r.status !== "draft" && r.status !== "reference");
  if (!tracked.length) return null;
  if (tracked.some((r) => r.status === "delayed")) return "red";
  if (tracked.some((r) => r.status === "at_risk")) return "amber";
  if (tracked.every((r) => r.status === "complete")) return "complete";
  return "green";
}

export interface MilestoneRow {
  milestone_id: string;
  project_id: string;
  donor_id: string;
  donor_name: string;
  project_title: string;
  program: string;
  vertical: string | null;
  rag: Rag | null;
  project_status: string;
  is_reference: boolean;
  title: string;
  kind: "number" | "deliverable";
  review_state: "draft" | "change_proposed" | "agreed";
  agreed_at: string | null;
  is_tracked: boolean;
  start_date: string | null;
  due_date: string | null;
  scope_label: string | null;
  period_label: string | null;
  metric_name: string;
  metric_unit: string;
  target_value: number | null;
  target_text: string | null;
  approved_actual: number | null;
  approved_text: string | null;
  pending_updates: number;
  last_update_at: string | null;
  latest_status: "on_track" | "at_risk" | "delayed" | "completed" | null;
  latest_note: string | null;
  latest_note_month: string | null;
  progress: number | null;
  expected: number | null;
  status: MilestoneStatus;
}

/** Postgres numerics arrive as strings from PostgREST; normalise them. */
export function normaliseMilestone(row: Record<string, unknown>): MilestoneRow {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    ...(row as unknown as MilestoneRow),
    target_value: num(row.target_value),
    approved_actual: num(row.approved_actual),
    progress: num(row.progress),
    expected: num(row.expected),
    pending_updates: Number(row.pending_updates ?? 0),
    kind: (row.kind as MilestoneRow["kind"]) ?? "number",
    review_state: (row.review_state as MilestoneRow["review_state"]) ?? "agreed",
    is_tracked: row.is_tracked === undefined ? true : Boolean(row.is_tracked),
    status: (String(row.status) in STATUS_META ? row.status : "no_data") as MilestoneStatus,
  };
}

export function sortByRisk(rows: MilestoneRow[]): MilestoneRow[] {
  return [...rows].sort((a, b) => {
    const r = statusMeta(a.status).rank - statusMeta(b.status).rank;
    if (r !== 0) return r;
    return (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");
  });
}

/** A percentage is shown only for an exact target and exact approved actuals. */
export function achievement(row: Pick<MilestoneRow, "target_value" | "approved_actual">): number | null {
  if (row.target_value == null || row.approved_actual == null || row.target_value <= 0) return null;
  return row.approved_actual / row.target_value;
}

/**
 * Why no percentage is shown, in plain words. Deterministic: the same figures always give the
 * same reason, so a donor never sees a made-up or rounded-away number.
 */
export function unavailableReason(
  row: Pick<MilestoneRow, "target_value" | "target_text" | "approved_actual" | "approved_text" | "pending_updates" | "is_reference">,
): string | null {
  if (row.target_value != null && row.approved_actual != null && row.target_value > 0) return null;
  if (row.target_value == null) {
    return row.target_text
      ? `The target is a qualified figure (“${row.target_text}”), so no exact percentage can be worked out.`
      : row.is_reference
        ? "The source publishes no target for this figure."
        : "No exact target has been set for this milestone yet.";
  }
  if (row.approved_text) {
    return `The reported result is a qualified figure (“${row.approved_text}”), so it can't be divided by the target.`;
  }
  if (row.pending_updates > 0) {
    return `${row.pending_updates} update${row.pending_updates === 1 ? " is" : "s are"} awaiting approval; only approved figures count.`;
  }
  return "No approved figure yet.";
}

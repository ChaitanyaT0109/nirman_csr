// Milestone status — mirrors the SQL view public.milestone_status. Keep both in sync.
//
//   progress = approved_actual / target
//   expected = days_elapsed / total_days (capped 0..1)
//   complete : progress ≥ 1
//   delayed  : past due and not complete, OR progress < expected − 0.30
//   at risk  : due within 7 days and progress < 0.9, OR progress < expected − 0.10
//   on track : otherwise
//   reference: published public data (no schedule judgement)
//   no_data  : no approved exact figure yet, or no exact target

export type MilestoneStatus =
  | "on_track"
  | "at_risk"
  | "delayed"
  | "complete"
  | "reference"
  | "no_data";

export const STATUS_META: Record<MilestoneStatus, { label: string; className: string; rank: number }> = {
  delayed: { label: "Delayed", className: "text-status-delayed border-status-delayed/40 bg-status-delayed/10", rank: 0 },
  at_risk: { label: "At risk", className: "text-status-at-risk border-status-at-risk/40 bg-status-at-risk/10", rank: 1 },
  no_data: { label: "No data yet", className: "text-muted-foreground border-border bg-muted", rank: 2 },
  on_track: { label: "On track", className: "text-status-on-track border-status-on-track/40 bg-status-on-track/10", rank: 3 },
  complete: { label: "Complete", className: "text-status-complete border-status-complete/40 bg-status-complete/10", rank: 4 },
  reference: { label: "Published reference", className: "text-reference border-reference/40 bg-reference/10", rank: 5 },
};

export interface MilestoneRow {
  milestone_id: string;
  project_id: string;
  donor_id: string;
  donor_name: string;
  project_title: string;
  program: string;
  is_reference: boolean;
  title: string;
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
  };
}

export function sortByRisk(rows: MilestoneRow[]): MilestoneRow[] {
  return [...rows].sort((a, b) => {
    const r = STATUS_META[a.status].rank - STATUS_META[b.status].rank;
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

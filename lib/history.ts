import { formatDate, formatDateTime, formatINR, formatNumber } from "@/lib/format";
import { verticalLabel } from "@/lib/verticals";

/** Turns audit-log rows from project_history() into plain words. Shared by the History tab and the audit download. */
export interface HistoryRow {
  changed_at: string;
  actor: string;
  entity: string;
  entity_label: string;
  action: "INSERT" | "UPDATE" | "DELETE";
  changes: Record<string, unknown>;
}

export const ENTITY: Record<string, string> = {
  projects: "project",
  milestones: "line item",
  project_donors: "donor commitment",
  donations: "payment received",
  expenses: "spending entry",
  change_requests: "change request",
  donor_reports: "report",
  progress_updates: "update",
  edition_sends: "report send",
};
export const ENTITY_PLURAL: Record<string, string> = {
  projects: "projects",
  milestones: "line items",
  project_donors: "donor commitments",
  donations: "payments",
  expenses: "spending entries",
  change_requests: "change requests",
  donor_reports: "reports",
  progress_updates: "updates",
  edition_sends: "report sends",
};
export const VERB = { INSERT: "added", UPDATE: "changed", DELETE: "removed" } as const;

export const FIELD: Record<string, string> = {
  title: "Title",
  program: "Programme",
  budget_inr: "Budget",
  status: "Stage",
  rag: "Status",
  rag_reason: "Status reason",
  start_date: "Start",
  due_date: "Due",
  end_date: "End",
  target_value: "Target",
  target_text: "Target",
  review_state: "Agreement",
  agreed_at: "Agreed on",
  metric_value: "Figure",
  reported_text: "Figure",
  reported_status: "Reported status",
  period_month: "Month",
  note: "Note",
  review_note: "Review note",
  committed_inr: "Committed",
  commitment_ends_on: "Commitment ends",
  is_lead: "Lead donor",
  amount_inr: "Amount",
  received_on: "Received on",
  spent_on: "Spent on",
  category: "Category",
  description: "Description",
  reference: "Reference",
  reason: "Reason",
  old_budget_inr: "Old budget",
  new_budget_inr: "New budget",
  new_due_date: "New due date",
  new_start_date: "New start date",
  new_target_value: "New target",
  decision_note: "Decision note",
  decided_via: "Decided via",
  donor_decided_on: "Donor decided on",
  donor_reference: "Donor email",
  period_label: "Period",
  location: "Place",
  district: "District",
  state: "State",
  beneficiaries: "People reached",
  seeking_funding: "Open to funding",
  vertical: "Vertical",
  scope_label: "Scope",
  kind: "Kind",
  revision: "Edition",
  accounts: "Accounts sent to",
  message: "Message",
};

export const VALUE: Record<string, string> = {
  red: "Delayed",
  amber: "At risk",
  green: "On track",
  on_track: "On track",
  at_risk: "At risk",
  delayed: "Delayed",
  completed: "Completed",
  draft: "Draft",
  change_proposed: "Change proposed",
  agreed: "Agreed",
  pending: "Pending",
  approved: "Approved",
  rejected: "Returned",
  declined: "Declined",
  withdrawn: "Withdrawn",
  donor_email: "Donor email",
  internal: "Internal",
  planning: "Planning",
  active: "Active",
  on_hold: "On hold",
  cancelled: "Cancelled",
  deliverable: "Deliverable",
  number: "Number",
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SKIP = /(_id|_path|_mime|_url|_hash|_by|payload)$|^(id|origin|value_form|locator|has_consent|source_id|metric_id)$/;

export function show(key: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (key === "vertical" && typeof v === "string") return verticalLabel(v);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v))) {
    return key.endsWith("_inr") ? formatINR(v) : formatNumber(v);
  }
  if (typeof v === "string") {
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDate(v);
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return formatDateTime(v);
    if (VALUE[v]) return VALUE[v];
    return v.length > 90 ? `${v.slice(0, 90)}…` : v;
  }
  return "…";
}

export function fieldsOf(r: HistoryRow, limit = 8): { key: string; label: string; from?: string; to: string }[] {
  const out: { key: string; label: string; from?: string; to: string }[] = [];
  for (const [k, raw] of Object.entries(r.changes ?? {})) {
    if (SKIP.test(k)) continue;
    if (r.action === "UPDATE") {
      const c = raw as { from: unknown; to: unknown };
      if (typeof c?.to === "string" && UUID.test(c.to)) continue;
      out.push({ key: k, label: FIELD[k] ?? k.replace(/_/g, " "), from: show(k, c?.from), to: show(k, c?.to) });
    } else {
      if (typeof raw === "string" && UUID.test(raw)) continue;
      if (k === "title" || k === "period_label") continue; // already the row's label
      out.push({ key: k, label: FIELD[k] ?? k.replace(/_/g, " "), to: show(k, raw) });
    }
  }
  return out.slice(0, limit);
}

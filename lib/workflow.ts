import { formatDate, formatINR, formatNumber } from "@/lib/format";

/** Log entries a person can add by hand (system entries are written by the database). */
export const LOG_ENTRY_KINDS = ["email_out", "email_in", "donor_ack", "call", "meeting", "note"] as const;
export type LogEntryKind = (typeof LOG_ENTRY_KINDS)[number];

export const LOG_ENTRY_LABEL: Record<LogEntryKind, string> = {
  email_out: "Email sent",
  email_in: "Email received",
  donor_ack: "Donor acknowledged",
  call: "Call",
  meeting: "Meeting",
  note: "Note",
};

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Indian financial year (April to March) that contains a date, as its starting year. */
export function fyOf(date: string) {
  const [y, m] = date.split("-").map(Number);
  return m >= 4 ? y : y - 1;
}
export const fyLabel = (y: number) => `FY ${y}-${String((y + 1) % 100).padStart(2, "0")}`;

/**
 * Works out what an edition covers from its period label, so the Reports Status grid can tick it:
 * "December 2026" is monthly; "Q3 FY 2026-27" is quarterly; "Annual FY 2026-27" / "FY 2026-27" is annual.
 */
export function periodFromLabel(label: string): { kind: "monthly" | "quarterly" | "annual" | "other"; start: string | null } {
  const t = label.trim().toLowerCase();
  const month = t.match(/^([a-z]+)\.?\s+(\d{4})$/);
  if (month) {
    const i = MONTH_NAMES.findIndex((n) => n.startsWith(month[1].slice(0, 3)));
    if (i >= 0) return { kind: "monthly", start: `${month[2]}-${String(i + 1).padStart(2, "0")}-01` };
  }
  const fy = t.match(/(\d{4})\s*[-–/]\s*(\d{2,4})/);
  if (fy) {
    const y = Number(fy[1]);
    const q = t.match(/\bq([1-4])\b/);
    if (q) {
      const n = Number(q[1]);
      const m = [4, 7, 10, 1][n - 1];
      return { kind: "quarterly", start: `${n === 4 ? y + 1 : y}-${String(m).padStart(2, "0")}-01` };
    }
    if (/annual|year|^fy/.test(t)) return { kind: "annual", start: `${y}-04-01` };
  }
  return { kind: "other", start: null };
}

/** Old and new values for a suggested line-item change, as plain sentences. */

export function changeLines(c: {
  old_start_date: string | null;
  new_start_date: string | null;
  old_due_date: string | null;
  new_due_date: string | null;
  old_target_value: number | string | null;
  new_target_value: number | string | null;
  unit?: string;
}) {
  const out: string[] = [];
  if (c.new_start_date && c.new_start_date !== c.old_start_date) out.push(`Start date moves from ${formatDate(c.old_start_date)} to ${formatDate(c.new_start_date)}`);
  if (c.new_due_date && c.new_due_date !== c.old_due_date) out.push(`Due date moves from ${formatDate(c.old_due_date)} to ${formatDate(c.new_due_date)}`);
  if (c.new_target_value != null && Number(c.new_target_value) !== Number(c.old_target_value)) {
    out.push(`Target changes from ${formatNumber(c.old_target_value)} to ${formatNumber(c.new_target_value)}${c.unit ? ` ${c.unit}` : ""}`);
  }
  return out;
}

/** The donor email asking for a budget change (opened as a draft in the sender's own mailbox). */
export function budgetEmail(o: {
  projectTitle: string;
  from: number | string | null;
  to: number | string | null;
  reason: string;
  donorName: string | null;
  person: string | null;
  sender: string;
}) {
  const greet = o.person?.split(" (")[0] || (o.donorName ? `${o.donorName} team` : "partner");
  return {
    subject: `Budget revision request: ${o.projectTitle}`,
    body: [
      `Dear ${greet},`,
      "",
      `We would like to request a revision of the budget for ${o.projectTitle}, from ${formatINR(o.from)} to ${formatINR(o.to)}.`,
      "",
      `Reason: ${o.reason}`,
      "",
      "Could you please reply to this email to approve or decline the revision?",
      "",
      "Warm regards,",
      o.sender,
      "Nirmaan Organization",
    ].join("\n"),
  };
}

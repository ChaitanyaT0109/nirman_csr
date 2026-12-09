import { daysUntil } from "@/lib/format";
import { EXPENSE_CATEGORIES, type ExpenseCategory } from "@/lib/validation";

export interface DonationRow {
  id: string;
  project_id: string;
  donor_id: string;
  amount_inr: number;
  received_on: string;
  reference: string | null;
  note: string | null;
  recorded_by: string;
}

export interface ExpenseRow {
  id: string;
  project_id: string;
  category: ExpenseCategory;
  amount_inr: number;
  spent_on: string;
  description: string | null;
  donor_id: string | null;
  recorded_by: string;
}

export interface CommitmentRow {
  project_id: string;
  donor_id: string;
  committed_inr: number | null;
  commitment_ends_on: string | null;
  is_lead: boolean;
  donor_name: string;
  funding_type: string;
}

/** PostgREST returns numerics as strings. */
export const toNum = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v));

export function total<T>(rows: T[], pick: (r: T) => unknown) {
  return rows.reduce((n, r) => n + toNum(pick(r)), 0);
}

export function utilisation(spent: number, budget: number | null | undefined): number | null {
  if (!budget || budget <= 0) return null;
  return spent / budget;
}

export interface ProjectMoney {
  budget: number;
  committed: number;
  received: number;
  spent: number;
  outstanding: number;
  inHand: number;
  utilisation: number | null;
  overBudget: boolean;
  spendingAhead: boolean;
}

export function projectMoney(
  budget: number | string | null,
  commitments: { committed_inr: number | string | null }[],
  donations: { amount_inr: number | string }[],
  expenses: { amount_inr: number | string }[],
): ProjectMoney {
  const b = toNum(budget);
  const committed = total(commitments, (c) => c.committed_inr);
  const received = total(donations, (d) => d.amount_inr);
  const spent = total(expenses, (e) => e.amount_inr);
  return {
    budget: b,
    committed,
    received,
    spent,
    outstanding: Math.max(committed - received, 0),
    inHand: received - spent,
    utilisation: utilisation(spent, b),
    overBudget: b > 0 && spent > b,
    spendingAhead: spent > received,
  };
}

export function spendByCategory(expenses: { category: ExpenseCategory | string; amount_inr: number | string }[]) {
  const all = total(expenses, (e) => e.amount_inr);
  return (Object.keys(EXPENSE_CATEGORIES) as ExpenseCategory[])
    .map((category) => {
      const amount = total(
        expenses.filter((e) => e.category === category),
        (e) => e.amount_inr,
      );
      return { category, label: EXPENSE_CATEGORIES[category], amount, share: all ? amount / all : 0 };
    })
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount);
}

export type CommitmentTone = "done" | "ok" | "soon" | "expired" | "none";

/** Plain-language state of a donor's pledge, used for reminders and badges. */
export function commitmentState(endsOn: string | null, committed: number, received: number): { label: string; tone: CommitmentTone } {
  if (committed > 0 && received >= committed) return { label: "Fully received", tone: "done" };
  if (!endsOn) return { label: committed ? "No end date" : "No commitment recorded", tone: "none" };
  const d = daysUntil(endsOn);
  if (d === null) return { label: "—", tone: "none" };
  if (d < 0) return { label: `Expired ${-d} day${d === -1 ? "" : "s"} ago`, tone: "expired" };
  if (d === 0) return { label: "Ends today", tone: "soon" };
  if (d <= 30) return { label: `Ends in ${d} day${d === 1 ? "" : "s"}`, tone: "soon" };
  return { label: `Ends in ${d} days`, tone: "ok" };
}

export const TONE_CLASS: Record<CommitmentTone, string> = {
  done: "text-status-complete border-status-complete/40 bg-status-complete/10",
  ok: "text-muted-foreground border-border bg-muted",
  soon: "text-status-at-risk border-status-at-risk/40 bg-status-at-risk/10",
  expired: "text-status-delayed border-status-delayed/40 bg-status-delayed/10",
  none: "text-muted-foreground border-border bg-transparent",
};

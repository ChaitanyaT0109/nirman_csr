import { ChevronRight, HandCoins, Landmark, Receipt, Wallet } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DetailPopup } from "@/components/detail-popup";
import { ChangeStateBadge, type ChangeState } from "@/components/status-badge";
import { MoneyFlags, SpendSplit, ToneBadge, UtilisationBar } from "@/components/finance-visuals";
import { RecordDonationDialog, RecordExpenseDialog, RequestDonationDialog } from "@/components/finance-forms";
import { formatDate, formatINR } from "@/lib/format";
import {
  commitmentState,
  projectMoney,
  spendByCategory,
  toNum,
  total,
  type CommitmentRow,
  type DonationRow,
  type ExpenseRow,
} from "@/lib/finance";
import { EXPENSE_CATEGORIES } from "@/lib/validation";
import { cn } from "@/lib/utils";

/** A budget revision: raised by Partnerships, decided by the donor by email, recorded here. */
export interface BudgetChange {
  id: string;
  old_budget_inr: number | string | null;
  new_budget_inr: number | string;
  reason: string;
  status: ChangeState;
  raised_by: string;
  raised_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  decided_via: string | null;
  donor_decided_on: string | null;
  donor_reference: string | null;
}

/** Funding and finance for one project: utilisation, then cards that open the full lists. */
export function ProjectFinance({
  projectId,
  budget,
  commitments,
  donations,
  expenses,
  changes = [],
  names,
  canRecordDonation,
  canRecordExpense,
  actions,
}: {
  projectId: string;
  budget: number | string | null;
  commitments: CommitmentRow[];
  donations: DonationRow[];
  expenses: ExpenseRow[];
  changes?: BudgetChange[];
  names: Map<string, string>;
  canRecordDonation: boolean;
  canRecordExpense: boolean;
  actions?: React.ReactNode;
}) {
  const money = projectMoney(budget, commitments, donations, expenses);
  const donorName = new Map(commitments.map((c) => [c.donor_id, c.donor_name]));
  const perDonor = commitments.map((c) => {
    const received = total(donations.filter((d) => d.donor_id === c.donor_id), (d) => d.amount_inr);
    const spent = total(expenses.filter((e) => e.donor_id === c.donor_id), (e) => e.amount_inr);
    const committed = toNum(c.committed_inr);
    return { ...c, committed, received, spent, outstanding: Math.max(committed - received, 0), state: commitmentState(c.commitment_ends_on, committed, received) };
  });
  const options = perDonor.map((d) => ({ id: d.donor_id, name: d.donor_name, outstanding: d.outstanding }));
  const pendingChange = changes.find((c) => c.status === "pending");

  return (
    <section className="space-y-4" aria-label="Money">
      <div className="flex flex-wrap justify-end gap-2">
        {actions}
        {canRecordDonation && <RecordDonationDialog projectId={projectId} donors={options} />}
        {canRecordExpense && <RecordExpenseDialog projectId={projectId} donors={options} />}
        {canRecordDonation && <RequestDonationDialog projectId={projectId} donors={options} />}
      </div>

      <Card className="gap-3 py-4">
        <CardContent className="space-y-3 px-4">
          <UtilisationBar money={money} />
          <MoneyFlags money={money} />
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <DetailPopup
          title="Budget changes"
          description="Every budget revision, with the donor's decision."
          wide
          trigger={
            <MoneyCard
              button
              icon={Landmark}
              label="Budget"
              value={formatINR(money.budget)}
              hint={
                pendingChange
                  ? `Change to ${formatINR(pendingChange.new_budget_inr)} waiting for donor`
                  : changes.length
                    ? `${changes.length} change${changes.length === 1 ? "" : "s"}`
                    : "No changes"
              }
              tone={pendingChange ? "warn" : undefined}
            />
          }
        >
          <BudgetChangeList changes={changes} names={names} />
        </DetailPopup>
        <MoneyCard
          icon={HandCoins}
          label="Committed"
          value={formatINR(money.committed)}
          hint={money.budget ? `${Math.round((money.committed / money.budget) * 100)}% of budget` : undefined}
          tone={money.budget && money.committed < money.budget ? "warn" : undefined}
        />
        <DetailPopup
          title="Money received"
          description={`${formatINR(money.received)} from ${donations.length} payment${donations.length === 1 ? "" : "s"}.`}
          wide
          trigger={
            <MoneyCard
              button
              icon={Wallet}
              label="Received"
              value={formatINR(money.received)}
              hint={
                money.outstanding > 0
                  ? `${formatINR(money.outstanding)} still due`
                  : donations.length
                    ? `Last on ${formatDate(donations[0].received_on)}`
                    : "Nothing yet"
              }
            />
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Donor</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {donations.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="align-top whitespace-nowrap">{formatDate(d.received_on)}</TableCell>
                  <TableCell className="whitespace-normal">
                    {donorName.get(d.donor_id) ?? "Donor"}
                    <span className="block text-xs text-muted-foreground">
                      {[d.reference, d.note, `recorded by ${names.get(d.recorded_by) ?? "team"}`].filter(Boolean).join(" · ")}
                    </span>
                  </TableCell>
                  <TableCell className="text-right align-top font-medium tabular-nums">{formatINR(d.amount_inr)}</TableCell>
                </TableRow>
              ))}
              {donations.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="py-6 text-center text-muted-foreground">
                    No money recorded yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </DetailPopup>
        <DetailPopup
          title="Spending"
          description={`${formatINR(money.spent)} across ${expenses.length} entr${expenses.length === 1 ? "y" : "ies"}.`}
          wide
          trigger={
            <MoneyCard
              button
              icon={Receipt}
              label="Spent"
              value={formatINR(money.spent)}
              hint={`${formatINR(money.inHand)} in hand`}
              tone={money.overBudget || money.inHand < 0 ? "bad" : undefined}
            />
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>What</TableHead>
                <TableHead className="text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {expenses.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="align-top whitespace-nowrap">{formatDate(e.spent_on)}</TableCell>
                  <TableCell className="whitespace-normal">
                    {e.description ?? EXPENSE_CATEGORIES[e.category]}
                    <span className="block text-xs text-muted-foreground">
                      {EXPENSE_CATEGORIES[e.category]}
                      {e.donor_id ? ` · from ${donorName.get(e.donor_id) ?? "donor"} funds` : ""} · {names.get(e.recorded_by) ?? "team"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right align-top font-medium tabular-nums">{formatINR(e.amount_inr)}</TableCell>
                </TableRow>
              ))}
              {expenses.length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="py-6 text-center text-muted-foreground">
                    No spending recorded yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </DetailPopup>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">Donors</CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="pl-6">Donor</TableHead>
                  <TableHead className="text-right">Committed</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                  <TableHead className="pr-6">Commitment</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {perDonor.map((d) => (
                  <TableRow key={d.donor_id}>
                    <TableCell className="pl-6 whitespace-normal">
                      <span className="font-medium">{d.donor_name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {d.is_lead ? "Lead donor" : "Co-funder"}
                        {d.funding_type === "foreign_fcra" ? " · FCRA funds" : ""}
                        {d.spent ? ` · ${formatINR(d.spent)} spent from their funds` : ""}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{d.committed ? formatINR(d.committed) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatINR(d.received)}
                      {d.outstanding > 0 && <span className="block text-xs text-muted-foreground">{formatINR(d.outstanding)} due</span>}
                    </TableCell>
                    <TableCell className="pr-6">
                      <ToneBadge tone={d.state.tone}>{d.state.label}</ToneBadge>
                      {d.commitment_ends_on && <span className="block text-xs text-muted-foreground">{formatDate(d.commitment_ends_on)}</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-base">Where it went</CardTitle>
            <CardDescription>By category</CardDescription>
          </CardHeader>
          <CardContent>
            <SpendSplit rows={spendByCategory(expenses)} />
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

/**
 * A money figure. With `button` it renders a <button> (used as a DetailPopup trigger, which
 * attaches the click handler on the client); otherwise a plain card.
 */
function MoneyCard({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  button: clickable = false,
  ...props
}: {
  icon: typeof Wallet;
  label: string;
  value: string;
  hint?: string;
  tone?: "warn" | "bad";
  button?: boolean;
} & React.ComponentProps<"button">) {
  const body = (
    <>
      <span className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Icon className="size-4" aria-hidden /> {label}
        </span>
        {clickable && <ChevronRight className="size-4" aria-hidden />}
      </span>
      <span className="mt-2 block text-lg font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-xl">{value}</span>
      {hint && (
        <span
          className={cn(
            "mt-0.5 block text-xs text-muted-foreground",
            tone === "bad" && "text-status-delayed",
            tone === "warn" && "text-status-at-risk",
          )}
        >
          {hint}
        </span>
      )}
    </>
  );
  const cls = "block min-w-0 rounded-xl border bg-card p-4 text-left shadow-xs";
  if (!clickable) return <div className={cls}>{body}</div>;
  return (
    <button
      type="button"
      {...props}
      className={cn(cls, "transition-all hover:border-primary/40 hover:shadow-md focus-visible:border-ring focus-visible:outline-none")}
    >
      {body}
    </button>
  );
}

export function BudgetChangeList({ changes, names }: { changes: BudgetChange[]; names: Map<string, string> }) {
  if (!changes.length) return <p className="text-sm text-muted-foreground">The budget has not been changed.</p>;
  return (
    <ol className="space-y-3">
      {changes.map((c) => (
        <li key={c.id} className="space-y-1.5 rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium tabular-nums">
              {formatINR(c.old_budget_inr)} → {formatINR(c.new_budget_inr)}
            </span>
            <ChangeStateBadge status={c.status} waiting="Waiting for donor" />
          </div>
          <p>{c.reason}</p>
          <p className="text-xs text-muted-foreground">
            Asked by {names.get(c.raised_by) ?? "Partnerships"} on {formatDate(c.raised_at)}
            {c.status === "approved" || c.status === "declined"
              ? ` · ${c.status} by the donor${c.donor_decided_on ? ` on ${formatDate(c.donor_decided_on)}` : ""}${
                  c.donor_reference ? ` (email: ${c.donor_reference})` : ""
                }, recorded by ${names.get(c.decided_by ?? "") ?? "Partnerships"}`
              : ""}
          </p>
          {c.decision_note && <p className="rounded-md bg-muted p-2 text-xs">{c.decision_note}</p>}
        </li>
      ))}
    </ol>
  );
}

type SpendTotal = { category: string; amount_inr: number | string };

/**
 * A donor's money on one project. Most spending is pooled across funders, so besides what was
 * tagged to the donor's own funds it shows the project's total spending and the donor's share
 * (their commitment as a part of the budget). Rows on narrow screens so amounts never get cut off.
 */
export function DonorProjectMoney({
  committed,
  received,
  budget,
  projectSpend,
  ownSpend,
}: {
  committed: number;
  received: number;
  budget: number | string | null;
  /** null when project totals aren't available (database update 007 not run) */
  projectSpend: SpendTotal[] | null;
  ownSpend: SpendTotal[];
}) {
  const own = total(ownSpend, (e) => e.amount_inr);
  const projectTotal = projectSpend ? total(projectSpend, (e) => e.amount_inr) : null;
  const b = toNum(budget);
  const share = b > 0 && committed > 0 ? Math.min(committed / b, 1) : null;
  const items: { label: string; value: string; hint?: string }[] = [
    { label: "Committed", value: committed ? formatINR(committed) : "—", hint: share ? `≈ ${Math.round(share * 100)}% of the budget` : undefined },
    { label: "Contributed", value: formatINR(received) },
    projectTotal !== null
      ? {
          label: "Project spending so far",
          value: formatINR(projectTotal),
          hint: share && projectTotal ? `your share ≈ ${Math.round(share * 100)}% (${formatINR(Math.round(projectTotal * share))})` : undefined,
        }
      : { label: "Spent from your funds", value: formatINR(own) },
  ];
  const split = projectSpend && projectTotal ? projectSpend : ownSpend;
  return (
    <div className="@container space-y-4">
      <dl className="grid grid-cols-1 divide-y rounded-lg border bg-card @md:grid-cols-3 @md:divide-x @md:divide-y-0">
        {items.map((i) => (
          <div key={i.label} className="flex min-w-0 items-baseline justify-between gap-3 p-3 @md:block">
            <dt className="text-xs text-muted-foreground">{i.label}</dt>
            <dd className="min-w-0 text-right @md:mt-0.5 @md:text-left">
              <span className="text-lg font-semibold tabular-nums [overflow-wrap:anywhere]">{i.value}</span>
              {i.hint && <span className="block text-xs text-muted-foreground">{i.hint}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {split.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{split === ownSpend ? "What your funds paid for" : "How the project's money has been spent"}</p>
          <SpendSplit rows={spendByCategory(split)} />
          {split !== ownSpend && (
            <p className="text-xs text-muted-foreground">
              {own > 0 ? `${formatINR(own)} of this was paid directly from your funds. ` : ""}
              Spending is pooled across this project&apos;s funders; your share is estimated from your commitment against the budget.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** What a donor account sees on a project page: its own commitment and payments, plus project spending. */
export function DonorContribution({
  commitments,
  donations,
  expenses,
  budget,
  projectSpend,
}: {
  commitments: CommitmentRow[];
  donations: DonationRow[];
  expenses: ExpenseRow[];
  budget: number | string | null;
  projectSpend: SpendTotal[] | null;
}) {
  const mine = commitments[0];
  if (!mine) return null;
  const committed = toNum(mine.committed_inr);
  const received = total(donations, (d) => d.amount_inr);
  const state = commitmentState(mine.commitment_ends_on, committed, received);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Your contribution</CardTitle>
        <CardDescription>{mine.donor_name}&apos;s commitment to this project. Other funders&apos; figures are private to them.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <DonorProjectMoney committed={committed} received={received} budget={budget} projectSpend={projectSpend} ownSpend={expenses} />
        <ToneBadge tone={state.tone}>{state.label}</ToneBadge>
      </CardContent>
    </Card>
  );
}

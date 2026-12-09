import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MoneyFlags, SpendSplit, StatTile, ToneBadge, UtilisationBar } from "@/components/finance-visuals";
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

/** Funding and finance for one project: budget utilisation, each donor's commitment, spending split. */
export function ProjectFinance({
  projectId,
  budget,
  commitments,
  donations,
  expenses,
  names,
  canRecordDonation,
  canRecordExpense,
}: {
  projectId: string;
  budget: number | string | null;
  commitments: CommitmentRow[];
  donations: DonationRow[];
  expenses: ExpenseRow[];
  names: Map<string, string>;
  canRecordDonation: boolean;
  canRecordExpense: boolean;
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

  return (
    <section className="space-y-3" aria-labelledby="finance-heading">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="finance-heading" className="text-lg font-semibold">
            Funding and finance
          </h2>
          <p className="text-sm text-muted-foreground">Budget utilisation, each donor&apos;s commitment and where the money went.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRecordDonation && <RecordDonationDialog projectId={projectId} donors={options} />}
          {canRecordExpense && <RecordExpenseDialog projectId={projectId} donors={options} />}
          {canRecordDonation && <RequestDonationDialog projectId={projectId} donors={options} />}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatTile label="Budget" value={formatINR(money.budget)} />
        <StatTile
          label="Committed by donors"
          value={formatINR(money.committed)}
          hint={money.budget ? `${Math.round((money.committed / money.budget) * 100)}% of budget` : undefined}
          tone={money.budget && money.committed < money.budget ? "warn" : undefined}
        />
        <StatTile label="Received" value={formatINR(money.received)} hint={`${formatINR(money.outstanding)} still due`} />
        <StatTile label="Spent" value={formatINR(money.spent)} tone={money.overBudget ? "bad" : undefined} />
        <StatTile label="Funds in hand" value={formatINR(money.inHand)} tone={money.inHand < 0 ? "bad" : undefined} hint="received minus spent" />
      </div>

      <Card className="gap-3 py-4">
        <CardContent className="space-y-3 px-4">
          <UtilisationBar money={money} />
          <MoneyFlags money={money} />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="text-base">Donors on this project</CardTitle>
            <CardDescription>Each donor separately: what they pledged, paid and what their funds paid for.</CardDescription>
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
            <CardTitle className="text-base">Spending split</CardTitle>
            <CardDescription>{formatINR(money.spent)} spent across {expenses.length} entries.</CardDescription>
          </CardHeader>
          <CardContent>
            <SpendSplit rows={spendByCategory(expenses)} />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Money received</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {donations.slice(0, 8).map((d) => (
              <div key={d.id} className="flex items-start justify-between gap-3 rounded-md border p-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{donorName.get(d.donor_id) ?? "Donor"}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatDate(d.received_on)}
                    {d.reference ? ` · ${d.reference}` : ""} · recorded by {names.get(d.recorded_by) ?? "team"}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">{formatINR(d.amount_inr)}</span>
              </div>
            ))}
            {donations.length === 0 && <p className="text-sm text-muted-foreground">No money recorded yet.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Recent spending</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {expenses.slice(0, 8).map((e) => (
              <div key={e.id} className="flex items-start justify-between gap-3 rounded-md border p-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{e.description ?? EXPENSE_CATEGORIES[e.category]}</p>
                  <p className="text-xs text-muted-foreground">
                    {EXPENSE_CATEGORIES[e.category]} · {formatDate(e.spent_on)}
                    {e.donor_id ? ` · from ${donorName.get(e.donor_id) ?? "donor"} funds` : ""} · {names.get(e.recorded_by) ?? "team"}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">{formatINR(e.amount_inr)}</span>
              </div>
            ))}
            {expenses.length === 0 && <p className="text-sm text-muted-foreground">No spending recorded yet.</p>}
          </CardContent>
        </Card>
      </div>
    </section>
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

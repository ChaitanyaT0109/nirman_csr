import Link from "next/link";
import { DownloadButton } from "@/components/download-button";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SpendSplit, StatTile, ToneBadge, UtilisationBar } from "@/components/finance-visuals";
import { SendRemindersButton } from "@/components/finance-forms";
import { getSession } from "@/lib/session";
import { formatDate, formatINR, formatPct } from "@/lib/format";
import { commitmentState, projectMoney, spendByCategory, toNum, total, type ExpenseRow } from "@/lib/finance";

export default async function FinancePage() {
  const { supabase, ctx } = await getSession();
  if (ctx.isDonorOnly) redirect("/contributions");

  const [{ data: projects, error }, { data: links }, { data: donations }, { data: expenses }] = await Promise.all([
    supabase.from("projects").select("id, title, budget_inr, status").eq("is_reference", false).order("title"),
    supabase.from("project_donors").select("project_id, donor_id, committed_inr, commitment_ends_on, donors(name)"),
    supabase.from("donations").select("project_id, donor_id, amount_inr, received_on").order("received_on", { ascending: false }),
    supabase.from("expenses").select("project_id, category, amount_inr"),
  ]);
  if (error) return <p className="text-sm text-destructive">Could not load finance data: {error.message}</p>;

  const live = projects ?? [];
  const liveIds = new Set(live.map((p) => p.id));
  const inLive = <T extends { project_id: string }>(rows: T[] | null) => (rows ?? []).filter((r) => liveIds.has(r.project_id));
  const L = inLive(links);
  const D = inLive(donations);
  const E = inLive(expenses) as unknown as ExpenseRow[];

  const rows = live
    .map((p) => ({
      ...p,
      money: projectMoney(p.budget_inr, L.filter((l) => l.project_id === p.id), D.filter((d) => d.project_id === p.id), E.filter((e) => e.project_id === p.id)),
    }))
    .sort((a, b) => Number(b.money.overBudget) - Number(a.money.overBudget) || Number(b.money.spendingAhead) - Number(a.money.spendingAhead) || (b.money.utilisation ?? 0) - (a.money.utilisation ?? 0));

  const totals = projectMoney(total(live, (p) => p.budget_inr), L, D, E);
  const titleOf = new Map(live.map((p) => [p.id, p.title]));

  // Commitments that end within 60 days (or already ended) with money still due
  const due = L.map((l) => {
    const committed = toNum(l.committed_inr);
    const received = total(D.filter((d) => d.project_id === l.project_id && d.donor_id === l.donor_id), (d) => d.amount_inr);
    return { ...l, committed, received, outstanding: committed - received, state: commitmentState(l.commitment_ends_on, committed, received) };
  })
    .filter((c) => c.outstanding > 0 && (c.state.tone === "soon" || c.state.tone === "expired" || (c.commitment_ends_on && c.commitment_ends_on <= new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10))))
    .sort((a, b) => (a.commitment_ends_on ?? "").localeCompare(b.commitment_ends_on ?? ""));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Finance</h1>
          <p className="text-sm text-muted-foreground">
            {ctx.isAdmin ? "Budget utilisation, collections and spending across every live project." : "Budget utilisation, collections and spending on your projects."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DownloadButton href="/export?type=finance" />
          {ctx.isPartnerships && <SendRemindersButton />}
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-5" aria-label="Portfolio totals">
        <StatTile label="Total budget" value={formatINR(totals.budget)} hint={`${live.length} live projects`} />
        <StatTile label="Committed" value={formatINR(totals.committed)} hint={totals.budget ? `${Math.round((totals.committed / totals.budget) * 100)}% of budget` : undefined} />
        <StatTile label="Received" value={formatINR(totals.received)} hint={`${formatINR(totals.outstanding)} still due`} />
        <StatTile label="Spent" value={formatINR(totals.spent)} />
        <StatTile label="Budget utilisation" value={formatPct(totals.utilisation)} hint="spent ÷ budget" />
      </section>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Budget utilisation by project</CardTitle>
            <CardDescription>Over-budget projects and spending ahead of money received come first.</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="pl-6">Project</TableHead>
                  <TableHead className="text-right">Budget</TableHead>
                  <TableHead className="text-right">Received</TableHead>
                  <TableHead className="text-right">Spent</TableHead>
                  <TableHead className="min-w-44 pr-6">Used</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-6 whitespace-normal">
                      <Link href={`/projects/${r.id}`} className="font-medium hover:underline">
                        {r.title}
                      </Link>
                      {r.money.overBudget && <span className="block text-xs font-medium text-status-delayed">Over budget by {formatINR(r.money.spent - r.money.budget)}</span>}
                      {!r.money.overBudget && r.money.spendingAhead && (
                        <span className="block text-xs font-medium text-status-at-risk">Spent {formatINR(r.money.spent - r.money.received)} ahead of funds received</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(r.money.budget)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(r.money.received)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatINR(r.money.spent)}</TableCell>
                    <TableCell className="pr-6">
                      <UtilisationBar money={r.money} compact />
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                      No live projects.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Spending split</CardTitle>
            <CardDescription>All live projects, by category.</CardDescription>
          </CardHeader>
          <CardContent>
            <SpendSplit rows={spendByCategory(E)} />
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Collections due</CardTitle>
            <CardDescription>
              Commitments ending within 60 days, or already ended, with money still to come. &ldquo;Send due reminders&rdquo; notifies
              donors and alerts the Partnerships team for those ending within 30 days.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {due.map((c) => (
              <div key={`${c.project_id}:${c.donor_id}`} className="flex flex-wrap items-start justify-between gap-2 rounded-md border p-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{(c.donors as unknown as { name: string } | null)?.name}</p>
                  <Link href={`/projects/${c.project_id}`} className="text-xs text-muted-foreground hover:underline">
                    {titleOf.get(c.project_id)}
                  </Link>
                </div>
                <div className="text-right">
                  <p className="font-semibold tabular-nums">{formatINR(c.outstanding)}</p>
                  <ToneBadge tone={c.state.tone}>{c.state.label}</ToneBadge>
                  <span className="block text-xs text-muted-foreground">{formatDate(c.commitment_ends_on)}</span>
                </div>
              </div>
            ))}
            {due.length === 0 && <p className="text-sm text-muted-foreground">No collections due in the next 60 days.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent collections</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {D.slice(0, 8).map((d, i) => (
              <div key={i} className="flex items-start justify-between gap-2 rounded-md border p-2 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{(L.find((l) => l.donor_id === d.donor_id)?.donors as unknown as { name: string } | null)?.name ?? "Donor"}</p>
                  <p className="text-xs text-muted-foreground">
                    {titleOf.get(d.project_id)} · {formatDate(d.received_on)}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">{formatINR(d.amount_inr)}</span>
              </div>
            ))}
            {D.length === 0 && <p className="text-sm text-muted-foreground">No money recorded yet.</p>}
          </CardContent>
        </Card>
      </section>
    </>
  );
}

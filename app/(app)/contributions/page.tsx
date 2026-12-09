import Link from "next/link";
import { redirect } from "next/navigation";
import { Heart } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProjectStatusBadge } from "@/components/status-badge";
import { SpendSplit, StatTile, ToneBadge } from "@/components/finance-visuals";
import { getSession } from "@/lib/session";
import { formatDate, formatINR } from "@/lib/format";
import { commitmentState, spendByCategory, toNum, total, type ExpenseRow } from "@/lib/finance";
import type { ProjectStatus } from "@/lib/validation";

/** A donor's own view: what their organisation committed, paid and funded, project by project. */
export default async function ContributionsPage() {
  const { supabase, ctx } = await getSession();
  if (!ctx.donorId) redirect("/finance");

  const [{ data: donor }, { data: links }, { data: donations }, { data: expenses }, { data: thanks }] = await Promise.all([
    supabase.from("donors").select("name").eq("id", ctx.donorId).maybeSingle(),
    supabase
      .from("project_donors")
      .select("project_id, committed_inr, commitment_ends_on, is_lead, projects(title, program, location, status, start_date, end_date)")
      .eq("donor_id", ctx.donorId),
    supabase.from("donations").select("id, project_id, amount_inr, received_on, reference").eq("donor_id", ctx.donorId).order("received_on", { ascending: false }),
    supabase.from("expenses").select("project_id, category, amount_inr").eq("donor_id", ctx.donorId),
    supabase
      .from("notifications")
      .select("title, body, created_at")
      .eq("user_id", ctx.userId)
      .eq("kind", "thank_you")
      .order("created_at", { ascending: false })
      .limit(1),
  ]);

  const projects = (links ?? []).map((l) => {
    const p = l.projects as unknown as { title: string; program: string; location: string | null; status: ProjectStatus; start_date: string; end_date: string } | null;
    const paid = (donations ?? []).filter((d) => d.project_id === l.project_id);
    const committed = toNum(l.committed_inr);
    const received = total(paid, (d) => d.amount_inr);
    return { ...l, p, paid, committed, received, state: commitmentState(l.commitment_ends_on, committed, received) };
  });
  const committed = total(projects, (p) => p.committed);
  const received = total(donations ?? [], (d) => d.amount_inr);
  const allSpend = (expenses ?? []) as unknown as ExpenseRow[];
  const latestThanks = thanks?.[0];

  return (
    <>
      <div className="space-y-1">
        <p className="text-sm font-medium text-primary">{donor?.name}</p>
        <h1 className="text-2xl font-semibold tracking-tight">Your contributions</h1>
        <p className="text-sm text-muted-foreground">What your organisation has committed and contributed to each Nirmaan project, and what it paid for.</p>
      </div>

      {latestThanks && (
        <Card className="border-pink-500/30 bg-pink-500/5">
          <CardContent className="flex gap-3">
            <Heart className="mt-0.5 size-5 shrink-0 text-pink-600" aria-hidden />
            <div>
              <p className="font-medium">{latestThanks.title}</p>
              <p className="text-sm text-muted-foreground">{latestThanks.body}</p>
            </div>
          </CardContent>
        </Card>
      )}

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Your totals">
        <StatTile label="Projects supported" value={String(projects.length)} />
        <StatTile label="Committed" value={formatINR(committed)} />
        <StatTile label="Contributed so far" value={formatINR(received)} hint={committed ? `${Math.round((received / committed) * 100)}% of your commitments` : undefined} />
        <StatTile label="Still to contribute" value={formatINR(Math.max(committed - received, 0))} />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        {projects.map((p) => {
          const spend = allSpend.filter((e) => e.project_id === p.project_id);
          return (
            <Card key={p.project_id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">
                      <Link href={`/projects/${p.project_id}`} className="hover:underline">
                        {p.p?.title}
                      </Link>
                    </CardTitle>
                    <CardDescription>
                      {p.p?.program}
                      {p.p?.location ? ` · ${p.p.location}` : ""} · {p.is_lead ? "you are the lead donor" : "you co-fund this project"}
                    </CardDescription>
                  </div>
                  {p.p && <ProjectStatusBadge status={p.p.status} />}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-3 gap-2">
                  <StatTile label="Committed" value={p.committed ? formatINR(p.committed) : "—"} />
                  <StatTile label="Contributed" value={formatINR(p.received)} />
                  <StatTile label="Spent from your funds" value={formatINR(total(spend, (e) => e.amount_inr))} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <ToneBadge tone={p.state.tone}>{p.state.label}</ToneBadge>
                  {p.commitment_ends_on && <span>Commitment ends {formatDate(p.commitment_ends_on)}</span>}
                </div>
                {p.paid.length > 0 && (
                  <ul className="space-y-1 text-sm">
                    {p.paid.map((d) => (
                      <li key={d.id} className="flex justify-between gap-2 border-b pb-1 last:border-0">
                        <span className="text-muted-foreground">
                          {formatDate(d.received_on)}
                          {d.reference ? ` · ${d.reference}` : ""}
                        </span>
                        <span className="tabular-nums">{formatINR(d.amount_inr)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {spend.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">What your funds paid for</p>
                    <SpendSplit rows={spendByCategory(spend)} />
                  </div>
                )}
                <Link href={`/projects/${p.project_id}`} className="inline-block text-sm font-medium text-primary hover:underline">
                  See approved progress →
                </Link>
              </CardContent>
            </Card>
          );
        })}
        {projects.length === 0 && <p className="text-sm text-muted-foreground">No projects are linked to your organisation yet.</p>}
      </section>
    </>
  );
}

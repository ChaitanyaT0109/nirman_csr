import Link from "next/link";
import { ChevronRight, ClipboardCheck, FileClock, ListChecks, PencilLine, Undo2, Wallet, type LucideIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { createClient } from "@/lib/supabase/server";
import type { SessionContext } from "@/lib/session";
import type { PortfolioProject } from "@/lib/portfolio";
import { selectAll } from "@/lib/portfolio";
import { openReturnedUpdates } from "@/lib/queries";
import { formatINR, formatPct } from "@/lib/format";
import { toNum } from "@/lib/finance";
import { cn } from "@/lib/utils";

type Supabase = Awaited<ReturnType<typeof createClient>>;

interface Task {
  icon: LucideIcon;
  label: string;
  count: number;
  href: string;
  detail?: string;
}

/** First day of last month in India, as YYYY-MM-01. */
export function lastMonthStart() {
  const ist = new Date(Date.now() + 5.5 * 3_600_000);
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - 1, 1));
  return d.toISOString().slice(0, 10);
}

export async function WaitingPanel({ supabase, ctx, projects }: { supabase: Supabase; ctx: SessionContext; projects: PortfolioProject[] }) {
  const mine = (role: "partnerships" | "operations") => (id: string) => (role === "partnerships" && ctx.isAdmin) || ctx.roles[id] === role;
  const isPship = mine("partnerships");
  const isOps = mine("operations");
  const live = projects.filter((p) => !p.is_reference && p.status !== "completed" && p.status !== "cancelled");
  const titleOf = new Map(projects.map((p) => [p.id, p.title]));
  const lastMonth = lastMonthStart();

  const [pending, changes, drafts, reports, returned] = await Promise.all([
    supabase.from("progress_updates").select("id, milestones!inner(project_id)").eq("status", "pending").limit(1000),
    supabase.from("change_requests").select("id, kind, project_id, raised_at").eq("status", "pending").order("raised_at").limit(200),
    supabase.from("milestones").select("id, project_id").eq("review_state", "draft").limit(1000),
    ctx.isPartnerships
      ? selectAll<{ project_id: string }>((f, t) =>
          supabase.from("donor_reports").select("project_id").eq("period_kind", "monthly").eq("period_start", lastMonth).range(f, t),
        )
      : Promise.resolve([] as { project_id: string }[]),
    ctx.isOps ? openReturnedUpdates(supabase, ctx.userId) : Promise.resolve([]),
  ]);

  const tasks: Task[] = [];
  if (ctx.isPartnerships) {
    const toApprove = ((pending.data ?? []) as unknown as { milestones: { project_id: string } }[]).filter((u) => isPship(u.milestones.project_id));
    tasks.push({ icon: ClipboardCheck, label: "Updates to approve", count: toApprove.length, href: "/approvals" });

    const crs = (changes.data ?? []).filter((c) => isPship(c.project_id as string));
    const itemChanges = crs.filter((c) => c.kind === "line_item");
    const budgetChanges = crs.filter((c) => c.kind === "budget");
    if (itemChanges.length)
      tasks.push({
        icon: PencilLine, label: "Changes proposed by Ops", count: itemChanges.length,
        href: `/projects/${itemChanges[0].project_id}?tab=items`, detail: titleOf.get(itemChanges[0].project_id as string),
      });
    if (budgetChanges.length)
      tasks.push({
        icon: Wallet, label: "Budget changes awaiting the donor", count: budgetChanges.length,
        href: `/projects/${budgetChanges[0].project_id}?tab=money`, detail: titleOf.get(budgetChanges[0].project_id as string),
      });

    const sent = new Set(reports.map((r) => r.project_id));
    const due = live.filter((p) => isPship(p.id) && (!p.start_date || p.start_date < lastMonth) && !sent.has(p.id));
    tasks.push({ icon: FileClock, label: "Monthly reports not sent", count: due.length, href: "/reports/status", detail: monthName(lastMonth) });
  }
  if (ctx.isOps) {
    const toCheck = (drafts.data ?? []).filter((m) => isOps(m.project_id as string));
    const projectsToCheck = Array.from(new Set(toCheck.map((m) => m.project_id as string)));
    if (projectsToCheck.length)
      tasks.push({
        icon: ListChecks, label: "Line items to check", count: toCheck.length,
        href: `/projects/${projectsToCheck[0]}?tab=items`, detail: titleOf.get(projectsToCheck[0]),
      });
    if (returned.length) tasks.push({ icon: Undo2, label: "Updates returned to you", count: returned.length, href: "/my-work" });
  }
  const open = tasks.filter((t) => t.count > 0);

  return (
    <Card className="gap-3">
      <CardHeader>
        <CardTitle className="text-base">Waiting for you</CardTitle>
      </CardHeader>
      <CardContent className="px-2">
        {open.length === 0 ? (
          <p className="px-4 pb-2 text-sm text-muted-foreground">Nothing waiting. You&apos;re all caught up.</p>
        ) : (
          <ul className="space-y-0.5">
            {open.map((t) => (
              <li key={t.label}>
                <Link href={t.href} className="flex items-center gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-accent">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                    <t.icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t.label}</span>
                    {t.detail && <span className="block truncate text-xs text-muted-foreground">{t.detail}</span>}
                  </span>
                  <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground tabular-nums">{t.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function monthName(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Portfolio money at a glance: budget, received and spent, for projects that have finance data. */
export async function FundCard({ supabase, projects }: { supabase: Supabase; projects: PortfolioProject[] }) {
  const withBudget = projects.filter((p) => !p.is_reference && p.status !== "cancelled" && (p.budget_inr ?? 0) > 0);
  const ids = new Set(withBudget.map((p) => p.id));
  const [donations, expenses] = await Promise.all([
    selectAll<{ project_id: string; amount_inr: string }>((f, t) => supabase.from("donations").select("project_id, amount_inr").range(f, t)),
    selectAll<{ project_id: string; amount_inr: string }>((f, t) => supabase.from("expenses").select("project_id, amount_inr").range(f, t)),
  ]);
  const budget = withBudget.reduce((n, p) => n + (p.budget_inr ?? 0), 0);
  const received = donations.filter((d) => ids.has(d.project_id)).reduce((n, d) => n + toNum(d.amount_inr), 0);
  const spent = expenses.filter((e) => ids.has(e.project_id)).reduce((n, e) => n + toNum(e.amount_inr), 0);
  if (!budget) return null;
  const pct = (v: number) => Math.min(100, (v / budget) * 100);

  return (
    <Link href="/finance" className="group block">
      <Card className="gap-3 transition-shadow group-hover:shadow-md">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Fund utilisation</CardTitle>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
        </CardHeader>
        <CardContent className="space-y-3">
          <p>
            <span className="text-3xl font-semibold tabular-nums">{formatPct(spent / budget)}</span>
            <span className="ml-2 text-sm text-muted-foreground">of budget spent</span>
          </p>
          <div className="relative h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="absolute inset-y-0 left-0 bg-chart-2/45" style={{ width: `${pct(received)}%` }} />
            <div className="absolute inset-y-0 left-0 bg-primary" style={{ width: `${pct(spent)}%` }} />
          </div>
          <dl className="grid grid-cols-3 gap-2 text-xs">
            <Fig label="Budget" value={formatINR(budget)} />
            <Fig label="Received" value={formatINR(received)} swatch="bg-chart-2/45" />
            <Fig label="Spent" value={formatINR(spent)} swatch="bg-primary" />
          </dl>
          <p className="text-xs text-muted-foreground">{withBudget.length} projects with finance data</p>
        </CardContent>
      </Card>
    </Link>
  );
}

function Fig({ label, value, swatch }: { label: string; value: string; swatch?: string }) {
  return (
    <div>
      <dt className="flex items-center gap-1 text-muted-foreground">
        {swatch && <span className={cn("size-2 rounded-full", swatch)} aria-hidden />}
        {label}
      </dt>
      <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
    </div>
  );
}

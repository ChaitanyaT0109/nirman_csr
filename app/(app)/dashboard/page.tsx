import Link from "next/link";
import { DownloadButton } from "@/components/download-button";
import { redirect } from "next/navigation";
import { AlertTriangle, CalendarClock, CheckCircle2, Clock, FolderKanban, TrendingUp, XCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "@/components/status-badge";
import { MilestoneProgress } from "@/components/milestone-progress";
import { StatusDonut } from "@/components/status-donut";
import { getSession } from "@/lib/session";
import { daysUntil, formatDate } from "@/lib/format";
import { normaliseMilestone, sortByRisk, STATUS_META, type MilestoneRow, type MilestoneStatus } from "@/lib/status";
import { cn } from "@/lib/utils";

const LIVE_STATUSES: MilestoneStatus[] = ["delayed", "at_risk", "on_track", "complete", "no_data"];

function DueLabel({ due, status }: { due: string | null; status: MilestoneStatus }) {
  const d = daysUntil(due);
  if (d === null) return <span className="text-muted-foreground">—</span>;
  const late = d < 0 && status !== "complete";
  return (
    <span className={cn("whitespace-nowrap", late && "font-medium text-status-delayed")}>
      {formatDate(due)}
      <span className="block text-xs text-muted-foreground">
        {status === "complete" ? "done" : d === 0 ? "due today" : d > 0 ? `in ${d} days` : `${-d} days late`}
      </span>
    </span>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ donor?: string }> }) {
  const { donor } = await searchParams;
  const { supabase, ctx } = await getSession();
  if (ctx.signupStatus) redirect("/welcome");
  if (ctx.isDonorOnly && Object.keys(ctx.roles).length === 0) redirect("/contributions");

  const { data, error } = await supabase.from("milestone_status").select("*");
  if (error) {
    return <p className="text-sm text-destructive">Could not load milestones: {error.message}</p>;
  }
  const all = (data ?? []).map(normaliseMilestone);
  const live = all.filter((r) => !r.is_reference);
  const reference = all.filter((r) => r.is_reference);

  const donors = Array.from(new Map(live.map((r) => [r.donor_id, r.donor_name])).entries()).sort((a, b) =>
    a[1].localeCompare(b[1]),
  );
  const filtered = donor ? live.filter((r) => r.donor_id === donor) : live;
  const count = (s: MilestoneStatus) => filtered.filter((r) => r.status === s).length;
  const pendingTotal = filtered.reduce((n, r) => n + r.pending_updates, 0);
  const projectCount = new Set(filtered.map((r) => r.project_id)).size;

  const byDonor = donors
    .filter(([id]) => !donor || id === donor)
    .map(([id, name]) => {
      const rows = live.filter((r) => r.donor_id === id);
      return { id, name, rows, total: rows.length };
    });

  const refProjects = Array.from(
    reference.reduce((map, r) => {
      const list = map.get(r.project_id) ?? [];
      list.push(r);
      map.set(r.project_id, list);
      return map;
    }, new Map<string, MilestoneRow[]>()),
  );

  const hour = Number(new Date().toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = ctx.fullName.split(/[\s(]/)[0];
  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Kolkata" });

  // Donors see outcomes, not Nirmaan's internal queue ("awaiting approval") or alarm wording
  const todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const next = filtered
    .filter((r) => r.status !== "complete" && r.due_date && r.due_date >= todayIso)
    .sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""))[0];
  const short = (t: string) => (t.length > 42 ? `${t.slice(0, 40)}…` : t);
  const donorKpis = [
    { label: "Projects you fund", value: projectCount, hint: "approved progress only", icon: FolderKanban, chip: "bg-primary/10 text-primary" },
    { label: "Milestones complete", value: count("complete"), hint: `of ${filtered.length} milestones`, icon: CheckCircle2, chip: "bg-status-on-track/10 text-status-on-track" },
    { label: "On track", value: count("on_track"), hint: "progressing as planned", icon: TrendingUp, chip: "bg-status-complete/10 text-status-complete" },
    {
      label: "Next milestone due",
      value: next?.due_date ? formatDate(next.due_date).replace(/ \d{4}$/, "") : "—",
      hint: next ? short(next.title) : "nothing due soon",
      icon: CalendarClock,
      chip: "bg-primary/10 text-primary",
    },
  ];
  const staffKpis = [
    { label: "Live projects", value: projectCount, hint: `${donor ? 1 : donors.length} donor${donors.length === 1 || donor ? "" : "s"}`, icon: FolderKanban, chip: "bg-primary/10 text-primary" },
    { label: "Delayed", value: count("delayed"), hint: "need action now", icon: XCircle, chip: "bg-status-delayed/10 text-status-delayed" },
    { label: "At risk", value: count("at_risk"), hint: "watch closely", icon: AlertTriangle, chip: "bg-status-at-risk/10 text-status-at-risk" },
    { label: "On track / complete", value: count("on_track") + count("complete"), hint: `of ${filtered.length} milestones`, icon: CheckCircle2, chip: "bg-status-on-track/10 text-status-on-track" },
    { label: "Awaiting approval", value: pendingTotal, hint: "field updates", icon: Clock, chip: "bg-status-complete/10 text-status-complete" },
  ];
  const kpis = ctx.isDonorOnly ? donorKpis : staffKpis;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-medium text-primary">
            {greeting}, {firstName} · {today}
          </p>
          <h1 className="text-3xl font-semibold tracking-tight">Portfolio dashboard</h1>
          <p className="text-sm text-muted-foreground">
            {ctx.isDonorOnly
              ? "Approved progress on the projects you fund."
              : "Every donor project and milestone in one view. Updates refresh automatically."}
          </p>
          {!ctx.isDonorOnly && (
            <div className="pt-1">
              <DownloadButton href="/export?type=portfolio" label="Download Excel (projects + line items by month)" />
            </div>
          )}
        </div>
        {donors.length > 1 && (
          <nav className="flex flex-wrap gap-1.5" aria-label="Filter by donor">
            <Link
              href="/dashboard"
              className={cn("rounded-full border bg-card px-3 py-1.5 text-xs font-medium shadow-xs transition-colors", !donor ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
            >
              All donors
            </Link>
            {donors.map(([id, name]) => (
              <Link
                key={id}
                href={`/dashboard?donor=${id}`}
                className={cn("rounded-full border bg-card px-3 py-1.5 text-xs font-medium shadow-xs transition-colors", donor === id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
              >
                {name}
              </Link>
            ))}
          </nav>
        )}
      </div>

      <section className={cn("grid grid-cols-2 gap-4", ctx.isDonorOnly ? "lg:grid-cols-4" : "md:grid-cols-3 xl:grid-cols-5")} aria-label="Key figures">
        {kpis.map((k) => (
          <Card key={k.label} className="gap-0 py-5 transition-shadow hover:shadow-md">
            <CardContent className="flex items-start justify-between gap-3 px-5">
              <div>
                <p className="text-sm text-muted-foreground">{k.label}</p>
                <p className="mt-1 text-3xl font-semibold tracking-tight whitespace-nowrap tabular-nums">{k.value}</p>
                <p className="mt-1 text-xs text-muted-foreground">{k.hint}</p>
              </div>
              <span className={cn("hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex", k.chip)}>
                <k.icon className="size-5" aria-hidden />
              </span>
            </CardContent>
          </Card>
        ))}
      </section>

      <section className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Milestones needing attention</CardTitle>
            <CardDescription>Sorted by risk, then due date. Only approved figures count toward progress.</CardDescription>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="pl-6">Status</TableHead>
                  <TableHead>Milestone</TableHead>
                  <TableHead>Due</TableHead>
                  <TableHead className="min-w-44 pr-6">Progress</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortByRisk(filtered).map((r) => (
                  <TableRow key={r.milestone_id}>
                    <TableCell className="pl-6 align-top">
                      <StatusBadge status={r.status} />
                      {r.pending_updates > 0 && (
                        <span className="mt-1 block text-xs text-muted-foreground">{r.pending_updates} awaiting approval</span>
                      )}
                    </TableCell>
                    <TableCell className="align-top whitespace-normal">
                      <Link href={`/projects/${r.project_id}`} className="font-medium hover:underline">
                        {r.title}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {r.project_title} · {r.donor_name}
                      </span>
                    </TableCell>
                    <TableCell className="align-top">
                      <DueLabel due={r.due_date} status={r.status} />
                    </TableCell>
                    <TableCell className="pr-6 align-top">
                      <MilestoneProgress row={r} />
                    </TableCell>
                  </TableRow>
                ))}
                {filtered.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="py-10 text-center text-sm text-muted-foreground">
                      No live milestones yet.{" "}
                      {ctx.isAdmin ? (
                        <Link href="/admin/import" className="font-medium text-primary hover:underline">
                          Import your existing spreadsheet
                        </Link>
                      ) : (
                        "An admin can import your existing spreadsheet."
                      )}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>Portfolio health</CardTitle>
            <CardDescription>Share of milestones on track or complete.</CardDescription>
          </CardHeader>
          <CardContent>
            <StatusDonut
              counts={{
                delayed: count("delayed"),
                at_risk: count("at_risk"),
                on_track: count("on_track"),
                complete: count("complete"),
                no_data: count("no_data"),
              }}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Status by donor</CardTitle>
            <CardDescription>Share of each donor&apos;s milestones by status.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {byDonor.map((d) => (
              <div key={d.id} className="space-y-1.5">
                <div className="flex justify-between text-sm">
                  <Link href={`/dashboard?donor=${d.id}`} className="font-medium hover:underline">
                    {d.name}
                  </Link>
                  <span className="text-muted-foreground">{d.total} milestones</span>
                </div>
                <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
                  {LIVE_STATUSES.map((s) => {
                    const n = d.rows.filter((r) => r.status === s).length;
                    if (!n) return null;
                    const color = {
                      delayed: "bg-status-delayed",
                      at_risk: "bg-status-at-risk",
                      on_track: "bg-status-on-track",
                      complete: "bg-status-complete",
                      no_data: "bg-muted-foreground/30",
                      reference: "bg-reference",
                    }[s];
                    return <div key={s} className={color} style={{ width: `${(n / d.total) * 100}%` }} />;
                  })}
                </div>
                <p className="text-xs text-muted-foreground">
                  {LIVE_STATUSES.map((s) => {
                    const n = d.rows.filter((r) => r.status === s).length;
                    return n ? `${n} ${STATUS_META[s].label.toLowerCase()}` : null;
                  })
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ))}
            {byDonor.length === 0 && <p className="text-sm text-muted-foreground">No donors to show.</p>}
          </CardContent>
        </Card>
        </div>
      </section>

      {refProjects.length > 0 && !donor && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold">Published reference</h2>
            <p className="text-sm text-muted-foreground">
              Real figures from Nirmaan and partner publications. Each one links to its source page; they are not
              mixed into live totals.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {refProjects.map(([id, rows]) => (
              <Link key={id} href={`/projects/${id}`} className="group">
                <Card className="h-full gap-2 py-4 transition-colors group-hover:border-reference/60">
                  <CardHeader className="px-4">
                    <CardTitle className="text-base">{rows[0].project_title}</CardTitle>
                    <CardDescription>{rows[0].donor_name}</CardDescription>
                  </CardHeader>
                  <CardContent className="px-4 text-sm text-muted-foreground">
                    {rows.length} published figure{rows.length === 1 ? "" : "s"}
                    {rows[0].period_label ? ` · ${rows[0].period_label}` : ""}
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { CircleCheck, CircleMinus, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ReportsNav } from "@/components/reports-nav";
import { getSession } from "@/lib/session";
import { loadPortfolioProjects, selectAll } from "@/lib/portfolio";
import { fyLabel, fyOf } from "@/lib/workflow";
import { cn } from "@/lib/utils";

const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
const PAGE = 50;

interface ReportCell {
  id: string;
  project_id: string;
  period_kind: "monthly" | "quarterly" | "annual" | "other";
  period_start: string;
  origin: "app" | "spreadsheet_import";
}

const pad = (n: number) => String(n).padStart(2, "0");
const monthStart = (fy: number, i: number) => `${i < 9 ? fy : fy + 1}-${pad(((i + 3) % 12) + 1)}-01`;
const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

type Search = Promise<{ fy?: string; q?: string; missing?: string; page?: string }>;

/** Which monthly, quarterly and annual reports each project has sent this financial year (like the Ops tracker's Reports Status sheet). */
export default async function ReportsStatusPage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && !ctx.isPartnerships && !ctx.isOps) redirect("/reports");

  const today = todayIST();
  const thisFy = fyOf(today);
  const fy = Number(sp.fy) >= 2000 && Number(sp.fy) <= thisFy ? Number(sp.fy) : thisFy;
  const fyStart = `${fy}-04-01`;
  const fyEnd = `${fy + 1}-03-31`;
  const thisMonth = `${today.slice(0, 7)}-01`;
  const q = (sp.q ?? "").trim().toLowerCase().slice(0, 80);
  const onlyMissing = sp.missing === "1";

  const [projects, reports] = await Promise.all([
    loadPortfolioProjects(supabase),
    selectAll<ReportCell>((f, t) =>
      supabase
        .from("donor_reports")
        .select("id, project_id, period_kind, period_start, origin")
        .in("period_kind", ["monthly", "quarterly", "annual"])
        .gte("period_start", fyStart)
        .lte("period_start", fyEnd)
        .range(f, t),
    ),
  ]);

  // A month's report is due once the month is over
  const lastMonthIdx = MONTHS.findIndex((_, i) => monthStart(fy, i) === thisMonth) - 1;
  const lastDue = fy < thisFy ? 11 : lastMonthIdx;
  const sent = new Map<string, ReportCell>();
  for (const r of reports) {
    const key = `${r.project_id}|${r.period_kind}|${r.period_start}`;
    if (!sent.has(key) || r.origin === "app") sent.set(key, r);
  }

  const inYear = projects.filter(
    (p) =>
      !p.is_reference &&
      p.status !== "cancelled" &&
      (!p.start_date || p.start_date <= fyEnd) &&
      (!p.end_date || p.end_date >= fyStart) &&
      (!q || [p.title, p.donor, p.location, p.district].some((v) => v?.toLowerCase().includes(q))),
  );
  // A report is only due while the project runs (by month)
  const ym = (d: string) => d.slice(0, 7);
  const active = (p: { start_date: string | null; end_date: string | null }, from: string, to: string) =>
    (!p.start_date || ym(p.start_date) <= ym(to)) && (!p.end_date || ym(p.end_date) >= ym(from));
  const lastMonth = lastDue >= 0 ? monthStart(fy, lastDue) : null;
  const dueLast = lastMonth ? inYear.filter((p) => active(p, lastMonth, lastMonth)) : [];
  const missingLast = (pid: string) => !!lastMonth && !sent.has(`${pid}|monthly|${lastMonth}`);
  const missingIds = new Set(dueLast.filter((p) => missingLast(p.id)).map((p) => p.id));
  const rows = (onlyMissing ? inYear.filter((p) => missingIds.has(p.id)) : inYear).sort((a, b) => a.title.localeCompare(b.title));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const shown = rows.slice((page - 1) * PAGE, page * PAGE);
  const lastLabel = lastDue >= 0 ? `${MONTHS[lastDue]} ${monthStart(fy, lastDue).slice(0, 4)}` : null;
  const sentLast = dueLast.length - missingIds.size;

  const href = (change: Record<string, string | null>) => {
    const params = new URLSearchParams();
    const next = { fy: fy === thisFy ? null : String(fy), q: q || null, missing: onlyMissing ? "1" : null, page: null, ...change };
    for (const [k, v] of Object.entries(next)) if (v) params.set(k, v);
    const s = params.toString();
    return `/reports/status${s ? `?${s}` : ""}`;
  };

  const cols = [
    ...MONTHS.map((m, i) => ({
      key: `monthly|${monthStart(fy, i)}`,
      label: m,
      due: i <= lastDue,
      current: monthStart(fy, i) === thisMonth,
      from: monthStart(fy, i),
      to: monthStart(fy, i),
    })),
    ...[0, 1, 2].map((n) => ({
      key: `quarterly|${monthStart(fy, n * 3)}`,
      label: `Q${n + 1}`,
      due: fy < thisFy || lastDue >= n * 3 + 2,
      current: false,
      from: monthStart(fy, n * 3),
      to: monthStart(fy, n * 3 + 2),
    })),
    { key: `annual|${fyStart}`, label: "Year", due: fy < thisFy, current: false, from: fyStart, to: monthStart(fy, 11) },
  ];

  return (
    <>
      <ReportsNav active="status" showStatus />

      <div className="flex flex-wrap items-center gap-2">
        <form action="/reports/status" className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input name="q" defaultValue={q} placeholder="Project, donor or place" aria-label="Search projects" className="h-9 pl-9" />
          {fy !== thisFy && <input type="hidden" name="fy" value={fy} />}
          {onlyMissing && <input type="hidden" name="missing" value="1" />}
        </form>
        {[thisFy, thisFy - 1].map((y) => (
          <Chip key={y} href={href({ fy: y === thisFy ? null : String(y) })} on={y === fy}>
            {fyLabel(y)}
          </Chip>
        ))}
        {lastLabel && (
          <Chip href={href({ missing: onlyMissing ? null : "1" })} on={onlyMissing}>
            {lastLabel} not sent
          </Chip>
        )}
        {lastLabel && (
          <p className="ml-auto text-sm text-muted-foreground tabular-nums">
            {lastLabel}: <span className="font-semibold text-foreground">{sentLast}</span> of {dueLast.length} sent
          </p>
        )}
      </div>

      <Card className="gap-0 overflow-hidden py-0">
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[56rem] border-collapse text-sm">
            <caption className="sr-only">
              Reports sent per project, {fyLabel(fy)}. A tick means sent; a dash means due but not sent.
            </caption>
            <thead>
              <tr className="border-b bg-muted/40 text-xs text-muted-foreground">
                <th scope="col" className="sticky left-0 z-10 min-w-56 bg-muted px-4 py-2 text-left font-medium">
                  Project
                </th>
                {cols.map((c, i) => (
                  <th
                    key={c.key}
                    scope="col"
                    className={cn("px-1 py-2 text-center font-medium", i === 12 && "border-l", c.current && "text-foreground")}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {shown.map((p) => (
                <tr key={p.id} className="hover:bg-accent/40">
                  <th scope="row" className="sticky left-0 z-10 max-w-72 bg-card px-4 py-2 text-left font-normal">
                    <Link href={`/projects/${p.id}?tab=log`} className="line-clamp-1 font-medium hover:underline">
                      {p.title}
                    </Link>
                    {p.donor && <span className="block truncate text-xs text-muted-foreground">{p.donor}</span>}
                  </th>
                  {cols.map((c, i) => {
                    const r = sent.get(`${p.id}|${c.key}`);
                    return (
                      <td key={c.key} className={cn("px-1 py-2 text-center", i === 12 && "border-l", c.current && "bg-primary/5")}>
                        {r ? (
                          r.origin === "app" ? (
                            <Link href={`/reports/${r.id}`} className="inline-flex rounded p-0.5 hover:bg-accent" title="Sent: open the edition">
                              <CircleCheck className="size-4 text-status-on-track" aria-hidden />
                              <span className="sr-only">Sent, open</span>
                            </Link>
                          ) : (
                            <span className="inline-flex p-0.5" title="Sent (Ops tracker)">
                              <CircleCheck className="size-4 text-status-on-track" aria-hidden />
                              <span className="sr-only">Sent</span>
                            </span>
                          )
                        ) : c.due && active(p, c.from, c.to) ? (
                          <span className="inline-flex p-0.5" title="Not sent">
                            <CircleMinus className="size-4 text-muted-foreground/70" aria-hidden />
                            <span className="sr-only">Not sent</span>
                          </span>
                        ) : (
                          <span className="sr-only">Not due yet</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {shown.length === 0 && (
                <tr>
                  <td colSpan={cols.length + 1} className="px-4 py-10 text-center text-sm text-muted-foreground">
                    {onlyMissing ? "Every report for last month has been sent." : "No projects match."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <CircleCheck className="size-3.5 text-status-on-track" aria-hidden /> Sent
          </span>
          <span className="inline-flex items-center gap-1">
            <CircleMinus className="size-3.5" aria-hidden /> Due, not sent
          </span>
          <span>Blank: not due yet</span>
        </p>
        {pages > 1 && (
          <nav aria-label="Pages" className="flex items-center gap-2">
            {page > 1 && (
              <Link href={href({ page: String(page - 1) })} className="rounded-md border px-2.5 py-1 hover:bg-accent">
                Previous
              </Link>
            )}
            <span className="tabular-nums">
              Page {page} of {pages}
            </span>
            {page < pages && (
              <Link href={href({ page: String(page + 1) })} className="rounded-md border px-2.5 py-1 hover:bg-accent">
                Next
              </Link>
            )}
          </nav>
        )}
      </div>
    </>
  );
}

function Chip({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={on ? "page" : undefined}
      className={cn(
        "rounded-full border px-3 py-1 text-sm transition-colors",
        on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
      )}
    >
      {children}
    </Link>
  );
}

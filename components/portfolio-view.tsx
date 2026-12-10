import Form from "next/form";
import { AskTracker } from "@/components/ai-tools";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { ReferenceBadge, StatusBadge, STATUS_ICONS } from "@/components/status-badge";
import { portfolioHref, type LiveStatus, type Portfolio } from "@/lib/portfolio";
import { statusMeta } from "@/lib/status";
import { VERTICALS, VERTICAL_KEYS } from "@/lib/verticals";
import { cn } from "@/lib/utils";

const CARDS: { key: LiveStatus | "completed"; status: "on_track" | "at_risk" | "delayed" | "complete"; tone: string }[] = [
  { key: "on_track", status: "on_track", tone: "text-status-on-track bg-status-on-track/10" },
  { key: "at_risk", status: "at_risk", tone: "text-status-at-risk bg-status-at-risk/10" },
  { key: "delayed", status: "delayed", tone: "text-status-delayed bg-status-delayed/10" },
  { key: "completed", status: "complete", tone: "text-status-complete bg-status-complete/10" },
];

/** Search, status cards, vertical chips, Live/Archived and the project list. Everything is a link. */
export function PortfolioView({ data, base, ai = false }: { data: Portfolio; base: string; ai?: boolean }) {
  const { params: p, counts } = data;
  const href = (change: Parameters<typeof portfolioHref>[2]) => portfolioHref(base, p, change);
  const filtered = Boolean(p.q || p.status || p.v);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex gap-2">
        <Form action={base} className="relative min-w-0 flex-1" role="search">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input
            name="q"
            defaultValue={p.q}
            placeholder="Search projects, donors, schools, villages, line items"
            aria-label="Search projects"
            maxLength={80}
            className="h-11 w-full rounded-xl border bg-card pr-24 pl-10 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
          />
          {p.v && <input type="hidden" name="v" value={p.v} />}
          {p.view === "archived" && <input type="hidden" name="view" value="archived" />}
          <button
            type="submit"
            className="absolute top-1/2 right-1.5 h-8 -translate-y-1/2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Search
          </button>
        </Form>
        {ai && <AskTracker base={base} />}
      </div>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Projects by status">
        {CARDS.map((c) => {
          const n = c.key === "completed" ? counts.completed : counts[c.key];
          const active = c.key === "completed" ? p.view === "archived" : p.view === "live" && p.status === c.key;
          const Icon = STATUS_ICONS[c.status];
          const target =
            c.key === "completed"
              ? href({ view: active ? "live" : "archived", status: null })
              : href({ view: "live", status: active ? null : c.key });
          return (
            <Link
              key={c.key}
              href={target}
              aria-current={active ? "true" : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-xl border bg-card p-3.5 shadow-xs transition-all hover:border-primary/40 hover:shadow-md xl:gap-2.5 xl:p-3",
                active && "border-primary ring-2 ring-primary/25",
              )}
            >
              <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl xl:size-9", c.tone)}>
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-2xl leading-none font-semibold tabular-nums">{n}</span>
                <span className="mt-1 block text-sm leading-tight text-muted-foreground">{statusMeta(c.status).label}</span>
              </span>
            </Link>
          );
        })}
      </section>

      <div className="flex flex-col gap-3 md:flex-row md:items-start">
        <nav className="inline-flex shrink-0 rounded-lg border bg-muted p-0.5 text-sm" aria-label="Live or archived">
          {(["live", "archived"] as const).map((v) => (
            <Link
              key={v}
              href={href({ view: v, status: null })}
              aria-current={p.view === v ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 font-medium text-muted-foreground transition-colors",
                p.view === v && "bg-card text-foreground shadow-xs",
              )}
            >
              {v === "live" ? "Live" : "Archived"}{" "}
              <span className="tabular-nums opacity-70">{v === "live" ? counts.live : counts.archived}</span>
            </Link>
          ))}
        </nav>
        <nav
          className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none] md:flex-wrap md:overflow-visible"
          aria-label="Filter by vertical"
        >
          <Chip href={href({ v: null })} active={!p.v}>
            All
          </Chip>
          {VERTICAL_KEYS.map((k) => {
            const n = data.verticalCounts.get(k) ?? 0;
            if (!n && p.v !== k) return null;
            const V = VERTICALS[k];
            return (
              <Chip key={k} href={href({ v: p.v === k ? null : k })} active={p.v === k}>
                <V.icon className="size-3.5" aria-hidden />
                {V.short}
                <span className="tabular-nums opacity-60">{n}</span>
              </Chip>
            );
          })}
        </nav>
      </div>

      {filtered && (
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          <span>
            {data.total} project{data.total === 1 ? "" : "s"}
          </span>
          {p.status && <FilterTag href={href({ status: null })}>{statusMeta(p.status).label}</FilterTag>}
          {p.v && <FilterTag href={href({ v: null })}>{VERTICALS[p.v].short}</FilterTag>}
          {p.q && <FilterTag href={href({ q: null })}>“{p.q}”</FilterTag>}
          <Link href={portfolioHref(base, p, { q: null, status: null, v: null })} className="font-medium text-primary hover:underline">
            Clear all
          </Link>
        </p>
      )}
      {!filtered && p.view === "live" && counts.no_data > 0 && (
        <p className="text-sm text-muted-foreground">
          <Link href={href({ status: "no_data" })} className="underline-offset-4 hover:text-foreground hover:underline">
            {counts.no_data} live project
            {counts.no_data === 1 ? " has" : "s have"} no status yet
          </Link>
        </p>
      )}

      <Card className="gap-0 overflow-hidden py-0">
        <ul className="divide-y" aria-label="Projects">
          {data.rows.map((r) => {
            const Icon = STATUS_ICONS[r.health];
            const place = [r.district ?? r.location, r.state].filter(Boolean).join(", ");
            return (
              <li key={r.id}>
                <Link
                  href={`/projects/${r.id}`}
                  className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-accent/60 focus-visible:bg-accent focus-visible:outline-none sm:px-5"
                >
                  <Icon className={cn("hidden size-5 shrink-0 sm:block", statusMeta(r.health).className.split(" ")[0])} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{r.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[r.donor, place].filter(Boolean).join(" · ") || "-"}
                    </span>
                  </span>
                  {r.is_reference ? <ReferenceBadge /> : <StatusBadge status={r.health} />}
                  <ChevronRight className="hidden size-4 shrink-0 text-muted-foreground sm:block" aria-hidden />
                </Link>
              </li>
            );
          })}
          {data.rows.length === 0 && (
            <li className="px-5 py-12 text-center text-sm text-muted-foreground">
              No projects match.{" "}
              {filtered && (
                <Link
                  href={portfolioHref(base, p, {
                    q: null,
                    status: null,
                    v: null,
                  })}
                  className="font-medium text-primary hover:underline"
                >
                  Clear filters
                </Link>
              )}
            </li>
          )}
        </ul>
      </Card>

      {data.pages > 1 && (
        <nav className="flex items-center justify-between text-sm" aria-label="Pages">
          <PageLink href={data.page > 1 ? href({ page: data.page - 1 }) : null}>
            <ChevronLeft className="size-4" aria-hidden /> Previous
          </PageLink>
          <span className="text-muted-foreground tabular-nums">
            Page {data.page} of {data.pages}
          </span>
          <PageLink href={data.page < data.pages ? href({ page: data.page + 1 }) : null}>
            Next <ChevronRight className="size-4" aria-hidden />
          </PageLink>
        </nav>
      )}
    </div>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors hover:bg-accent",
        active && "border-primary bg-primary text-primary-foreground hover:bg-primary/90",
      )}
    >
      {children}
    </Link>
  );
}

function FilterTag({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground hover:bg-accent"
    >
      {children}
      <X className="size-3" aria-label="Remove filter" />
    </Link>
  );
}

function PageLink({ href, children }: { href: string | null; children: React.ReactNode }) {
  if (!href) return <span className="inline-flex items-center gap-1 text-muted-foreground/50">{children}</span>;
  return (
    <Link href={href} className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium hover:bg-accent">
      {children}
    </Link>
  );
}

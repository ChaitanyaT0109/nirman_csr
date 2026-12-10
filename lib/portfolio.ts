import type { createClient } from "@/lib/supabase/server";
import { projectHealth, statusMeta, type MilestoneStatus } from "@/lib/status";
import { isVertical, type Vertical } from "@/lib/verticals";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** PostgREST returns at most 1,000 rows per request: page through bigger results. */
export async function selectAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  size = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < size) return out;
  }
}

/**
 * Reads rows for a long list of ids in batches (`.in(...)` keeps each query on an index), a few
 * batches at a time, each paged past the 1,000-row limit.
 */
export async function selectByIds<T>(
  ids: string[],
  page: (ids: string[], from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  batch = 100,
  parallel = 4,
): Promise<T[]> {
  const groups: string[][] = [];
  for (let i = 0; i < ids.length; i += batch) groups.push(ids.slice(i, i + batch));
  const out: T[] = [];
  for (let i = 0; i < groups.length; i += parallel) {
    const parts = await Promise.all(groups.slice(i, i + parallel).map((g) => selectAll<T>((a, b) => page(g, a, b))));
    for (const part of parts) out.push(...part);
  }
  return out;
}

export interface PortfolioProject {
  id: string;
  title: string;
  program: string;
  vertical: Vertical | null;
  status: string;
  rag: string | null;
  rag_reason: string | null;
  location: string | null;
  district: string | null;
  state: string | null;
  is_reference: boolean;
  start_date: string | null;
  end_date: string | null;
  budget_inr: number | null;
  seeking_funding: boolean;
  donor: string | null;
  health: MilestoneStatus;
}

export type LiveStatus = "on_track" | "at_risk" | "delayed" | "no_data";
export const LIVE_STATUSES: LiveStatus[] = ["delayed", "at_risk", "on_track", "no_data"];

export interface PortfolioParams {
  q: string;
  status: LiveStatus | null;
  v: Vertical | null;
  view: "live" | "archived";
  page: number;
}

export function parsePortfolioParams(sp: Record<string, string | string[] | undefined>): PortfolioParams {
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined)) ?? "";
  const status = one("status");
  const page = Number.parseInt(one("page"), 10);
  return {
    q: one("q").trim().slice(0, 80),
    status: (LIVE_STATUSES as string[]).includes(status) ? (status as LiveStatus) : null,
    v: isVertical(one("v")) ? (one("v") as Vertical) : null,
    view: one("view") === "archived" ? "archived" : "live",
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

/** Builds a portfolio URL from the current params plus changes (empty values are dropped). */
export function portfolioHref(base: string, p: PortfolioParams, change: Partial<Record<keyof PortfolioParams, string | number | null>>) {
  const merged: Record<string, string | number | null> = { q: p.q, status: p.status, v: p.v, view: p.view === "live" ? null : p.view, page: null, ...change };
  if (merged.view === "live") merged.view = null;
  if (merged.page === 1) merged.page = null;
  const qs = new URLSearchParams();
  for (const [k, val] of Object.entries(merged)) if (val !== null && val !== undefined && val !== "") qs.set(k, String(val));
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

const PAGE_SIZE = 40;
const isArchived = (p: Pick<PortfolioProject, "status" | "is_reference">) =>
  p.is_reference || p.status === "completed" || p.status === "cancelled";

export async function loadPortfolioProjects(supabase: Supabase): Promise<PortfolioProject[]> {
  const rows = await selectAll<Record<string, unknown>>((from, to) =>
    supabase
      .from("projects")
      .select(
        "id, title, program, vertical, status, rag, rag_reason, location, district, state, is_reference, start_date, end_date, budget_inr, seeking_funding, donors!projects_donor_id_fkey(name)",
      )
      .order("title")
      .range(from, to),
  );
  return rows.map((r) => {
    const p = {
      ...(r as unknown as PortfolioProject),
      vertical: isVertical(r.vertical) ? (r.vertical as Vertical) : null,
      budget_inr: r.budget_inr == null ? null : Number(r.budget_inr),
      donor: ((r.donors as { name: string } | null)?.name as string | undefined) ?? null,
    };
    return { ...p, health: projectHealth(p) };
  });
}

export async function loadPortfolio(supabase: Supabase, params: PortfolioParams) {
  const all = await loadPortfolioProjects(supabase);

  // Search: every word must appear in the project's title, programme, place or donor,
  // or the whole phrase in one of its line items
  let lineItemHits = new Set<string>();
  if (params.q.length >= 2) {
    const like = params.q.replace(/[\\%_]/g, (c) => `\\${c}`);
    const { data } = await supabase.from("milestones").select("project_id").ilike("title", `%${like}%`).limit(1000);
    lineItemHits = new Set((data ?? []).map((m) => m.project_id as string));
  }
  const words = params.q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (p: PortfolioProject) => {
    if (!words.length) return true;
    if (lineItemHits.has(p.id)) return true;
    const hay = [p.title, p.program, p.location, p.district, p.state, p.donor].filter(Boolean).join(" ").toLowerCase();
    return words.every((w) => hay.includes(w));
  };

  const searched = all.filter(matches);
  const inVertical = searched.filter((p) => !params.v || p.vertical === params.v);
  const live = inVertical.filter((p) => !isArchived(p));
  const archived = inVertical.filter((p) => isArchived(p));

  const counts = {
    on_track: live.filter((p) => p.health === "on_track").length,
    at_risk: live.filter((p) => p.health === "at_risk").length,
    delayed: live.filter((p) => p.health === "delayed").length,
    no_data: live.filter((p) => p.health === "no_data").length,
    completed: archived.filter((p) => !p.is_reference).length,
    live: live.length,
    archived: archived.length,
  };

  // Chip counts follow the current tab and search (not the vertical itself)
  const tabPool = searched.filter((p) => (params.view === "archived" ? isArchived(p) : !isArchived(p)));
  const verticalCounts = new Map<string, number>();
  for (const p of tabPool) if (p.vertical) verticalCounts.set(p.vertical, (verticalCounts.get(p.vertical) ?? 0) + 1);

  const list =
    params.view === "archived"
      ? [...archived].sort((a, b) => Number(a.is_reference) - Number(b.is_reference) || (b.end_date ?? "").localeCompare(a.end_date ?? ""))
      : live
          .filter((p) => !params.status || p.health === params.status)
          .sort((a, b) => statusMeta(a.health).rank - statusMeta(b.health).rank || a.title.localeCompare(b.title));

  const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const page = Math.min(params.page, pages);
  return {
    all,
    rows: list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    total: list.length,
    page,
    pages,
    counts,
    verticalCounts,
    tabPoolSize: tabPool.length,
    params: { ...params, page },
  };
}

export type Portfolio = Awaited<ReturnType<typeof loadPortfolio>>;

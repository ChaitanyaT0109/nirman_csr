"use server";

import { z } from "zod";
import { getSession } from "@/lib/session";
import { AI_INPUT_MAX, aiEnabled, aiJson, numbersIn } from "@/lib/ai";
import { hasPersonalData, PERSONAL_DATA_MESSAGE, redactPersonalData } from "@/lib/personal-data";
import { buildEditionPayload } from "@/lib/edition";
import { formatDate, formatNumber } from "@/lib/format";
import { normaliseMilestone } from "@/lib/status";
import { LIVE_STATUSES, portfolioHref, type PortfolioParams } from "@/lib/portfolio";
import { isVertical, VERTICALS } from "@/lib/verticals";

const uuid = z.string().uuid();
type Result<T> = { ok: true; data: T } | { ok: false; message: string };

// ------------------------------------------------------------------ 1. draft the donor message

/**
 * Partnerships: drafts the edition's message to the donor from APPROVED, agreed line items only.
 * Numbers that aren't in those facts, and "X of Y" figures that don't match an approved total,
 * are listed back so a person checks them before issuing.
 */
export async function draftEditionIntro(projectId: string, donorId: string, period: string): Promise<Result<{ text: string; unchecked: string[] }>> {
  if (!aiEnabled()) return { ok: false, message: "AI isn't set up on this server." };
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(donorId).success) return { ok: false, message: "Unknown project." };
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && ctx.roles[projectId] !== "partnerships") return { ok: false, message: "Only the Partnerships team on this project can draft editions." };

  const payload = await buildEditionPayload(supabase, projectId, donorId, period.slice(0, 60), null, ctx.fullName);
  if (!payload) return { ok: false, message: "That donor doesn't fund this project." };

  // Facts only: project, line items with approved totals and statuses, recent approved updates. No people.
  // Totals come first and are labelled as the current position; updates are dated increments already
  // counted in those totals (otherwise a model may quote an old increment as the total).
  const facts = [
    `Project: ${payload.project.title} (${payload.project.program}${payload.project.location ? `, ${payload.project.location}` : ""})`,
    `Reporting period: ${payload.period_label}`,
    "Line items, current approved position (use these totals):",
    ...payload.milestones.map((m) => {
      const figure =
        m.approved_actual != null
          ? `${formatNumber(m.approved_actual)}${m.target_value != null ? ` of ${formatNumber(m.target_value)}` : ""} ${m.unit} achieved so far`
          : (m.approved_text ?? "no approved figure yet");
      const due = m.due_date ? `, due ${formatDate(m.due_date)}` : "";
      return `- ${m.title}: ${m.status.replace("_", " ")}; ${figure}${due}`;
    }),
    "Recent approved updates, newest first (each is an increment ALREADY INCLUDED in the totals above):",
    ...payload.highlights.slice(0, 8).map((h) => `- ${formatDate(h.date)}, ${h.milestone_title}: +${h.value_label}${h.note ? `. Note: ${h.note}` : ""}`),
  ].join("\n");
  const factsText = redactPersonalData(facts).slice(0, 6000);

  const r = await aiJson({
    userId: ctx.userId,
    system:
      "You write short, warm, factual progress messages from an Indian NGO (Nirmaan) to a CSR donor. " +
      "Use only the facts given. Never invent numbers, names, dates or outcomes. " +
      "For progress, always quote the line-item totals as 'X of Y' exactly as given; recent updates are increments already counted in those totals, never the total. " +
      "Write every number as digits. Mention what is on track and, honestly, what is delayed or at risk. " +
      "Mention a date only where it matters (for example a missed due date), never list every update's date. " +
      "3 to 5 sentences, plain English, no headings, no bullet points, no greeting line and no sign-off. " +
      "Use plain punctuation: commas and full stops, never long dashes or arrows. " +
      'Return {"text": "..."}.',
    user: factsText,
    schema: z.object({ text: z.string().trim().min(20).max(1500) }),
  });
  if (!r.ok) return r;

  // Check 1: numbers that appear nowhere in the facts.
  const known = new Set(numbersIn(factsText));
  const unchecked = Array.from(new Set(numbersIn(r.data.text).filter((n) => !known.has(n))));
  // Check 2: "X of Y" where Y is a line item's target but X isn't its approved total.
  const norm = (v: unknown) => String(v).replace(/,/g, "").replace(/\.0+$/, "");
  const totals = payload.milestones
    .filter((m) => m.approved_actual != null && m.target_value != null)
    .map((m) => ({ actual: norm(m.approved_actual), target: norm(m.target_value) }));
  for (const match of r.data.text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s+(?:of|out of)\s+(?:the\s+|its\s+)?(?:planned\s+|targeted\s+|target(?:ed)?\s+)?(\d[\d,]*(?:\.\d+)?)/gi)) {
    const [x, y] = [norm(match[1]), norm(match[2])];
    const items = totals.filter((t) => t.target === y);
    if (items.length && !items.some((t) => t.actual === x)) {
      unchecked.push(`${match[1]} of ${match[2]} (approved: ${items.map((t) => t.actual).join(" or ")} of ${match[2]})`);
    }
  }
  return { ok: true, data: { text: r.data.text, unchecked } };
}

// ------------------------------------------------------------------ 2. Ops quick update

export interface QuickUpdate {
  milestoneId: string;
  status: "on_track" | "at_risk" | "delayed" | "completed" | "";
  value: string;
  note: string;
}

/**
 * Ops: turns one line of plain text into a suggested update (line item, status, figure, note),
 * limited to this project's agreed line items. The person checks it and submits it for approval.
 */
export async function suggestQuickUpdate(projectId: string, text: string): Promise<Result<QuickUpdate>> {
  if (!aiEnabled()) return { ok: false, message: "AI isn't set up on this server." };
  if (!uuid.safeParse(projectId).success) return { ok: false, message: "Unknown project." };
  const said = text.trim();
  if (said.length < 5) return { ok: false, message: "Write a few words about what happened." };
  if (said.length > AI_INPUT_MAX) return { ok: false, message: `Keep it under ${AI_INPUT_MAX} characters.` };
  if (hasPersonalData(said)) return { ok: false, message: PERSONAL_DATA_MESSAGE };

  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && ctx.roles[projectId] !== "operations") return { ok: false, message: "Only the Ops team on this project can log updates." };

  const { data } = await supabase.from("milestone_status").select("*").eq("project_id", projectId).eq("is_tracked", true);
  const items = (data ?? []).map(normaliseMilestone).filter((m) => m.status !== "complete");
  if (!items.length) return { ok: false, message: "This project has no open agreed line items." };
  const keyed = items.slice(0, 60).map((m, i) => ({ key: `L${i + 1}`, m }));

  const r = await aiJson({
    userId: ctx.userId,
    system:
      "You help a field manager turn a short note into a progress update for ONE line item. " +
      "Pick the single best matching line item key from the list. status is one of on_track, at_risk, delayed, completed, or null if unclear. " +
      "value is a number ONLY if the note states new countable progress for a number line item (otherwise null). " +
      "note is one or two short sentences in plain English that keep every fact from the field note and add nothing; drop any personal names. " +
      'Return {"item": "L1", "status": "on_track" | "at_risk" | "delayed" | "completed" | null, "value": number | null, "note": "..."}.',
    user: [
      "Line items:",
      ...keyed.map(({ key, m }) => `${key}: ${m.title} [${m.kind === "number" ? `number, unit: ${m.metric_unit}` : "deliverable"}]`),
      "",
      `Field note: ${said}`,
    ].join("\n"),
    schema: z.object({
      item: z.string(),
      status: z.enum(["on_track", "at_risk", "delayed", "completed"]).nullable(),
      value: z.number().min(0).max(10_000_000).nullable(),
      note: z.string().trim().max(400),
    }),
    maxTokens: 300,
  });
  if (!r.ok) return r;

  const pick = keyed.find((k) => k.key === r.data.item.trim().toUpperCase());
  if (!pick) return { ok: false, message: "The AI couldn't match a line item. Pick it yourself below." };
  const note = hasPersonalData(r.data.note) ? said : r.data.note || said;
  return {
    ok: true,
    data: {
      milestoneId: pick.m.milestone_id,
      status: r.data.status ?? "",
      value: pick.m.kind === "number" && r.data.value != null ? String(r.data.value) : "",
      note: note.slice(0, 2000),
    },
  };
}

// ------------------------------------------------------------------ 3. ask the tracker

/**
 * Turns a plain-English question into the portfolio's own filters (status, vertical, search
 * words, live/archived). It never queries the database itself: the filters run as normal.
 */
export async function askTracker(question: string, base: string): Promise<Result<{ href: string; summary: string }>> {
  if (!aiEnabled()) return { ok: false, message: "AI isn't set up on this server." };
  const q = question.trim();
  if (q.length < 3) return { ok: false, message: "Ask a question, e.g. delayed education projects in Hyderabad." };
  if (q.length > AI_INPUT_MAX) return { ok: false, message: `Keep it under ${AI_INPUT_MAX} characters.` };
  const target = base === "/projects" ? "/projects" : "/dashboard";
  const { ctx } = await getSession();
  if (ctx.isDonorOnly) return { ok: false, message: "Search is for the Nirmaan team." };

  const verticals = Object.entries(VERTICALS).map(([k, v]) => `${k} (${v.label})`).join(", ");
  const r = await aiJson({
    userId: ctx.userId,
    system:
      "You convert a question about an NGO's project portfolio into filters. " +
      `status: one of ${LIVE_STATUSES.join(", ")} (no_data = no status yet), "completed" for finished/archived projects, or null. ` +
      `vertical: one of these keys or null: ${verticals}. ` +
      "words: at most 3 search words for a place (school, village, district, state), donor or programme name, or empty string. Do not put status or vertical words here. " +
      'summary: a few words describing the filter, e.g. "Delayed education projects in Hyderabad". ' +
      'Return {"status": ..., "vertical": ..., "words": "...", "summary": "..."}.',
    user: q,
    schema: z.object({
      status: z.string().nullable(),
      vertical: z.string().nullable(),
      words: z.string().max(80),
      summary: z.string().max(120),
    }),
    maxTokens: 200,
  });
  if (!r.ok) return r;

  const completed = r.data.status === "completed";
  const status = r.data.status && (LIVE_STATUSES as string[]).includes(r.data.status) ? (r.data.status as PortfolioParams["status"]) : null;
  const v = isVertical(r.data.vertical) ? r.data.vertical : null;
  const words = r.data.words.replace(/[^\p{L}\p{N}\s&.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  const empty: PortfolioParams = { q: "", status: null, v: null, view: "live", page: 1 };
  const href = portfolioHref(target, empty, { q: words || null, status: completed ? null : status, v, view: completed ? "archived" : "live" });
  return { ok: true, data: { href, summary: r.data.summary || "Filters applied" } };
}

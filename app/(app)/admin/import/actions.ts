"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { mapRecords, MAX_IMPORT_ROWS, type ImportRow } from "@/lib/import";

export interface ImportResult {
  ok: boolean;
  message: string;
  created?: { donors: number; projects: number; milestones: number; figures: number };
  skippedExisting?: number;
  failed?: { line: number; message: string }[];
}

const inputSchema = z.object({
  headers: z.array(z.string().max(80)).max(80),
  records: z.array(z.record(z.string(), z.string().max(5000))).max(MAX_IMPORT_ROWS),
  mode: z.enum(["active", "reference"]),
  partnershipsUserId: z.string().uuid().nullable(),
  opsUserId: z.string().uuid().nullable(),
});

/**
 * Imports validated spreadsheet rows. Runs with the admin's own session, so
 * RLS still applies (admin-only inserts). Idempotent: re-importing the same
 * milestone (same project + title + period) is skipped, never double-counted.
 */
export async function importSpreadsheet(input: z.infer<typeof inputSchema>): Promise<ImportResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "The file couldn't be read. Check it's a CSV under 2,000 rows." };
  const { headers, records, mode, partnershipsUserId, opsUserId } = parsed.data;

  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin) return { ok: false, message: "Only admins can import data." };

  // Never trust the browser's preview: map and validate again here.
  const mapped = mapRecords(headers, records, mode);
  if (mapped.rows.length === 0) return { ok: false, message: "No valid rows to import." };

  const created = { donors: 0, projects: 0, milestones: 0, figures: 0 };
  const failed: { line: number; message: string }[] = [];
  let skippedExisting = 0;

  const donorIds = new Map<string, string>();
  const projectIds = new Map<string, string>();
  const metricIds = new Map<string, string>();
  const sourceIds = new Map<string, string>();

  // Project date range = earliest start / latest due across its rows
  const projectSpan = new Map<string, { start: string | null; end: string | null }>();
  for (const r of mapped.rows) {
    const key = `${r.donor}|${r.project}`;
    const span = projectSpan.get(key) ?? { start: null, end: null };
    if (r.start_date && (!span.start || r.start_date < span.start)) span.start = r.start_date;
    if (r.due_date && (!span.end || r.due_date > span.end)) span.end = r.due_date;
    projectSpan.set(key, span);
  }

  async function donorId(r: ImportRow): Promise<string> {
    const cached = donorIds.get(r.donor);
    if (cached) return cached;
    const { data: existing } = await supabase.from("donors").select("id").eq("name", r.donor).maybeSingle();
    let id = existing?.id as string | undefined;
    if (!id) {
      const { data, error } = await supabase.from("donors").insert({ name: r.donor, funding_type: r.funding_type }).select("id").single();
      if (error) throw new Error(`Donor: ${error.message}`);
      id = data.id as string;
      created.donors++;
    }
    donorIds.set(r.donor, id);
    return id;
  }

  async function projectId(r: ImportRow, donor: string): Promise<string> {
    const key = `${r.donor}|${r.project}`;
    const cached = projectIds.get(key);
    if (cached) return cached;
    const { data: existing } = await supabase
      .from("projects")
      .select("id")
      .eq("donor_id", donor)
      .eq("title", r.project)
      .limit(1)
      .maybeSingle();
    let id = existing?.id as string | undefined;
    if (!id) {
      const span = projectSpan.get(key);
      const { data, error } = await supabase
        .from("projects")
        .insert({
          donor_id: donor,
          title: r.project,
          program: r.program,
          location: r.location,
          budget_inr: r.budget_inr,
          start_date: span?.start ?? null,
          end_date: span?.end ?? null,
          is_reference: mode === "reference",
          notes: mode === "reference" ? "Imported from published sources." : "Imported from spreadsheet.",
        })
        .select("id")
        .single();
      if (error) throw new Error(`Project: ${error.message}`);
      id = data.id as string;
      created.projects++;
      const members = [
        partnershipsUserId && { project_id: id, user_id: partnershipsUserId, role: "partnerships" },
        opsUserId && mode === "active" && opsUserId !== partnershipsUserId && { project_id: id, user_id: opsUserId, role: "operations" },
      ].filter(Boolean);
      if (members.length) {
        const { error: mErr } = await supabase.from("project_members").upsert(members as never, { onConflict: "project_id,user_id", ignoreDuplicates: true });
        if (mErr) throw new Error(`Access: ${mErr.message}`);
      }
    }
    projectIds.set(key, id);
    return id;
  }

  async function metricId(r: ImportRow, project: string): Promise<string> {
    const key = `${project}|${r.metric}|${r.unit}`;
    const cached = metricIds.get(key);
    if (cached) return cached;
    const { data: existing } = await supabase
      .from("metrics")
      .select("id")
      .eq("project_id", project)
      .eq("name", r.metric)
      .eq("unit", r.unit)
      .limit(1)
      .maybeSingle();
    let id = existing?.id as string | undefined;
    if (!id) {
      const { data, error } = await supabase.from("metrics").insert({ project_id: project, name: r.metric, unit: r.unit }).select("id").single();
      if (error) throw new Error(`Metric: ${error.message}`);
      id = data.id as string;
    }
    metricIds.set(key, id);
    return id;
  }

  async function sourceId(r: ImportRow): Promise<string | null> {
    if (!r.source) return null;
    const key = r.source.url ?? `${r.source.publisher}|${r.source.title}`;
    const cached = sourceIds.get(key);
    if (cached) return cached;
    let q = supabase.from("sources").select("id").limit(1);
    q = r.source.url ? q.eq("url", r.source.url) : q.eq("title", r.source.title).eq("publisher", r.source.publisher);
    const { data: existing } = await q.maybeSingle();
    let id = existing?.id as string | undefined;
    if (!id) {
      const { data, error } = await supabase
        .from("sources")
        .insert({ url: r.source.url, title: r.source.title, publisher: r.source.publisher, type: r.source.type })
        .select("id")
        .single();
      if (error) throw new Error(`Source: ${error.message}`);
      id = data.id as string;
    }
    sourceIds.set(key, id);
    return id;
  }

  for (const r of mapped.rows) {
    try {
      const donor = await donorId(r);
      const project = await projectId(r, donor);

      let dupQuery = supabase.from("milestones").select("id").eq("project_id", project).eq("title", r.milestone).limit(1);
      dupQuery = r.period ? dupQuery.eq("period_label", r.period) : dupQuery.is("period_label", null);
      const { data: dup } = await dupQuery.maybeSingle();
      if (dup) {
        skippedExisting++;
        continue;
      }

      const metric = await metricId(r, project);
      const source = await sourceId(r);
      const hasTarget = r.target_value !== null || r.target_text !== null;

      const { data: ms, error: msErr } = await supabase
        .from("milestones")
        .insert({
          project_id: project,
          title: r.milestone,
          metric_id: metric,
          start_date: r.start_date,
          due_date: r.due_date,
          target_value: r.target_value,
          target_text: r.target_text,
          target_source_id: hasTarget ? source : null,
          target_locator: hasTarget ? r.locator : null,
          scope_label: r.scope,
          period_label: r.period,
        })
        .select("id")
        .single();
      if (msErr) throw new Error(`Milestone: ${msErr.message}`);
      created.milestones++;

      if (r.actual_value !== null || r.actual_text !== null) {
        const { error: upErr } = await supabase.from("progress_updates").insert({
          milestone_id: ms.id,
          origin: mode === "reference" ? "public_import" : "spreadsheet_import",
          status: "approved",
          value_form: r.actual_value !== null ? "exact" : "qualified",
          metric_value: r.actual_value,
          reported_text: r.actual_value !== null ? null : r.actual_text,
          source_id: source,
          locator: r.locator,
          note: r.notes ?? (mode === "active" ? "Opening balance imported from spreadsheet." : null),
          submitted_by: ctx.userId,
          reviewed_by: ctx.userId,
          reviewed_at: new Date().toISOString(),
        });
        if (upErr) throw new Error(`Figure: ${upErr.message}`);
        created.figures++;
      }
    } catch (e) {
      failed.push({ line: r.line, message: e instanceof Error ? e.message : "Failed" });
      if (failed.length >= 20) break;
    }
  }

  revalidatePath("/", "layout");
  const total = created.milestones;
  return {
    ok: failed.length === 0,
    message:
      failed.length === 0
        ? `Imported ${total} milestone${total === 1 ? "" : "s"} across ${created.projects} new project${created.projects === 1 ? "" : "s"}.`
        : `Imported ${total} milestones; ${failed.length} row(s) failed.`,
    created,
    skippedExisting,
    failed,
  };
}

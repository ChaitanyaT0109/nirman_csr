"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { fieldErrors, formValues, type ActionResult } from "@/lib/validation";
import { DELIVERABLE_METRIC, LINE_ITEM_KEYS, lineItemSchema } from "@/lib/line-items";
import { formatDate } from "@/lib/format";

function lineItemError(error: { code?: string; message: string }): string {
  // The database's own guard messages are written for people; pass them through.
  if (error.code === "23503" || error.code === "42501") {
    if (/line item|measure/i.test(error.message)) return error.message;
  }
  if (error.code === "42501" || /row-level security/i.test(error.message)) {
    return "Only the Partnerships team on this project can change its line items.";
  }
  if (error.code === "23514") return "One of the values isn't allowed. Check the dates and the target.";
  return "Couldn't save the line item. Try again.";
}

/** Adds or edits one MoU line item. Admin or Partnerships on the project only. */
export async function saveLineItem(formData: FormData): Promise<ActionResult> {
  const parsed = lineItemSchema.safeParse(formValues(formData, LINE_ITEM_KEYS));
  if (!parsed.success) {
    return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  }
  const v = parsed.data;
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && ctx.roles[v.projectId] !== "partnerships") {
    return { ok: false, message: "Only the Partnerships team on this project can change its line items." };
  }

  const { data: project } = await supabase
    .from("projects")
    .select("start_date, end_date, is_reference")
    .eq("id", v.projectId)
    .maybeSingle();
  if (!project) return { ok: false, message: "Project not found." };
  if (project.is_reference) return { ok: false, message: "Published reference projects can't be edited." };

  // Line items must sit inside the project's dates (the MoU period)
  const outside = (d: string | null) =>
    d && ((project.start_date && d < project.start_date) || (project.end_date && d > project.end_date));
  if (outside(v.startDate || null) || outside(v.dueDate)) {
    const err = `Must fall within the project period (${formatDate(project.start_date)} to ${formatDate(project.end_date)}). Change the project dates first if the MoU changed.`;
    return {
      ok: false,
      message: "A date is outside the project period.",
      fieldErrors: outside(v.dueDate) ? { dueDate: err } : { startDate: err },
    };
  }

  // Which measure? Reuse an identical one on this project instead of making duplicates.
  let metricId = v.kind === "number" && v.metricId && v.metricId !== "new" ? v.metricId : null;
  if (!metricId) {
    const name = v.kind === "deliverable" ? DELIVERABLE_METRIC.name : v.metricName;
    const unit = v.kind === "deliverable" ? DELIVERABLE_METRIC.unit : v.unit;
    const { data: existing } = await supabase
      .from("metrics")
      .select("id")
      .eq("project_id", v.projectId)
      .ilike("name", name)
      .ilike("unit", unit)
      .limit(1)
      .maybeSingle();
    if (existing) metricId = existing.id as string;
    else {
      const { data: created, error } = await supabase
        .from("metrics")
        .insert({ project_id: v.projectId, name, unit })
        .select("id")
        .single();
      if (error) return { ok: false, message: lineItemError(error) };
      metricId = created.id as string;
    }
  } else {
    const { data: m } = await supabase.from("metrics").select("project_id").eq("id", metricId).maybeSingle();
    if (m?.project_id !== v.projectId) return { ok: false, message: "Pick a measure from this project.", fieldErrors: { metricId: "Pick a measure from this project" } };
  }

  const row = {
    title: v.title,
    kind: v.kind,
    metric_id: metricId,
    start_date: v.startDate || null,
    due_date: v.dueDate,
    target_value: v.target,
    target_text: null,
    scope_label: v.scopeLabel || null,
    period_label: v.periodLabel || null,
  };

  if (v.milestoneId) {
    // Belt and braces (the database guard from migration 006 also enforces this)
    const [{ data: current }, { count: reported }] = await Promise.all([
      supabase.from("milestones").select("metric_id").eq("id", v.milestoneId).eq("project_id", v.projectId).maybeSingle(),
      supabase.from("progress_updates").select("id", { count: "exact", head: true }).eq("milestone_id", v.milestoneId),
    ]);
    if (!current) return { ok: false, message: "That line item no longer exists, or you can't edit it." };
    if ((reported ?? 0) > 0 && current.metric_id !== metricId) {
      return {
        ok: false,
        message: "This line item already has reported figures, so what it measures can't change. Add a new line item instead.",
      };
    }
    const { data, error } = await supabase
      .from("milestones")
      .update(row)
      .eq("id", v.milestoneId)
      .eq("project_id", v.projectId)
      .select("id");
    if (error) return { ok: false, message: lineItemError(error) };
    if (!data?.length) return { ok: false, message: "That line item no longer exists, or you can't edit it." };
  } else {
    const { error } = await supabase.from("milestones").insert({ ...row, project_id: v.projectId });
    if (error) return { ok: false, message: lineItemError(error) };
  }

  revalidatePath(`/projects/${v.projectId}`);
  revalidatePath("/dashboard");
  return {
    ok: true,
    message: v.milestoneId
      ? "Line item updated."
      : "Line item added. The Ops team can now log progress against it.",
  };
}

/** Removes a line item that has no updates yet (the database refuses otherwise). */
export async function deleteLineItem(projectId: string, milestoneId: string): Promise<ActionResult> {
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && ctx.roles[projectId] !== "partnerships") {
    return { ok: false, message: "Only the Partnerships team on this project can change its line items." };
  }
  const { count: reported } = await supabase
    .from("progress_updates")
    .select("id", { count: "exact", head: true })
    .eq("milestone_id", milestoneId);
  if ((reported ?? 0) > 0) {
    return { ok: false, message: `This line item already has ${reported} update(s), so it can't be deleted. Change its dates or target instead.` };
  }
  const { data, error } = await supabase
    .from("milestones")
    .delete()
    .eq("id", milestoneId)
    .eq("project_id", projectId)
    .select("id");
  if (error) return { ok: false, message: lineItemError(error) };
  if (!data?.length) return { ok: false, message: "That line item no longer exists, or you can't delete it." };
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/dashboard");
  return { ok: true, message: "Line item deleted." };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { fieldErrors, friendlyDbError, type ActionResult } from "@/lib/validation";
import { LOG_ENTRY_KINDS } from "@/lib/workflow";

// The workflow functions in the database check who may do what and explain refusals in
// plain words; show those messages as they are, and translate only generic database errors.
function dbMessage(error: { code?: string; message: string }) {
  const plain = ["42501", "22023", "22001", "P0002", "23505"].includes(error.code ?? "") && !/violates|duplicate key/i.test(error.message);
  return plain ? error.message : friendlyDbError(error);
}

const uuid = z.string().uuid();
const optionalDate = z
  .string()
  .trim()
  .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}$/.test(v), "Use a valid date")
  .transform((v) => v || null);
const reason = (what: string) => z.string().trim().min(5, `Say ${what} (at least 5 characters)`).max(1000, "Keep it under 1,000 characters");
const todayIST = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function done(projectId: string, message: string): ActionResult {
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/dashboard");
  return { ok: true, message };
}

/** Partnerships: send the draft line items to the project's Ops team for a feasibility check. */
export async function sendToOps(projectId: string): Promise<ActionResult> {
  if (!uuid.safeParse(projectId).success) return { ok: false, message: "Unknown project." };
  const { supabase } = await getSession();
  const { data, error } = await supabase.rpc("request_feasibility_review", { p_project: projectId });
  if (error) return { ok: false, message: dbMessage(error) };
  return done(projectId, `Sent ${data} line item${data === 1 ? "" : "s"} to Ops.`);
}

/** Ops: confirm draft line items are feasible. They become agreed, tracked and visible to the donor. */
export async function acceptItems(projectId: string, ids: string[]): Promise<ActionResult> {
  const parsed = z.array(uuid).min(1, "Pick at least one line item").max(200).safeParse(ids);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Pick line items" };
  const { supabase } = await getSession();
  const { data, error } = await supabase.rpc("accept_line_items", { p_ids: parsed.data });
  if (error) return { ok: false, message: dbMessage(error) };
  return done(projectId, data ? `Confirmed ${data} line item${data === 1 ? "" : "s"}.` : "Nothing to confirm: those were already agreed.");
}

const proposeSchema = z.object({
  projectId: uuid,
  milestoneId: uuid,
  start_date: optionalDate,
  due_date: optionalDate,
  target_value: z
    .string()
    .trim()
    .refine((v) => v === "" || (Number(v) > 0 && Number(v) <= 1e9), "The target must be a number above 0")
    .transform((v) => (v ? Number(v) : null)),
  reason: reason("why the change is needed"),
});

/** Ops: suggest new dates or a new target for a line item. Partnerships decide. */
export async function proposeChange(formData: FormData): Promise<ActionResult> {
  const parsed = proposeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const { supabase } = await getSession();
  const { error } = await supabase.rpc("propose_line_item_change", {
    p_milestone: d.milestoneId,
    p_start: d.start_date,
    p_due: d.due_date,
    p_target: d.target_value,
    p_reason: d.reason,
  });
  if (error) return { ok: false, message: dbMessage(error) };
  return done(d.projectId, "Change sent to Partnerships.");
}

const decideSchema = z
  .object({
    projectId: uuid,
    id: uuid,
    kind: z.enum(["line_item", "budget"]),
    decision: z.enum(["approved", "declined"], { message: "Choose approve or decline" }),
    note: z.string().trim().max(1000, "Keep the note under 1,000 characters"),
    donor_date: optionalDate,
    donor_ref: z.string().trim().max(200, "Keep the email reference under 200 characters"),
  })
  .superRefine((d, ctx) => {
    if (d.kind === "budget") {
      if (!d.donor_date) ctx.addIssue({ code: "custom", path: ["donor_date"], message: "When did the donor reply?" });
      else if (d.donor_date > todayIST()) ctx.addIssue({ code: "custom", path: ["donor_date"], message: "The reply date can't be in the future" });
      if (d.donor_ref.length < 3) ctx.addIssue({ code: "custom", path: ["donor_ref"], message: "Add the email subject or reference" });
    }
    if (d.kind === "line_item" && d.decision === "declined" && d.note.length < 5) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Tell Ops why (at least 5 characters)" });
    }
  });

/** Partnerships: record a decision. Budget changes need the donor's email (date and reference). */
export async function decideChange(formData: FormData): Promise<ActionResult> {
  const parsed = decideSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const { supabase } = await getSession();
  const { error } = await supabase.rpc("decide_change_request", {
    p_id: d.id,
    p_decision: d.decision,
    p_note: d.note || null,
    p_donor_date: d.donor_date,
    p_donor_ref: d.donor_ref || null,
  });
  if (error) return { ok: false, message: dbMessage(error) };
  return done(
    d.projectId,
    d.kind === "budget"
      ? d.decision === "approved"
        ? "Budget updated with the donor's approval."
        : "Recorded: the donor declined the change."
      : d.decision === "approved"
        ? "Change accepted. The line item is updated."
        : "Change declined. Ops have been told why.",
  );
}

export async function withdrawChange(projectId: string, id: string): Promise<ActionResult> {
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(id).success) return { ok: false, message: "Unknown request." };
  const { supabase } = await getSession();
  const { error } = await supabase.rpc("withdraw_change_request", { p_id: id });
  if (error) return { ok: false, message: dbMessage(error) };
  return done(projectId, "Request withdrawn.");
}

const budgetSchema = z.object({
  projectId: uuid,
  new_budget: z
    .string()
    .trim()
    .transform((v) => Number(v.replace(/[₹,\s]/g, "")))
    .refine((v) => Number.isFinite(v) && v > 0 && v <= 1e12, "Enter the new budget in rupees"),
  reason: reason("why the budget needs to change"),
});

/** Partnerships: ask the donor for a budget change. The budget changes only once the donor's decision is recorded. */
export async function requestBudgetChange(formData: FormData): Promise<ActionResult> {
  const parsed = budgetSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const { supabase } = await getSession();
  const { error } = await supabase.rpc("request_budget_revision", { p_project: d.projectId, p_new: d.new_budget, p_reason: d.reason });
  if (error) return { ok: false, message: dbMessage(error), fieldErrors: { new_budget: dbMessage(error) } };
  return done(d.projectId, "Budget change recorded. Use Email donor to ask for their decision.");
}

const statusSchema = z
  .object({
    projectId: uuid,
    rag: z.enum(["", "green", "amber", "red"]),
    rag_reason: z.string().trim().max(500, "Keep the reason under 500 characters"),
  })
  .refine((d) => !d.rag || d.rag === "green" || d.rag_reason.length >= 5, {
    message: "Say why (at least 5 characters)",
    path: ["rag_reason"],
  });

/** Partnerships: set the project's status (Red / Amber / Green in the Ops tracker) and why. */
export async function setProjectStatus(formData: FormData): Promise<ActionResult> {
  const parsed = statusSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && ctx.roles[d.projectId] !== "partnerships") {
    return { ok: false, message: "Only the Partnerships team on this project can set its status." };
  }
  const { data, error } = await supabase
    .from("projects")
    .update({ rag: d.rag || null, rag_reason: d.rag_reason || null })
    .eq("id", d.projectId)
    .select("id");
  if (error) return { ok: false, message: dbMessage(error) };
  if (!data?.length) return { ok: false, message: "You don't have permission to change this project." };
  return done(d.projectId, "Status saved.");
}

const logSchema = z.object({
  projectId: uuid,
  kind: z.enum(LOG_ENTRY_KINDS, { message: "Pick what this was" }),
  occurred_on: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date")
    .refine((v) => v <= todayIST(), "The date can't be in the future"),
  summary: z.string().trim().min(3, "Add a one-line summary").max(300, "Keep the summary under 300 characters"),
  body: z.string().trim().max(2000, "Keep the details under 2,000 characters"),
  report_id: z
    .string()
    .trim()
    .refine((v) => v === "" || uuid.safeParse(v).success)
    .transform((v) => v || null),
  attachment_path: z.string().trim().max(300),
  attachment_mime: z.enum(["", "application/pdf", "image/jpeg", "image/png", "image/webp"]),
});

/**
 * Internal team: add an email, call, meeting or note to the project's log (append-only).
 * An attachment, if any, was uploaded by the browser to the project's private log folder.
 */
export async function addLogEntry(formData: FormData): Promise<ActionResult> {
  const parsed = logSchema.safeParse({
    attachment_path: "",
    attachment_mime: "",
    report_id: "",
    body: "",
    ...Object.fromEntries(formData),
  });
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const d = parsed.data;
  if (d.attachment_path && !d.attachment_path.startsWith(`${d.projectId}/log/`)) return { ok: false, message: "That attachment doesn't belong to this project." };
  const { supabase, ctx } = await getSession();
  const { error } = await supabase.from("project_log").insert({
    project_id: d.projectId,
    source: "manual",
    kind: d.kind,
    occurred_on: d.occurred_on,
    summary: d.summary,
    body: d.body || null,
    report_id: d.report_id,
    attachment_path: d.attachment_path || null,
    attachment_mime: d.attachment_path ? d.attachment_mime || null : null,
    created_by: ctx.userId,
  });
  if (error) return { ok: false, message: dbMessage(error) };
  return done(d.projectId, "Added to the log.");
}

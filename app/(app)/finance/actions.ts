"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import {
  donationSchema,
  expenseSchema,
  fieldErrors,
  formValues,
  friendlyDbError,
  type ActionResult,
} from "@/lib/validation";
import { formatINR } from "@/lib/format";

const invalid = (error: z.ZodError): ActionResult => ({
  ok: false,
  message: "Check the highlighted fields.",
  fieldErrors: fieldErrors(error),
});

/** Record money received from a donor. The database thanks the donor and alerts the project team. */
export async function recordDonation(formData: FormData): Promise<ActionResult> {
  const parsed = donationSchema.safeParse(formValues(formData, ["projectId", "donorId", "amount_inr", "received_on", "reference", "note"]));
  if (!parsed.success) return invalid(parsed.error);
  const d = parsed.data;

  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && ctx.roles[d.projectId] !== "partnerships") {
    return { ok: false, message: "Only the Partnerships team on this project (or an admin) can record donations." };
  }
  const { error } = await supabase.from("donations").insert({
    project_id: d.projectId,
    donor_id: d.donorId,
    amount_inr: d.amount_inr,
    received_on: d.received_on,
    reference: d.reference,
    note: d.note,
    recorded_by: ctx.userId,
  });
  if (error) {
    if (error.code === "23503") return { ok: false, message: "That donor isn't linked to this project. Add them on the project's edit page first." };
    return { ok: false, message: friendlyDbError(error) };
  }
  revalidatePath("/", "layout");
  return { ok: true, message: `${formatINR(d.amount_inr)} recorded. The donor has been sent a thank-you and the team alerted.` };
}

/** Record spending on a project (budget utilisation and spending split). */
export async function recordExpense(formData: FormData): Promise<ActionResult> {
  const parsed = expenseSchema.safeParse(formValues(formData, ["projectId", "category", "amount_inr", "spent_on", "description", "donorId"]));
  if (!parsed.success) return invalid(parsed.error);
  const e = parsed.data;

  const { supabase, ctx } = await getSession();
  const role = ctx.roles[e.projectId];
  if (!ctx.isAdmin && role !== "partnerships" && role !== "operations") {
    return { ok: false, message: "Only the project team can record spending." };
  }
  const { error } = await supabase.from("expenses").insert({
    project_id: e.projectId,
    category: e.category,
    amount_inr: e.amount_inr,
    spent_on: e.spent_on,
    description: e.description,
    donor_id: e.donorId,
    recorded_by: ctx.userId,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  revalidatePath("/", "layout");
  return { ok: true, message: `${formatINR(e.amount_inr)} of spending recorded.` };
}

const requestSchema = z.object({
  projectId: z.string().uuid(),
  donorId: z.string().uuid("Pick a donor"),
  amount: z
    .string()
    .trim()
    .transform((v, ctx) => {
      const n = v.replace(/[₹,\s]/g, "");
      if (!n) return null;
      const num = Number(n);
      if (!Number.isFinite(num) || num <= 0) {
        ctx.addIssue({ code: "custom", message: "Enter a positive amount, or leave it blank" });
        return z.NEVER;
      }
      return num;
    }),
  message: z.string().trim().max(800, "Keep the message under 800 characters"),
});

/** "Alert to donate": ask one of the project's donors for a contribution (in-app notification). */
export async function requestDonation(formData: FormData): Promise<ActionResult> {
  const parsed = requestSchema.safeParse(formValues(formData, ["projectId", "donorId", "amount", "message"]));
  if (!parsed.success) return invalid(parsed.error);
  const r = parsed.data;
  const { supabase } = await getSession();
  const { data, error } = await supabase.rpc("request_donation", {
    p_project: r.projectId,
    p_donor: r.donorId,
    p_amount: r.amount,
    p_message: r.message || null,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  const n = Number(data ?? 0);
  return n
    ? { ok: true, message: `Request sent to ${n} donor account${n === 1 ? "" : "s"}.` }
    : { ok: false, message: "This donor has no account in the app yet, so nobody received it. Contact them by email or phone." };
}

const alertSchema = z.object({
  projectId: z.string().uuid(),
  audience: z.enum(["everyone", "team", "donors"], { message: "Pick who to alert" }),
  title: z.string().trim().min(3, "Add a short subject").max(120, "Keep the subject under 120 characters"),
  body: z.string().trim().max(1000, "Keep the message under 1,000 characters"),
});

/** "Alert all stakeholders" of a project. */
export async function sendStakeholderAlert(formData: FormData): Promise<ActionResult> {
  const parsed = alertSchema.safeParse(formValues(formData, ["projectId", "audience", "title", "body"]));
  if (!parsed.success) return invalid(parsed.error);
  const a = parsed.data;
  const { supabase } = await getSession();
  const { data, error } = await supabase.rpc("send_stakeholder_alert", {
    p_project: a.projectId,
    p_audience: a.audience,
    p_title: a.title,
    p_body: a.body,
  });
  if (error) return { ok: false, message: friendlyDbError(error) };
  const n = Number(data ?? 0);
  revalidatePath("/", "layout");
  return n ? { ok: true, message: `Alert sent to ${n} ${n === 1 ? "person" : "people"}.` } : { ok: false, message: "Nobody else is in that group yet." };
}

/** Remind donors whose commitments end within 30 days (or have expired) with money still to come. */
export async function sendCommitmentReminders(): Promise<ActionResult> {
  const { supabase, ctx } = await getSession();
  if (!ctx.isPartnerships) return { ok: false, message: "Only Partnerships staff or an admin can send reminders." };
  const { data, error } = await supabase.rpc("run_commitment_reminders", { p_days: 30 });
  if (error) return { ok: false, message: friendlyDbError(error) };
  const n = Number(data ?? 0);
  revalidatePath("/", "layout");
  return n
    ? { ok: true, message: `${n} reminder${n === 1 ? "" : "s"} sent to donors and collection alerts to the team.` }
    : { ok: true, message: "Nothing to send: no open commitments end in the next 30 days (or today's reminders already went out)." };
}

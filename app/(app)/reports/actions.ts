"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { buildEditionPayload } from "@/lib/edition";
import { periodFromLabel } from "@/lib/workflow";

export interface IssueState {
  ok: boolean;
  message: string;
}

const schema = z.object({
  projectId: z.string().uuid(),
  donorId: z.string().uuid("Pick which donor this edition is for"),
  period: z.string().trim().min(3, "Add a period, e.g. December 2026").max(60),
  intro: z.string().trim().max(1500),
});

/**
 * Freezes today's APPROVED data into a new, numbered edition for ONE donor. Editions are never
 * edited: issuing again for the same donor and period makes the next number, which records the
 * one it replaces.
 */
export async function issueEdition(_prev: IssueState | null, formData: FormData): Promise<IssueState> {
  const parsed = schema.safeParse({
    projectId: formData.get("projectId"),
    donorId: formData.get("donorId"),
    period: formData.get("period"),
    intro: formData.get("intro") ?? "",
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the form." };
  const { projectId, donorId, period, intro } = parsed.data;

  const { supabase, ctx } = await getSession();
  if (ctx.roles[projectId] !== "partnerships" && !ctx.isAdmin) {
    return { ok: false, message: "Only the Partnerships team on this project can issue editions." };
  }

  // Rebuild on the server at issue time: never trust a client-side preview.
  const payload = await buildEditionPayload(supabase, projectId, donorId, period, intro || null, ctx.fullName);
  if (!payload) return { ok: false, message: "That donor doesn't fund this project." };

  const { data: last } = await supabase
    .from("donor_reports")
    .select("revision, issued_at")
    .eq("project_id", projectId)
    .eq("donor_id", donorId)
    .eq("period_label", period)
    .order("revision", { ascending: false })
    .limit(1)
    .maybeSingle();
  payload.supersedes = last ? { revision: last.revision, issued_at: last.issued_at } : null;

  const covers = periodFromLabel(period);
  const { data, error } = await supabase
    .from("donor_reports")
    .insert({
      project_id: projectId,
      donor_id: donorId,
      period_label: period,
      period_kind: covers.kind,
      period_start: covers.start,
      revision: (last?.revision ?? 0) + 1,
      issued_by: ctx.userId,
      frozen_payload: payload,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") {
      return { ok: false, message: "Someone issued an edition for this donor and period a moment ago. Refresh the page and issue again." };
    }
    return { ok: false, message: "Couldn't issue the edition. Try again." };
  }

  revalidatePath("/reports");
  redirect(`/reports/${data.id}`);
}

const sendSchema = z.object({
  reportId: z.string().uuid(),
  message: z.string().trim().max(1000, "Keep the message under 1,000 characters"),
});

/** Tells the donor's accounts a new edition is ready (in-app) and logs the send. */
export async function sendEdition(formData: FormData): Promise<{ ok: boolean; message: string; fieldErrors?: Record<string, string> }> {
  const parsed = sendSchema.safeParse({ reportId: formData.get("reportId"), message: formData.get("message") ?? "" });
  if (!parsed.success) {
    return { ok: false, message: "Check the message.", fieldErrors: { message: parsed.error.issues[0]?.message ?? "Check the message" } };
  }
  const { supabase } = await getSession();
  const { data, error } = await supabase.rpc("send_edition", { p_report: parsed.data.reportId, p_message: parsed.data.message || null });
  if (error) {
    if (/function .*send_edition|schema cache/i.test(error.message)) {
      return { ok: false, message: "Sending needs database update 006. Run supabase/migrations/006 in the SQL Editor first." };
    }
    if (error.code === "42501") return { ok: false, message: "Only the Partnerships team on this project can send editions." };
    return { ok: false, message: "Couldn't send the edition. Try again." };
  }
  revalidatePath(`/reports/${parsed.data.reportId}`);
  const n = Number(data ?? 0);
  return {
    ok: true,
    message: n
      ? `Sent: ${n} donor account${n === 1 ? "" : "s"} notified in the app.`
      : "Logged as sent. This donor has no account yet, so use the email draft or print it to PDF.",
  };
}

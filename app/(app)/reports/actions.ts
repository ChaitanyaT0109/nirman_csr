"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { buildEditionPayload } from "@/lib/edition";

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

  const { data, error } = await supabase
    .from("donor_reports")
    .insert({
      project_id: projectId,
      donor_id: donorId,
      period_label: period,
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

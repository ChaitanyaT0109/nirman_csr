"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

export interface ReviewState {
  ok: boolean;
  message: string;
}

const schema = z.object({
  updateId: z.string().uuid(),
  decision: z.enum(["approve", "reject"]),
  note: z.string().trim().max(1000),
});

/**
 * Approve or return a pending update. The database decides who may do this
 * (RLS: Partnerships on that project, or admin) and the stamp_review trigger
 * records the reviewer and freezes the submitted figures.
 */
export async function reviewUpdate(_prev: ReviewState | null, formData: FormData): Promise<ReviewState> {
  const parsed = schema.safeParse({
    updateId: formData.get("updateId"),
    decision: formData.get("decision"),
    note: formData.get("note") ?? "",
  });
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const { updateId, decision, note } = parsed.data;
  if (decision === "reject" && note.length < 5) {
    return { ok: false, message: "Tell the Ops Manager what to fix (at least a few words)." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("progress_updates")
    .update({ status: decision === "approve" ? "approved" : "rejected", review_note: note || null })
    .eq("id", updateId)
    .eq("status", "pending")
    .select("id");

  if (error) return { ok: false, message: error.message };
  if (!data?.length) return { ok: false, message: "Already reviewed, or you don't have permission on this project." };

  revalidatePath("/", "layout");
  return { ok: true, message: decision === "approve" ? "Approved. Dashboard updated." : "Returned to the Ops Manager." };
}

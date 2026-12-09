"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import type { ActionResult } from "@/lib/validation";

/** Mark some (or, with no ids, all) of my notifications as read. Only ever touches my own rows. */
export async function markNotificationsRead(ids: string[] | null): Promise<ActionResult> {
  const parsed = z.array(z.string().uuid()).max(500).nullable().safeParse(ids);
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const { supabase } = await getSession();
  const { data, error } = await supabase.rpc("mark_notifications_read", { p_ids: parsed.data });
  if (error) return { ok: false, message: error.message };
  revalidatePath("/", "layout");
  const n = Number(data ?? 0);
  return { ok: true, message: n ? `Marked ${n} as read.` : "Nothing new to mark." };
}

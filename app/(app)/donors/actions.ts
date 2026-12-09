"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { donorSchema, fieldErrors, formValues, friendlyDbError, type ActionResult } from "@/lib/validation";

const KEYS = ["name", "funding_type", "contact_person", "contact_email", "phone", "address"] as const;

/** Register a new donor organisation, or save changes to one. RLS decides who may write. */
export async function saveDonor(formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("id") ?? "").trim() || null;
  const parsed = donorSchema.safeParse(formValues(formData, KEYS));
  if (!parsed.success) {
    return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  }
  const donor = parsed.data;

  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && !ctx.isPartnerships) {
    return { ok: false, message: "Only admins and the Partnerships team can register or edit donors." };
  }

  if (id) {
    const { data, error } = await supabase.from("donors").update(donor).eq("id", id).select("id");
    if (error) return dbFailure(error, donor.name);
    if (!data?.length) return { ok: false, message: "You can only edit donors linked to your projects." };
    revalidatePath("/donors");
    revalidatePath(`/donors/${id}`);
    return { ok: true, message: "Donor details saved." };
  }

  const { data, error } = await supabase.from("donors").insert(donor).select("id").single();
  if (error) return dbFailure(error, donor.name);
  revalidatePath("/donors");
  return { ok: true, message: `${donor.name} is registered.`, redirectTo: `/donors/${data.id}` };
}

function dbFailure(error: { code?: string; message: string }, name: string): ActionResult {
  if (error.code === "23505") {
    return { ok: false, message: "That name is taken.", fieldErrors: { name: `A donor called “${name}” is already registered.` } };
  }
  return { ok: false, message: friendlyDbError(error) };
}

const reviewSchema = z.object({
  signupId: z.string().uuid(),
  decision: z.enum(["approve", "reject"]),
  existingDonorId: z
    .string()
    .trim()
    .refine((v) => !v || z.string().uuid().safeParse(v).success, "Pick a donor")
    .transform((v) => v || null),
  note: z.string().trim().max(500, "Keep the note under 500 characters"),
});

/** Approve a donor's self sign-up (as a new donor or linked to an existing one) or decline it. */
export async function reviewSignup(formData: FormData): Promise<ActionResult> {
  const parsed = reviewSchema.safeParse(formValues(formData, ["signupId", "decision", "existingDonorId", "note"]));
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const r = parsed.data;
  if (r.decision === "reject" && r.note.length < 5) {
    return { ok: false, message: "Say why you're declining.", fieldErrors: { note: "Tell the donor why (at least a few words). They will see this." } };
  }

  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && !ctx.isPartnerships) return { ok: false, message: "Only admins and the Partnerships team can review sign-ups." };

  const { data, error } = await supabase.rpc("review_donor_signup", {
    p_signup: r.signupId,
    p_decision: r.decision,
    p_existing_donor: r.decision === "approve" ? r.existingDonorId : null,
    p_note: r.note || null,
  });
  if (error) {
    if (error.code === "23505") return { ok: false, message: error.message, fieldErrors: { existingDonorId: "Link to the existing donor, or ask the donor to correct their organisation name." } };
    return { ok: false, message: friendlyDbError(error) };
  }
  revalidatePath("/", "layout");
  if (r.decision === "reject") return { ok: true, message: "Sign-up declined. The donor has been told why." };
  return { ok: true, message: "Approved. The donor can now see their contributions; add them to a project to share its progress.", redirectTo: data ? `/donors/${data}` : undefined };
}

/** Saves (or clears) a donor's logo after the browser uploaded it to the donor-logos bucket. */
export async function setDonorLogo(donorId: string, path: string | null): Promise<ActionResult> {
  if (!z.string().uuid().safeParse(donorId).success) return { ok: false, message: "Unknown donor." };
  const pattern = new RegExp(`^${donorId}/[0-9a-f-]{36}\.(png|jpg|webp)$`);
  if (path !== null && !pattern.test(path)) return { ok: false, message: "That upload doesn't belong to this donor." };

  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && !ctx.isPartnerships) return { ok: false, message: "Only admins and the Partnerships team can change logos." };

  const { data: before, error: readErr } = await supabase.from("donors").select("logo_path").eq("id", donorId).maybeSingle();
  if (readErr) {
    return /logo_path/.test(readErr.message)
      ? { ok: false, message: "Logos need database update 006. Run supabase/migrations/006 in the SQL Editor first." }
      : { ok: false, message: friendlyDbError(readErr) };
  }
  const { data, error } = await supabase.from("donors").update({ logo_path: path }).eq("id", donorId).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!data?.length) return { ok: false, message: "You can't edit this donor." };

  const old = (before as { logo_path: string | null } | null)?.logo_path;
  if (old && old !== path) await supabase.storage.from("donor-logos").remove([old]);
  revalidatePath(`/donors/${donorId}`);
  return { ok: true, message: path ? "Logo saved. New editions will show it." : "Logo removed." };
}

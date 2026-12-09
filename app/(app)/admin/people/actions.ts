"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { emailField, fieldErrors, formValues, type ActionResult } from "@/lib/validation";

export interface PeopleResult extends ActionResult {
  /** One-time sign-in link for the admin to send to the person. */
  link?: string;
}

const FOREVER = "876000h"; // ~100 years: Supabase's way to switch an account off

const addSchema = z
  .object({
    full_name: z.string().trim().min(2, "Enter the person's full name").max(120, "Name is too long"),
    email: emailField.refine((v) => v !== null, "Enter their email").transform((v) => v as string),
    kind: z.enum(["staff", "donor"], { message: "Pick staff or donor" }),
    donorId: z.string().trim(),
    isAdmin: z.string().trim(),
  })
  .refine((p) => p.kind !== "donor" || z.string().uuid().safeParse(p.donorId).success, {
    message: "Pick which donor organisation they belong to",
    path: ["donorId"],
  });

/** Where links should point. SITE_URL wins (set it on Vercel); otherwise the current host. */
async function appOrigin() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.0\.0\.1)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

async function requireAdmin() {
  const session = await getSession();
  if (!session.ctx.isAdmin) return null;
  return session;
}

async function signInLink(admin: ReturnType<typeof createAdminClient>, email: string) {
  const { data, error } = await admin.auth.admin.generateLink({ type: "recovery", email });
  const token = data?.properties?.hashed_token;
  if (error || !token) return null;
  return `${await appOrigin()}/auth/confirm?token_hash=${encodeURIComponent(token)}&type=recovery&next=/auth/update-password`;
}

/** Create an account for a staff member or a donor contact, and return a one-time link to set a password. */
export async function addPerson(formData: FormData): Promise<PeopleResult> {
  const parsed = addSchema.safeParse(formValues(formData, ["full_name", "email", "kind", "donorId", "isAdmin"]));
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const p = parsed.data;

  const session = await requireAdmin();
  if (!session) return { ok: false, message: "Only an admin can add people." };
  const { supabase } = session;
  const admin = createAdminClient();

  if (p.kind === "donor") {
    const { data: donor } = await supabase.from("donors").select("id").eq("id", p.donorId).maybeSingle();
    if (!donor) return { ok: false, message: "That donor organisation no longer exists.", fieldErrors: { donorId: "Pick a donor organisation" } };
  }

  const { data: created, error } = await admin.auth.admin.createUser({
    email: p.email,
    email_confirm: true,
    user_metadata: { full_name: p.full_name },
    app_metadata: { is_admin: p.kind === "staff" && p.isAdmin === "on" },
  });
  if (error || !created.user) {
    if (error && /already|registered|exists/i.test(error.message)) {
      return { ok: false, message: "That email already has an account.", fieldErrors: { email: "Someone already uses this email. Find them in the list below." } };
    }
    return { ok: false, message: error?.message ?? "Couldn't create the account." };
  }

  if (p.kind === "donor") {
    // Linking to the donor gives read-only access to every project that donor funds (database trigger)
    const { error: linkError } = await supabase.from("profiles").update({ donor_id: p.donorId }).eq("id", created.user.id);
    if (linkError) {
      await admin.auth.admin.deleteUser(created.user.id);
      return { ok: false, message: `Couldn't link the account to the donor: ${linkError.message}` };
    }
  }

  const link = await signInLink(admin, p.email);
  revalidatePath("/admin/people");
  revalidatePath("/admin/access");
  return {
    ok: true,
    message:
      p.kind === "donor"
        ? `${p.full_name} added. They can see every project their organisation funds.`
        : `${p.full_name} added. Give them project roles on Project access.`,
    link: link ?? undefined,
  };
}

const idSchema = z.string().uuid();

/** A fresh one-time sign-in link (for a lost link, or a forgotten password). */
export async function newSignInLink(userId: string): Promise<PeopleResult> {
  if (!idSchema.safeParse(userId).success) return { ok: false, message: "Invalid request." };
  const session = await requireAdmin();
  if (!session) return { ok: false, message: "Only an admin can do that." };
  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user?.email) return { ok: false, message: "That account no longer exists." };
  if (data.user.banned_until && new Date(data.user.banned_until) > new Date()) {
    return { ok: false, message: "This account is deactivated. Reactivate it first." };
  }
  const link = await signInLink(admin, data.user.email);
  if (!link) return { ok: false, message: "Couldn't create a link. Try again." };
  return { ok: true, message: "New sign-in link ready.", link };
}

/** Switch an account off: blocks sign-in and removes every project role. History stays. */
export async function deactivatePerson(userId: string): Promise<PeopleResult> {
  if (!idSchema.safeParse(userId).success) return { ok: false, message: "Invalid request." };
  const session = await requireAdmin();
  if (!session) return { ok: false, message: "Only an admin can deactivate people." };
  const { supabase, ctx } = session;
  if (userId === ctx.userId) return { ok: false, message: "You can't deactivate your own account." };

  const { data: target } = await supabase.from("profiles").select("full_name, is_admin").eq("id", userId).maybeSingle();
  if (!target) return { ok: false, message: "That account no longer exists." };
  if (target.is_admin) {
    const { count } = await supabase.from("profiles").select("id", { count: "exact", head: true }).eq("is_admin", true);
    if ((count ?? 0) <= 1) return { ok: false, message: "This is the last admin. Make someone else an admin first." };
  }

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: FOREVER, app_metadata: { is_admin: false } });
  if (error) return { ok: false, message: error.message };
  const { error: memberError } = await supabase.from("project_members").delete().eq("user_id", userId);
  if (memberError) return { ok: false, message: `Signed out of the app, but project roles weren't removed: ${memberError.message}` };

  revalidatePath("/", "layout");
  return { ok: true, message: `${target.full_name ?? "The account"} is deactivated. Their past updates and records stay in the history.` };
}

/** Switch an account back on. Donor contacts get their donor's projects back automatically; staff need roles re-granted. */
export async function reactivatePerson(userId: string): Promise<PeopleResult> {
  if (!idSchema.safeParse(userId).success) return { ok: false, message: "Invalid request." };
  const session = await requireAdmin();
  if (!session) return { ok: false, message: "Only an admin can reactivate people." };
  const { supabase } = session;

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: "none" });
  if (error) return { ok: false, message: error.message };

  const { data: profile } = await supabase.from("profiles").select("full_name, donor_id").eq("id", userId).maybeSingle();
  if (profile?.donor_id) {
    const { data: funded } = await supabase.from("project_donors").select("project_id").eq("donor_id", profile.donor_id);
    if (funded?.length) {
      await supabase
        .from("project_members")
        .upsert(funded.map((f) => ({ project_id: f.project_id, user_id: userId, role: "donor_reader" })), { onConflict: "project_id,user_id" });
    }
  }
  revalidatePath("/", "layout");
  return {
    ok: true,
    message: profile?.donor_id
      ? `${profile.full_name ?? "The account"} is active again, with access to their donor's projects.`
      : `${profile?.full_name ?? "The account"} is active again. Grant their project roles on Project access.`,
  };
}

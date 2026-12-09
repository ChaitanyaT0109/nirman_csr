"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fieldErrors, formValues, type ActionResult } from "@/lib/validation";
import { signUpSchema, SIGNUP_KEYS } from "@/lib/signup";

/**
 * Donor self sign-up. Creates the account (no email round-trip needed) and a PENDING sign-up
 * request. The account sees no donor data until staff approve it and link it to a donor
 * organisation (review_donor_signup in migration 004).
 */
export async function signUpDonor(formData: FormData): Promise<ActionResult> {
  // Bots fill every field; people never see this one.
  if (String(formData.get("website") ?? "").trim()) {
    return { ok: true, message: "Thanks! We'll be in touch.", redirectTo: "/auth/login" };
  }

  const parsed = signUpSchema.safeParse(formValues(formData, SIGNUP_KEYS));
  if (!parsed.success) return { ok: false, message: "Check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  const f = parsed.data;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { ok: false, message: "Sign-up isn't available right now. Please contact Nirmaan directly." };
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: f.email,
    password: f.password,
    email_confirm: true,
    user_metadata: { full_name: f.contact_person },
    app_metadata: { is_admin: false, signup: "donor" },
  });
  if (createError || !created.user) {
    if (createError && /already|registered|exists/i.test(createError.message)) {
      return { ok: false, message: "That email already has an account.", fieldErrors: { email: "An account with this email already exists. Sign in instead." } };
    }
    if (createError && /password/i.test(createError.message)) {
      return { ok: false, message: createError.message, fieldErrors: { password: createError.message } };
    }
    return { ok: false, message: "We couldn't create your account. Please try again." };
  }

  const { error: signupError } = await admin.from("donor_signups").insert({
    user_id: created.user.id,
    organisation_name: f.organisation_name,
    funding_type: f.funding_type,
    contact_person: f.contact_person,
    email: f.email,
    phone: f.phone,
    address: f.address,
    message: f.message,
  });
  if (signupError) {
    // Don't leave an account without its request behind
    await admin.auth.admin.deleteUser(created.user.id);
    return { ok: false, message: "We couldn't save your details. Please check them and try again." };
  }

  const supabase = await createClient();
  const { error: signInError } = await supabase.auth.signInWithPassword({ email: f.email, password: f.password });
  if (signInError) {
    return { ok: true, message: "Account created. Please sign in.", redirectTo: "/auth/login" };
  }
  return { ok: true, message: "Account created. We'll verify your organisation shortly.", redirectTo: "/welcome" };
}

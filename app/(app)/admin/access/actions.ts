"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession, roleLabel, type ProjectRole } from "@/lib/session";

export interface AccessState {
  ok: boolean;
  message: string;
}

const grantSchema = z.object({
  userId: z.string().uuid("Pick a person"),
  projectId: z.string().uuid("Pick a project"),
  role: z.enum(["operations", "partnerships", "donor_reader"], { message: "Pick a role" }),
});

const revokeSchema = z.object({
  userId: z.string().uuid(),
  projectId: z.string().uuid(),
});

/**
 * Grant (or change) one person's role on one project.
 * The database also enforces this: only admins can write project_members (RLS).
 */
export async function grantAccess(_prev: AccessState | null, formData: FormData): Promise<AccessState> {
  const parsed = grantSchema.safeParse({
    userId: formData.get("userId"),
    projectId: formData.get("projectId"),
    role: formData.get("role"),
  });
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the form." };
  const { userId, projectId, role } = parsed.data;

  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin) return { ok: false, message: "Only an admin can change project access." };

  const [{ data: person }, { data: project }, { data: existing }] = await Promise.all([
    supabase.from("profiles").select("full_name, donor_id").eq("id", userId).maybeSingle(),
    supabase.from("projects").select("title, donor_id, is_reference").eq("id", projectId).maybeSingle(),
    supabase.from("project_members").select("role").eq("project_id", projectId).eq("user_id", userId).maybeSingle(),
  ]);
  if (!person || !project) return { ok: false, message: "That person or project no longer exists." };

  // A donor account is bound to one donor organisation: read-only access to that donor's projects only.
  if (person.donor_id && role !== "donor_reader") {
    return { ok: false, message: `${person.full_name} is a donor account. Donor accounts can only get read-only donor access.` };
  }
  if (role === "donor_reader") {
    if (!person.donor_id) {
      return { ok: false, message: "Only donor accounts can be donor readers. Pick Operations or Partnerships for staff." };
    }
    const { data: funds } = await supabase
      .from("project_donors")
      .select("donor_id")
      .eq("project_id", projectId)
      .eq("donor_id", person.donor_id)
      .maybeSingle();
    if (!funds) {
      return { ok: false, message: `${person.full_name} belongs to a different donor, so they can't see “${project.title}”.` };
    }
  }
  if (role === "operations" && project.is_reference) {
    return { ok: false, message: "Published reference projects are read-only, so nobody logs progress on them." };
  }
  if (existing?.role === role) {
    return { ok: false, message: `${person.full_name} already has ${roleLabel(role, false)} access to “${project.title}”.` };
  }

  const { error } = await supabase
    .from("project_members")
    .upsert({ project_id: projectId, user_id: userId, role }, { onConflict: "project_id,user_id" });
  if (error) return { ok: false, message: error.message };

  revalidatePath("/", "layout");
  const verb = existing ? `changed from ${roleLabel(existing.role as ProjectRole, false)} to` : "now has";
  return { ok: true, message: `${person.full_name} ${verb} ${roleLabel(role, false)} access to “${project.title}”.` };
}

/** Remove one person's access to one project. Their past updates stay in the record. */
export async function revokeAccess(_prev: AccessState | null, formData: FormData): Promise<AccessState> {
  const parsed = revokeSchema.safeParse({ userId: formData.get("userId"), projectId: formData.get("projectId") });
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const { userId, projectId } = parsed.data;

  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin) return { ok: false, message: "Only an admin can change project access." };

  const { data, error } = await supabase
    .from("project_members")
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .select("role");
  if (error) return { ok: false, message: error.message };
  if (!data?.length) return { ok: false, message: "That access was already removed." };

  revalidatePath("/", "layout");
  return { ok: true, message: "Access removed." };
}

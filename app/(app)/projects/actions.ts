"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { friendlyDbError, parseProjectForm, type ActionResult } from "@/lib/validation";

const optionalUser = z
  .string()
  .trim()
  .refine((v) => !v || z.string().uuid().safeParse(v).success)
  .transform((v) => v || null);

/**
 * Register a project (admin) or save changes to one (admin, or Partnerships on that project).
 * Covers details, cost and time (budget, start and end), status, and the list of donors with
 * each one's commitment. The first donor is the lead donor.
 */
export async function saveProject(formData: FormData): Promise<ActionResult> {
  const id = String(formData.get("id") ?? "").trim() || null;
  const parsed = parseProjectForm(formData);
  if (!parsed.ok) return { ok: false, message: "Check the highlighted fields.", fieldErrors: parsed.errors };
  const { project, donors } = parsed;

  const { supabase, ctx } = await getSession();
  const commitments = (projectId: string) =>
    donors.map((d) => ({
      project_id: projectId,
      donor_id: d.donorId,
      committed_inr: d.committed,
      commitment_ends_on: d.endsOn,
    }));

  // ------------------------------------------------------------ register
  if (!id) {
    if (!ctx.isAdmin) return { ok: false, message: "Only an admin can register projects." };
    const opsUser = optionalUser.safeParse(String(formData.get("opsUserId") ?? ""));
    const partnerUser = optionalUser.safeParse(String(formData.get("partnershipsUserId") ?? ""));

    const { data: created, error } = await supabase
      .from("projects")
      .insert({ ...project, is_reference: false })
      .select("id")
      .single();
    if (error) return { ok: false, message: friendlyDbError(error) };

    const problems: string[] = [];
    const { error: donorError } = await supabase
      .from("project_donors")
      .upsert(commitments(created.id), { onConflict: "project_id,donor_id" });
    if (donorError) problems.push(`donor commitments (${friendlyDbError(donorError)})`);

    const members: { project_id: string; user_id: string; role: string }[] = [];
    if (opsUser.success && opsUser.data) members.push({ project_id: created.id, user_id: opsUser.data, role: "operations" });
    if (partnerUser.success && partnerUser.data && partnerUser.data !== (opsUser.success ? opsUser.data : null)) {
      members.push({ project_id: created.id, user_id: partnerUser.data, role: "partnerships" });
    }
    if (members.length) {
      const { error: memberError } = await supabase.from("project_members").upsert(members, { onConflict: "project_id,user_id" });
      if (memberError) problems.push(`team access (${friendlyDbError(memberError)})`);
    }

    revalidatePath("/", "layout");
    return {
      ok: true,
      message: problems.length
        ? `Project registered, but these weren't saved: ${problems.join("; ")}. Fix them from the project's edit page.`
        : `“${project.title}” is registered.`,
      redirectTo: `/projects/${created.id}`,
    };
  }

  // ------------------------------------------------------------ edit
  if (!ctx.isAdmin && ctx.roles[id] !== "partnerships") {
    return { ok: false, message: "Only the Partnerships team on this project (or an admin) can edit it." };
  }
  const [{ data: current }, { data: existing }] = await Promise.all([
    supabase.from("projects").select("is_reference").eq("id", id).maybeSingle(),
    supabase.from("project_donors").select("donor_id, donors(name)").eq("project_id", id),
  ]);
  if (!current) return { ok: false, message: "That project no longer exists." };
  if (current.is_reference) return { ok: false, message: "Published reference projects can't be edited." };

  // Donors being removed must not have money recorded against this project.
  const keep = new Set(donors.map((d) => d.donorId));
  const removed = (existing ?? []).filter((e) => !keep.has(e.donor_id));
  if (removed.length) {
    const ids = removed.map((r) => r.donor_id);
    const [{ data: paid }, { data: spent }] = await Promise.all([
      supabase.from("donations").select("donor_id").eq("project_id", id).in("donor_id", ids).limit(1),
      supabase.from("expenses").select("donor_id").eq("project_id", id).in("donor_id", ids).limit(1),
    ]);
    const blocked = paid?.[0]?.donor_id ?? spent?.[0]?.donor_id;
    if (blocked) {
      const name = (removed.find((r) => r.donor_id === blocked)?.donors as unknown as { name: string } | null)?.name ?? "That donor";
      return {
        ok: false,
        message: `${name} has money recorded on this project, so they can't be removed.`,
        fieldErrors: { donors: `${name} has donations or expenses recorded here. Keep them, or set their commitment to what was received.` },
      };
    }
  }

  const { data: updated, error } = await supabase.from("projects").update(project).eq("id", id).select("id");
  if (error) return { ok: false, message: friendlyDbError(error) };
  if (!updated?.length) return { ok: false, message: "You don't have permission to edit this project." };

  const { error: donorError } = await supabase
    .from("project_donors")
    .upsert(commitments(id), { onConflict: "project_id,donor_id" });
  if (donorError) return { ok: false, message: `Details saved, but donor commitments weren't: ${friendlyDbError(donorError)}` };

  if (removed.length) {
    const { error: removeError } = await supabase
      .from("project_donors")
      .delete()
      .eq("project_id", id)
      .in("donor_id", removed.map((r) => r.donor_id));
    if (removeError) return { ok: false, message: `Saved, but a donor couldn't be removed: ${friendlyDbError(removeError)}` };
  }

  revalidatePath("/", "layout");
  return { ok: true, message: "Project saved.", redirectTo: `/projects/${id}` };
}

import { AccessManager, type AccessGrant, type AccessPerson, type AccessProject } from "@/components/access-manager";
import { getSession, type ProjectRole } from "@/lib/session";

export default async function AccessPage() {
  const { supabase, ctx } = await getSession();

  if (!ctx.isAdmin) {
    return (
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Project access</h1>
        <p className="mt-2 text-sm text-muted-foreground">Only an admin can manage who has access to which project.</p>
      </div>
    );
  }

  const [{ data: profiles }, { data: projects }, { data: members }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, is_admin, donor_id, donors(name)").order("full_name"),
    supabase.from("projects").select("id, title, donor_id, is_reference, donors!projects_donor_id_fkey(name)").order("is_reference").order("title"),
    supabase.from("project_members").select("project_id, user_id, role"),
  ]);

  const people: AccessPerson[] = (profiles ?? []).map((p) => ({
    id: p.id as string,
    name: (p.full_name as string) ?? "Unnamed",
    isAdmin: Boolean(p.is_admin),
    donorId: (p.donor_id as string) ?? null,
    donorName: (p.donors as unknown as { name: string } | null)?.name ?? null,
  }));
  const projectList: AccessProject[] = (projects ?? []).map((p) => ({
    id: p.id as string,
    title: p.title as string,
    donorId: p.donor_id as string,
    donorName: (p.donors as unknown as { name: string } | null)?.name ?? "Donor",
    isReference: Boolean(p.is_reference),
  }));
  const grants: AccessGrant[] = (members ?? []).map((m) => ({
    userId: m.user_id as string,
    projectId: m.project_id as string,
    role: m.role as ProjectRole,
  }));

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Project access</h1>
        <p className="text-sm text-muted-foreground">
          Grant or remove per-project roles. The database enforces every role, so the change applies on the person&apos;s next page load.
        </p>
      </div>
      <AccessManager people={people} projects={projectList} grants={grants} />
    </>
  );
}

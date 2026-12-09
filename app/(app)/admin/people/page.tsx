import { PeopleManager, type PersonRow } from "@/components/people-manager";
import { getSession } from "@/lib/session";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function PeoplePage() {
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin) {
    return (
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <p className="mt-2 text-sm text-muted-foreground">Only an admin can add or deactivate people.</p>
      </div>
    );
  }

  let users: Awaited<ReturnType<ReturnType<typeof createAdminClient>["auth"]["admin"]["listUsers"]>>["data"]["users"] = [];
  let setupError: string | null = null;
  try {
    const { data, error } = await createAdminClient().auth.admin.listUsers({ perPage: 1000 });
    if (error) setupError = error.message;
    users = data?.users ?? [];
  } catch (e) {
    setupError = e instanceof Error ? e.message : "Account management isn't configured.";
  }

  const [{ data: profiles }, { data: members }, { data: donors }, { data: signups }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, is_admin, donor_id"),
    supabase.from("project_members").select("user_id, role"),
    supabase.from("donors").select("id, name").order("name"),
    supabase.from("donor_signups").select("user_id, status"),
  ]);
  const profileOf = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  const donorName = new Map((donors ?? []).map((d) => [d.id as string, d.name as string]));
  const signupOf = new Map((signups ?? []).map((s) => [s.user_id as string, s.status as string]));

  const people: PersonRow[] = users
    .map((u) => {
      const p = profileOf.get(u.id);
      const roles = (members ?? []).filter((m) => m.user_id === u.id);
      const signup = signupOf.get(u.id) ?? null;
      return {
        id: u.id,
        name: (p?.full_name as string) ?? u.email ?? "Unnamed",
        email: u.email ?? "",
        isAdmin: Boolean(p?.is_admin),
        donorName: p?.donor_id ? (donorName.get(p.donor_id as string) ?? "Donor") : null,
        signup: signup as PersonRow["signup"],
        partnerships: roles.filter((r) => r.role === "partnerships").length,
        operations: roles.filter((r) => r.role === "operations").length,
        donorProjects: roles.filter((r) => r.role === "donor_reader").length,
        deactivated: Boolean(u.banned_until && new Date(u.banned_until) > new Date()),
        lastSignIn: u.last_sign_in_at ?? null,
        isMe: u.id === ctx.userId,
      };
    })
    .sort((a, b) => Number(a.deactivated) - Number(b.deactivated) || a.name.localeCompare(b.name));

  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">People</h1>
        <p className="text-sm text-muted-foreground">
          Add staff and donor contacts, send them a one-time sign-in link, or deactivate accounts. Project roles are set on Project access.
        </p>
      </div>
      {setupError ? (
        <p role="alert" className="rounded-lg border border-status-at-risk/40 bg-status-at-risk/10 p-3 text-sm">
          {setupError}
        </p>
      ) : (
        <PeopleManager people={people} donors={(donors ?? []).map((d) => ({ id: d.id as string, name: d.name as string }))} />
      )}
    </>
  );
}

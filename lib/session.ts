import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { hasEnvVars } from "@/lib/utils";

export type ProjectRole = "operations" | "partnerships" | "donor_reader";

export interface SessionContext {
  userId: string;
  email: string;
  fullName: string;
  isAdmin: boolean;
  donorId: string | null;
  /** project_id -> role */
  roles: Record<string, ProjectRole>;
  isPartnerships: boolean;
  isOps: boolean;
  isDonorOnly: boolean;
  /** A self-registered donor waiting for (or refused) verification: sees no donor data. */
  signupStatus: "pending" | "rejected" | null;
}

/** Loads the signed-in user, their profile and per-project roles. Redirects to login if signed out. */
export async function getSession(): Promise<{ ctx: SessionContext; supabase: Awaited<ReturnType<typeof createClient>> }> {
  if (!hasEnvVars) redirect("/auth/login?setup=missing-keys");
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims?.sub) redirect("/auth/login");

  const userId = claims.sub as string;
  const [{ data: profile }, { data: memberships }] = await Promise.all([
    supabase.from("profiles").select("full_name, is_admin, donor_id").eq("id", userId).maybeSingle(),
    supabase.from("project_members").select("project_id, role").eq("user_id", userId),
  ]);

  const roles: Record<string, ProjectRole> = {};
  for (const m of memberships ?? []) roles[m.project_id as string] = m.role as ProjectRole;
  const values = Object.values(roles);
  const isAdmin = Boolean(profile?.is_admin);

  // Only accounts with no access at all can be an unverified donor sign-up
  let signupStatus: SessionContext["signupStatus"] = null;
  if (!isAdmin && !profile?.donor_id && values.length === 0) {
    const { data: signup } = await supabase.from("donor_signups").select("status").eq("user_id", userId).maybeSingle();
    if (signup?.status === "pending" || signup?.status === "rejected") signupStatus = signup.status;
  }

  return {
    supabase,
    ctx: {
      userId,
      email: (claims.email as string) ?? "",
      fullName: (profile?.full_name as string) ?? (claims.email as string) ?? "User",
      isAdmin,
      donorId: (profile?.donor_id as string) ?? null,
      roles,
      isPartnerships: isAdmin || values.includes("partnerships"),
      isOps: values.includes("operations"),
      isDonorOnly: !isAdmin && (Boolean(profile?.donor_id) || (values.length > 0 && values.every((r) => r === "donor_reader"))),
      signupStatus,
    },
  };
}

/** Where a person lands after sign-in: the screen with their own tasks. */
export function landingPath(ctx: SessionContext): string {
  if (ctx.signupStatus) return "/welcome";
  if (ctx.isAdmin || ctx.isPartnerships) return "/dashboard";
  if (ctx.isOps) return "/my-work";
  if (ctx.isDonorOnly) return "/contributions";
  return "/dashboard";
}

export function roleLabel(role: ProjectRole | undefined, isAdmin: boolean) {
  if (role === "partnerships") return "Partnerships";
  if (role === "operations") return "Operations";
  if (role === "donor_reader") return "Donor (read-only)";
  return isAdmin ? "Admin" : "No access";
}

import { redirect } from "next/navigation";
import { ImportWizard } from "@/components/import-wizard";
import { getSession, landingPath } from "@/lib/session";

export default async function ImportPage() {
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin) redirect(landingPath(ctx));

  // Staff accounts (donor readers have a donor_id) for optional access on new projects
  const { data: people } = await supabase.from("profiles").select("id, full_name").is("donor_id", null).order("full_name");

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Import data</h1>
        <p className="text-sm text-muted-foreground">
          Move from Excel in one step: upload your current tracker and its projects, milestones and figures appear in the
          dashboard, ready for the team to keep updating here.
        </p>
      </div>
      <ImportWizard
        people={(people ?? [])
          .filter((p) => p.id !== ctx.userId)
          .map((p) => ({ id: p.id as string, name: (p.full_name as string) ?? "User" }))}
      />
    </>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProjectForm } from "@/components/project-form";
import { getSession } from "@/lib/session";

export default async function NewProjectPage() {
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin) redirect("/projects");

  const [{ data: donors }, { data: people }] = await Promise.all([
    supabase.from("donors").select("id, name, funding_type").order("name"),
    supabase.from("profiles").select("id, full_name").is("donor_id", null).order("full_name"),
  ]);

  return (
    <>
      <Link href="/projects" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Projects
      </Link>
      <Card className="max-w-4xl">
        <CardHeader>
          <CardTitle>Register a project</CardTitle>
          <CardDescription>Set its budget and timeline, choose one or more donors, and optionally assign the team.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProjectForm
            donors={(donors ?? []).map((d) => ({ id: d.id, name: d.name, funding_type: d.funding_type }))}
            people={(people ?? []).map((p) => ({ id: p.id, name: p.full_name ?? "Unnamed" }))}
          />
        </CardContent>
      </Card>
    </>
  );
}

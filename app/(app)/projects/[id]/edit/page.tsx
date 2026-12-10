import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProjectForm } from "@/components/project-form";
import { getSession } from "@/lib/session";
import type { ProjectStatus } from "@/lib/validation";

export default async function EditProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && ctx.roles[id] !== "partnerships") redirect(`/projects/${id}`);

  const [{ data: project }, { data: links }, { data: donors }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, title, program, location, budget_inr, start_date, end_date, status, notes, is_reference, donor_id, vertical, district, state, beneficiaries, seeking_funding")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("project_donors").select("donor_id, committed_inr, commitment_ends_on, is_lead").eq("project_id", id),
    supabase.from("donors").select("id, name, funding_type").order("name"),
  ]);
  if (!project) notFound();
  if (project.is_reference) redirect(`/projects/${id}`);

  // Lead donor first, then co-funders in name order
  const nameOf = new Map((donors ?? []).map((d) => [d.id, d.name as string]));
  const rows = (links ?? [])
    .sort((a, b) => Number(b.is_lead) - Number(a.is_lead) || (nameOf.get(a.donor_id) ?? "").localeCompare(nameOf.get(b.donor_id) ?? ""))
    .map((l) => ({ donorId: l.donor_id, committed: l.committed_inr ? String(Number(l.committed_inr)) : "", endsOn: l.commitment_ends_on ?? "" }));

  return (
    <>
      <Link href={`/projects/${id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> {project.title}
      </Link>
      <Card className="max-w-4xl">
        <CardHeader>
          <CardTitle>Edit project</CardTitle>
          <CardDescription>Changes are recorded in the audit log. Donors with money recorded on this project can&apos;t be removed.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProjectForm
            initial={{
              id: project.id,
              title: project.title,
              program: project.program,
              location: project.location,
              budget_inr: project.budget_inr === null ? null : Number(project.budget_inr),
              start_date: project.start_date,
              end_date: project.end_date,
              status: project.status as ProjectStatus,
              notes: project.notes,
              vertical: project.vertical,
              district: project.district,
              state: project.state,
              beneficiaries: project.beneficiaries,
              seeking_funding: project.seeking_funding,
              donors: rows.length ? rows : [{ donorId: project.donor_id, committed: "", endsOn: "" }],
            }}
            donors={(donors ?? []).map((d) => ({ id: d.id, name: d.name, funding_type: d.funding_type }))}
            budgetLocked={!ctx.isAdmin && project.status !== "planning" && project.budget_inr !== null}
          />
        </CardContent>
      </Card>
    </>
  );
}

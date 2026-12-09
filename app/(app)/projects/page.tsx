import Link from "next/link";
import { DownloadButton } from "@/components/download-button";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ProjectStatusBadge } from "@/components/status-badge";
import { UtilisationBar } from "@/components/finance-visuals";
import { getSession, roleLabel } from "@/lib/session";
import { daysUntil, formatDate, formatINR } from "@/lib/format";
import { projectMoney } from "@/lib/finance";
import { namesFor } from "@/lib/queries";
import type { ProjectStatus } from "@/lib/validation";

interface ProjectListRow {
  id: string;
  title: string;
  program: string;
  location: string | null;
  status: ProjectStatus;
  budget_inr: string | null;
  start_date: string | null;
  end_date: string | null;
  is_reference: boolean;
  project_donors: { donor_id: string; is_lead: boolean; committed_inr: string | null; donors: { name: string } | null }[];
}

export default async function ProjectsPage() {
  const { supabase, ctx } = await getSession();
  if (ctx.isDonorOnly) redirect("/contributions");

  const [{ data, error }, { data: donations }, { data: expenses }, { data: team }] = await Promise.all([
    supabase
      .from("projects")
      .select("id, title, program, location, status, budget_inr, start_date, end_date, is_reference, project_donors(donor_id, is_lead, committed_inr, donors(name))")
      .order("is_reference")
      .order("title"),
    supabase.from("donations").select("project_id, amount_inr"),
    supabase.from("expenses").select("project_id, amount_inr"),
    supabase.from("project_members").select("project_id, user_id, role").in("role", ["operations", "partnerships"]),
  ]);
  if (error) return <p className="text-sm text-destructive">Could not load projects: {error.message}</p>;

  const projects = (data ?? []) as unknown as ProjectListRow[];
  const names = await namesFor(supabase, (team ?? []).map((m) => m.user_id));
  const live = projects.filter((p) => !p.is_reference);
  const reference = projects.filter((p) => p.is_reference);
  const teamOf = (id: string, role: string) =>
    (team ?? [])
      .filter((m) => m.project_id === id && m.role === role)
      .map((m) => names.get(m.user_id) ?? "Team member");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
          <p className="text-sm text-muted-foreground">
            {ctx.isAdmin
              ? "Every project, its donors, team, budget and timeline."
              : "Projects you're assigned to, with each project's donors and team."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DownloadButton href="/export?type=portfolio" />
          {ctx.isAdmin && (
            <Button asChild>
              <Link href="/projects/new">
                <Plus aria-hidden /> Register project
              </Link>
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Live projects</CardTitle>
          <CardDescription>Budget used is approved spending recorded against the budget. The light band shows money received.</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="pl-6">Project</TableHead>
                <TableHead>Donors</TableHead>
                <TableHead>Team</TableHead>
                <TableHead>Timeline</TableHead>
                <TableHead className="min-w-48 pr-6">Budget used</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {live.map((p) => {
                const money = projectMoney(
                  p.budget_inr,
                  p.project_donors,
                  (donations ?? []).filter((d) => d.project_id === p.id),
                  (expenses ?? []).filter((e) => e.project_id === p.id),
                );
                const left = daysUntil(p.end_date);
                const donors = [...p.project_donors].sort((a, b) => Number(b.is_lead) - Number(a.is_lead));
                const partners = teamOf(p.id, "partnerships");
                const ops = teamOf(p.id, "operations");
                return (
                  <TableRow key={p.id}>
                    <TableCell className="pl-6 align-top whitespace-normal">
                      <Link href={`/projects/${p.id}`} className="font-medium hover:underline">
                        {p.title}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {p.program}
                        {p.location ? ` · ${p.location}` : ""}
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-2">
                        <ProjectStatusBadge status={p.status} />
                        {!ctx.isAdmin && <span className="text-xs text-muted-foreground">You: {roleLabel(ctx.roles[p.id], false)}</span>}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-64 align-top text-sm whitespace-normal">
                      {donors.map((d) => (
                        <span key={d.donor_id} className="block">
                          {d.donors?.name}
                          <span className="text-xs text-muted-foreground">
                            {d.is_lead ? " · lead" : ""}
                            {d.committed_inr ? ` · ${formatINR(d.committed_inr)}` : ""}
                          </span>
                        </span>
                      ))}
                    </TableCell>
                    <TableCell className="align-top text-xs whitespace-normal text-muted-foreground">
                      <span className="block">Partnerships: {partners.join(", ") || "—"}</span>
                      <span className="block">Operations: {ops.join(", ") || "—"}</span>
                    </TableCell>
                    <TableCell className="align-top text-sm">
                      {formatDate(p.start_date)} – {formatDate(p.end_date)}
                      <span className="block text-xs text-muted-foreground">
                        {left === null ? "" : left < 0 ? `ended ${-left} days ago` : `${left} days left`}
                      </span>
                    </TableCell>
                    <TableCell className="pr-6 align-top">
                      <UtilisationBar money={money} />
                    </TableCell>
                  </TableRow>
                );
              })}
              {live.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                    {ctx.isAdmin ? "No live projects yet. Register the first one." : "You haven't been assigned to a project yet. Ask an admin for access."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {reference.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Published reference</h2>
          <p className="text-sm text-muted-foreground">Completed programmes with published figures. Read-only, and never mixed into live totals.</p>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {reference.map((p) => (
              <Link key={p.id} href={`/projects/${p.id}`} className="rounded-lg border bg-card p-3 text-sm hover:bg-accent">
                <span className="font-medium">{p.title}</span>
                <span className="block text-xs text-muted-foreground">{p.project_donors.map((d) => d.donors?.name).join(", ")}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

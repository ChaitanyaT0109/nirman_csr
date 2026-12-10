import Link from "next/link";
import { FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReportsNav } from "@/components/reports-nav";
import { getSession } from "@/lib/session";
import { formatDate } from "@/lib/format";

interface EditionRow {
  id: string;
  period_label: string;
  revision: number;
  issued_at: string;
  project_id: string;
  projects: { title: string } | null;
  donors: { name: string } | null;
}

export default async function ReportsPage() {
  const { supabase, ctx } = await getSession();
  const internal = ctx.isAdmin || ctx.isPartnerships || ctx.isOps;
  const issuableIds = Object.entries(ctx.roles)
    .filter(([, r]) => r === "partnerships")
    .map(([id]) => id);

  const [{ data: editions }, { data: projects }] = await Promise.all([
    // Editions issued here. Reports marked as sent in the Ops tracker show on the Status grid instead.
    supabase
      .from("donor_reports")
      .select("id, period_label, revision, issued_at, project_id, projects(title), donors(name)")
      .eq("origin", "app")
      .order("issued_at", { ascending: false })
      .limit(100),
    ctx.isAdmin || issuableIds.length
      ? supabase.from("projects").select("id, title, status, is_reference").order("title").limit(1000)
      : Promise.resolve({ data: [] as { id: string; title: string; status: string; is_reference: boolean }[] }),
  ]);
  const rows = (editions ?? []) as unknown as EditionRow[];
  const issuable = (projects ?? []).filter(
    (p) => (ctx.isAdmin || ctx.roles[p.id] === "partnerships") && p.status !== "cancelled" && p.status !== "completed",
  );

  return (
    <>
      <ReportsNav active="editions" showStatus={internal} />

      {issuable.length > 0 && (
        <form action="/reports/new" className="flex flex-col gap-2 rounded-xl border bg-card p-3 sm:flex-row sm:items-center">
          <label htmlFor="new-edition-project" className="shrink-0 text-sm font-medium">
            New edition for
          </label>
          <select
            id="new-edition-project"
            name="project"
            required
            defaultValue=""
            className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm"
          >
            <option value="" disabled>
              Pick a project
            </option>
            {issuable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
                {p.is_reference ? " (published reference)" : ""}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm">
            <FilePlus2 aria-hidden /> Preview
          </Button>
        </form>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Issued editions</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Project</TableHead>
                <TableHead>Donor</TableHead>
                <TableHead>Period</TableHead>
                <TableHead className="pr-6">Issued</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="pl-6 whitespace-normal">
                    <Link href={`/reports/${e.id}`} className="font-medium hover:underline">
                      {e.projects?.title}
                    </Link>
                  </TableCell>
                  <TableCell>{e.donors?.name}</TableCell>
                  <TableCell>
                    {e.period_label} · Ed. {String(e.revision).padStart(2, "0")}
                  </TableCell>
                  <TableCell className="pr-6">{formatDate(e.issued_at)}</TableCell>
                </TableRow>
              ))}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">
                    No editions issued yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}

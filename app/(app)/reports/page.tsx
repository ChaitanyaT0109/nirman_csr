import Link from "next/link";
import { FileText } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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

  const [{ data: editions }, { data: projects }] = await Promise.all([
    supabase
      .from("donor_reports")
      .select("id, period_label, revision, issued_at, project_id, projects(title), donors(name)")
      .order("issued_at", { ascending: false })
      .limit(100),
    supabase.from("projects").select("id, title, is_reference, donors!projects_donor_id_fkey(name)").order("title"),
  ]);
  const rows = (editions ?? []) as unknown as EditionRow[];
  const issuable = (projects ?? []).filter((p) => ctx.isAdmin || ctx.roles[p.id as string] === "partnerships");

  return (
    <>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Donor editions</h1>
        <p className="text-sm text-muted-foreground">
          Donor-ready updates built from approved figures in one click, then frozen so every edition stays exactly as sent.
        </p>
      </div>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Issued editions</CardTitle>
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

        {issuable.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Prepare a new edition</CardTitle>
              <CardDescription>Preview first; nothing is sent or frozen until you issue it.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-1.5">
              {issuable.map((p) => (
                <Link
                  key={p.id as string}
                  href={`/reports/new?project=${p.id}`}
                  className="flex items-start gap-2 rounded-md border p-2 text-sm hover:bg-accent"
                >
                  <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span>
                    {p.title as string}
                    <span className="block text-xs text-muted-foreground">
                      {(p.donors as unknown as { name: string } | null)?.name}
                      {p.is_reference ? " · published reference" : ""}
                    </span>
                  </span>
                </Link>
              ))}
            </CardContent>
          </Card>
        )}
      </section>
    </>
  );
}

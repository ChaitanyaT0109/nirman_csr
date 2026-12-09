import Link from "next/link";
import { DownloadButton } from "@/components/download-button";
import { redirect } from "next/navigation";
import { Mail, Phone, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getSession } from "@/lib/session";
import { formatINR } from "@/lib/format";
import { total } from "@/lib/finance";
import { formatPhone, FUNDING_TYPES } from "@/lib/validation";

interface DonorListRow {
  id: string;
  name: string;
  funding_type: keyof typeof FUNDING_TYPES;
  contact_person: string | null;
  contact_email: string | null;
  phone: string | null;
  project_donors: { project_id: string; committed_inr: string | null; is_lead: boolean; projects: { title: string; is_reference: boolean } | null }[];
}

export default async function DonorsPage() {
  const { supabase, ctx } = await getSession();
  if (ctx.isDonorOnly) redirect("/contributions");

  const [{ data, error }, { data: donations }] = await Promise.all([
    supabase
      .from("donors")
      .select("id, name, funding_type, contact_person, contact_email, phone, project_donors(project_id, committed_inr, is_lead, projects(title, is_reference))")
      .order("name"),
    supabase.from("donations").select("donor_id, amount_inr"),
  ]);
  if (error) return <p className="text-sm text-destructive">Could not load donors: {error.message}</p>;

  const donors = (data ?? []) as unknown as DonorListRow[];
  const receivedBy = new Map<string, number>();
  for (const d of donations ?? []) receivedBy.set(d.donor_id, (receivedBy.get(d.donor_id) ?? 0) + Number(d.amount_inr));
  const canRegister = ctx.isAdmin || ctx.isPartnerships;

  const live = donors.filter((d) => d.project_donors.some((p) => !p.projects?.is_reference) || d.project_donors.length === 0);
  const publicOnly = donors.filter((d) => !live.includes(d));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Donors</h1>
          <p className="text-sm text-muted-foreground">
            {ctx.isAdmin
              ? "Every donor organisation, their contacts and what they've committed and paid."
              : "Donors funding the projects you work on."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DownloadButton href="/export?type=donors" />
          {canRegister && (
            <Button asChild>
              <Link href="/donors/new">
                <Plus aria-hidden /> Register donor
              </Link>
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Donor directory</CardTitle>
          <CardDescription>Committed is what each donor pledged across projects; received is money actually recorded.</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="pl-6">Donor</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Projects</TableHead>
                <TableHead className="text-right">Committed</TableHead>
                <TableHead className="pr-6 text-right">Received</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {live.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="pl-6 align-top whitespace-normal">
                    <Link href={`/donors/${d.id}`} className="font-medium hover:underline">
                      {d.name}
                    </Link>
                    <span className="block text-xs text-muted-foreground">{FUNDING_TYPES[d.funding_type]}</span>
                  </TableCell>
                  <TableCell className="align-top text-sm whitespace-normal">
                    {d.contact_person && <span className="block">{d.contact_person}</span>}
                    {d.contact_email && (
                      <a href={`mailto:${d.contact_email}`} className="flex items-center gap-1 text-xs text-muted-foreground hover:underline">
                        <Mail className="size-3" aria-hidden /> {d.contact_email}
                      </a>
                    )}
                    {d.phone && (
                      <a href={`tel:${d.phone}`} className="flex items-center gap-1 text-xs text-muted-foreground hover:underline">
                        <Phone className="size-3" aria-hidden /> {formatPhone(d.phone)}
                      </a>
                    )}
                    {!d.contact_person && !d.contact_email && !d.phone && <span className="text-xs text-muted-foreground">No contact yet</span>}
                  </TableCell>
                  <TableCell className="max-w-72 align-top text-sm whitespace-normal">
                    {d.project_donors.length === 0 && <span className="text-xs text-muted-foreground">Not linked to a project yet</span>}
                    {d.project_donors.map((p) => (
                      <Link key={p.project_id} href={`/projects/${p.project_id}`} className="block truncate hover:underline">
                        {p.projects?.title ?? "Project"}
                        {p.is_lead && <span className="text-xs text-muted-foreground"> · lead</span>}
                      </Link>
                    ))}
                  </TableCell>
                  <TableCell className="text-right align-top tabular-nums">{formatINR(total(d.project_donors, (p) => p.committed_inr))}</TableCell>
                  <TableCell className="pr-6 text-right align-top tabular-nums">{formatINR(receivedBy.get(d.id) ?? 0)}</TableCell>
                </TableRow>
              ))}
              {live.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-10 text-center text-sm text-muted-foreground">
                    No donors to show yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {publicOnly.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Also cited in published reference figures: {publicOnly.map((d) => d.name).join(", ")}.
        </p>
      )}
    </>
  );
}

import Link from "next/link";
import { DownloadButton } from "@/components/download-button";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Mail, MapPin, Phone, User } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EditDonorDialog } from "@/components/donor-dialogs";
import { DonorLogo } from "@/components/donor-logo";
import { ProjectStatusBadge } from "@/components/status-badge";
import { StatTile, ToneBadge } from "@/components/finance-visuals";
import { getSession } from "@/lib/session";
import { formatDate, formatINR } from "@/lib/format";
import { commitmentState, toNum, total } from "@/lib/finance";
import {
  formatPhone,
  FUNDING_TYPES,
  type ProjectStatus,
} from "@/lib/validation";

interface Link_ {
  project_id: string;
  committed_inr: string | null;
  commitment_ends_on: string | null;
  is_lead: boolean;
  projects: {
    title: string;
    status: ProjectStatus;
    is_reference: boolean;
  } | null;
}

export default async function DonorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const { supabase, ctx } = await getSession();
  if (ctx.isDonorOnly && ctx.donorId !== id) redirect("/contributions");

  const { data: donor } = await supabase
    .from("donors")
    .select(
      "id, name, funding_type, contact_person, contact_email, phone, address, project_donors(project_id, committed_inr, commitment_ends_on, is_lead, projects(title, status, is_reference))",
    )
    .eq("id", id)
    .maybeSingle();
  if (!donor) notFound();

  const { data: donations } = await supabase
    .from("donations")
    .select("id, project_id, amount_inr, received_on, reference")
    .eq("donor_id", id)
    .order("received_on", { ascending: false })
    .limit(50);

  // Logo column arrives with migration 006; tolerate its absence
  const { data: logoRow, error: logoErr } = await supabase.from("donors").select("logo_path").eq("id", id).maybeSingle();
  const logoPath = logoErr ? null : ((logoRow as { logo_path?: string | null } | null)?.logo_path ?? null);
  const logoUrl = logoPath ? supabase.storage.from("donor-logos").getPublicUrl(logoPath).data.publicUrl : null;

  const links = (donor.project_donors ?? []) as unknown as Link_[];
  const receivedOn = (projectId: string) =>
    total(
      (donations ?? []).filter((d) => d.project_id === projectId),
      (d) => d.amount_inr,
    );
  const committed = total(links, (l) => l.committed_inr);
  const received = total(donations ?? [], (d) => d.amount_inr);
  const titleOf = new Map(
    links.map((l) => [l.project_id, l.projects?.title ?? "Project"]),
  );
  const canEdit = ctx.isAdmin || ctx.isPartnerships;
  const funding = donor.funding_type as keyof typeof FUNDING_TYPES;

  return (
    <>
      <Link
        href={ctx.isDonorOnly ? "/contributions" : "/donors"}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />{" "}
        {ctx.isDonorOnly ? "Your contributions" : "Donors"}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">
            {donor.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            {FUNDING_TYPES[funding]}
          </p>
          <DonorLogo donorId={donor.id} donorName={donor.name} logoUrl={logoUrl} canEdit={canEdit && !ctx.isDonorOnly} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!ctx.isDonorOnly && (
            <DownloadButton href={`/export?type=donors&donor=${donor.id}`} />
          )}
          {canEdit && (
            <EditDonorDialog
              donor={{
                id: donor.id,
                name: donor.name,
                funding_type: funding,
                contact_person: donor.contact_person,
                contact_email: donor.contact_email,
                phone: donor.phone,
                address: donor.address,
              }}
            />
          )}
        </div>
      </div>

      <section className="grid gap-4 lg:grid-cols-3">
        <Card className="gap-3">
          <CardHeader>
            <CardTitle className="text-base">Contact</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p className="flex items-center gap-2">
              <User className="size-4 text-muted-foreground" aria-hidden />{" "}
              {donor.contact_person ?? (
                <span className="text-muted-foreground">No contact person</span>
              )}
            </p>
            <p className="flex items-center gap-2">
              <Mail className="size-4 text-muted-foreground" aria-hidden />
              {donor.contact_email ? (
                <a
                  href={`mailto:${donor.contact_email}`}
                  className="hover:underline"
                >
                  {donor.contact_email}
                </a>
              ) : (
                <span className="text-muted-foreground">No email</span>
              )}
            </p>
            <p className="flex items-center gap-2">
              <Phone className="size-4 text-muted-foreground" aria-hidden />
              {donor.phone ? (
                <a href={`tel:${donor.phone}`} className="hover:underline">
                  {formatPhone(donor.phone)}
                </a>
              ) : (
                <span className="text-muted-foreground">No phone</span>
              )}
            </p>
            <p className="flex items-start gap-2">
              <MapPin
                className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
              {donor.address ?? (
                <span className="text-muted-foreground">No address</span>
              )}
            </p>
          </CardContent>
        </Card>
        <div className="grid grid-cols-2 gap-3 lg:col-span-2 lg:grid-cols-3">
          <StatTile label="Projects funded" value={String(links.length)} />
          <StatTile label="Committed" value={formatINR(committed)} />
          <StatTile
            label="Received"
            value={formatINR(received)}
            hint={
              committed
                ? `${Math.round((received / committed) * 100)}% of commitments`
                : undefined
            }
          />
        </div>
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Projects</CardTitle>
          <CardDescription>
            Each project shows this donor&apos;s own commitment, separately from
            co-funders.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="pl-6">Project</TableHead>
                <TableHead className="text-right">Committed</TableHead>
                <TableHead className="text-right">Received</TableHead>
                <TableHead className="pr-6">Commitment</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {links.map((l) => {
                const got = receivedOn(l.project_id);
                const state = commitmentState(
                  l.commitment_ends_on,
                  toNum(l.committed_inr),
                  got,
                );
                return (
                  <TableRow key={l.project_id}>
                    <TableCell className="pl-6 whitespace-normal">
                      <Link
                        href={`/projects/${l.project_id}`}
                        className="font-medium hover:underline"
                      >
                        {l.projects?.title}
                      </Link>
                      <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {l.projects && (
                          <ProjectStatusBadge status={l.projects.status} />
                        )}
                        {l.is_lead ? "Lead donor" : "Co-funder"}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {l.committed_inr ? formatINR(l.committed_inr) : "-"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatINR(got)}
                    </TableCell>
                    <TableCell className="pr-6">
                      <ToneBadge tone={state.tone}>{state.label}</ToneBadge>
                      {l.commitment_ends_on && (
                        <span className="block text-xs text-muted-foreground">
                          {formatDate(l.commitment_ends_on)}
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
              {links.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="py-8 text-center text-sm text-muted-foreground"
                  >
                    Not linked to any project yet. Add this donor from a
                    project&apos;s edit page.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Money received</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="pl-6">Date</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead className="pr-6 text-right">Amount</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(donations ?? []).map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="pl-6">
                    {formatDate(d.received_on)}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {titleOf.get(d.project_id)}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {d.reference ?? "-"}
                  </TableCell>
                  <TableCell className="pr-6 text-right tabular-nums">
                    {formatINR(d.amount_inr)}
                  </TableCell>
                </TableRow>
              ))}
              {(donations ?? []).length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="py-8 text-center text-sm text-muted-foreground"
                  >
                    No money recorded yet.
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

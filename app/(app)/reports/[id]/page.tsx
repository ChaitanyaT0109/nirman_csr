import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowLeft, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EditionView } from "@/components/edition-view";
import { PrintButton } from "@/components/print-button";
import { SendEditionDialog } from "@/components/send-edition-dialog";
import { LogEntryDialog } from "@/components/workflow-dialogs";
import { getSession } from "@/lib/session";
import { namesFor } from "@/lib/queries";
import { formatDateTime } from "@/lib/format";
import { signEditionPhotos, type EditionPayload } from "@/lib/edition";

/** Where links in emails should point. SITE_URL wins (set it when deployed); otherwise this host. */
async function appOrigin() {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.0\.0\.1)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

interface SendRow {
  id: string;
  sent_by: string;
  sent_at: string;
  accounts: number;
  message: string | null;
}

export default async function EditionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ctx } = await getSession();

  const { data } = await supabase
    .from("donor_reports")
    .select("id, project_id, donor_id, period_label, revision, issued_at, frozen_payload, origin, projects(title), donors(name)")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();

  // Marked as sent in the Ops tracker: there is no edition to show, only the record that it went out
  if (data.origin !== "app") {
    const proj = data.projects as unknown as { title: string } | null;
    const donor = data.donors as unknown as { name: string } | null;
    return (
      <div className="mx-auto w-full max-w-xl space-y-4">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/projects/${data.project_id}`}>
            <ArrowLeft aria-hidden /> Back to project
          </Link>
        </Button>
        <div className="space-y-2 rounded-xl border border-dashed bg-card p-6">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Ops tracker record</p>
          <h1 className="text-xl font-semibold">
            {data.period_label.replace(/\s*report$/i, "")} report{donor ? ` for ${donor.name}` : ""}
          </h1>
          <p className="text-sm">{proj?.title}</p>
          <p className="text-sm text-muted-foreground">
            Marked as sent in the Ops tracker (recorded {formatDateTime(data.issued_at)}). The report file itself isn&apos;t stored in Nirmaan CSR.
          </p>
        </div>
      </div>
    );
  }

  const payload = data.frozen_payload as EditionPayload;
  const isStaff = ctx.isAdmin || ctx.roles[data.project_id] === "partnerships";
  const photoUrls = await signEditionPhotos(supabase, payload);

  // Staff only: who would receive it, and every earlier send
  let accounts = 0;
  let contactEmail: string | null = null;
  let contactPerson: string | null = null;
  let sends: SendRow[] = [];
  let senders = new Map<string, string>();
  if (isStaff) {
    const [{ count }, { data: donor }, sendRes] = await Promise.all([
      supabase.from("profiles").select("id", { count: "exact", head: true }).eq("donor_id", data.donor_id),
      supabase.from("donors").select("contact_email, contact_person").eq("id", data.donor_id).maybeSingle(),
      supabase.from("edition_sends").select("id, sent_by, sent_at, accounts, message").eq("report_id", id).order("sent_at", { ascending: false }),
    ]);
    accounts = count ?? 0;
    contactEmail = donor?.contact_email ?? null;
    contactPerson = donor?.contact_person ?? null;
    sends = sendRes.error ? [] : ((sendRes.data ?? []) as SendRow[]);
    senders = await namesFor(supabase, sends.map((s) => s.sent_by));
  }

  const edition = `Edition ${String(data.revision).padStart(2, "0")}`;
  const link = `${await appOrigin()}/reports/${id}`;
  const mailtoHref = contactEmail
    ? `mailto:${encodeURIComponent(contactEmail)}?subject=${encodeURIComponent(
        `Nirmaan progress update: ${payload.project.title} (${data.period_label})`,
      )}&body=${encodeURIComponent(
        `Dear ${contactPerson?.split(" (")[0] ?? `${payload.donor.name} team`},\n\n` +
          `The latest progress edition for ${payload.project.title} (${data.period_label}, ${edition}) is ready:\n${link}\n\n` +
          `Every figure in it has been approved by our Partnerships team, with sources listed at the end.\n\n` +
          `Warm regards,\n${ctx.fullName}\nNirmaan Organization`,
      )}`
    : null;

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/projects/${data.project_id}`}>
            <ArrowLeft aria-hidden /> Back to project
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Frozen edition: read-only</span>
          <PrintButton />
          {isStaff && (
            <LogEntryDialog
              projectId={data.project_id}
              reports={[{ id, label: `${data.period_label} · ${edition}` }]}
              defaultKind="email_in"
              label="Log reply"
              variant="outline"
              defaults={{ reportId: id, summary: `${payload.donor.name} replied about the ${data.period_label} report` }}
            />
          )}
          {isStaff && (
            <SendEditionDialog
              reportId={id}
              donorName={payload.donor.name}
              accounts={accounts}
              contactEmail={contactEmail}
              mailtoHref={mailtoHref}
            />
          )}
        </div>
      </div>

      {isStaff && sends.length > 0 && (
        <div className="no-print rounded-lg border bg-muted/40 p-3 text-sm">
          <p className="mb-1 flex items-center gap-1.5 font-medium">
            <Send className="size-3.5" aria-hidden /> Sent {sends.length} time{sends.length === 1 ? "" : "s"}
          </p>
          <ul className="space-y-0.5 text-muted-foreground">
            {sends.map((s) => (
              <li key={s.id}>
                {formatDateTime(s.sent_at)} by {senders.get(s.sent_by) ?? "staff"} ·{" "}
                {s.accounts ? `${s.accounts} account${s.accounts === 1 ? "" : "s"} notified` : "no donor accounts (email/PDF)"}
                {s.message ? ` · “${s.message}”` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      <EditionView payload={payload} revision={data.revision} issuedAt={data.issued_at} photoUrls={photoUrls} />
    </div>
  );
}

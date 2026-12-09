import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Mail, MapPin, Phone } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SignupReview } from "@/components/signup-review";
import { getSession } from "@/lib/session";
import { formatDateTime } from "@/lib/format";
import { namesFor } from "@/lib/queries";
import { formatPhone, FUNDING_TYPES } from "@/lib/validation";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export default async function SignupsPage() {
  const { supabase, ctx } = await getSession();
  if (!ctx.isAdmin && !ctx.isPartnerships) redirect("/dashboard");

  const [{ data: signups, error }, { data: donors }] = await Promise.all([
    supabase
      .from("donor_signups")
      .select("id, organisation_name, funding_type, contact_person, email, phone, address, message, status, review_note, reviewed_by, reviewed_at, donor_id, created_at")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("donors").select("id, name").order("name"),
  ]);
  if (error) return <p className="text-sm text-destructive">Could not load sign-ups: {error.message}</p>;

  const pending = (signups ?? []).filter((s) => s.status === "pending");
  const reviewed = (signups ?? []).filter((s) => s.status !== "pending");
  const reviewers = await namesFor(supabase, reviewed.map((s) => s.reviewed_by));
  const donorList = (donors ?? []).map((d) => ({ id: d.id as string, name: d.name as string }));
  const donorName = new Map(donorList.map((d) => [d.id, d.name]));
  const similar = (org: string) => {
    const n = norm(org);
    return donorList.find((d) => norm(d.name) === n || (n.length > 4 && (norm(d.name).includes(n) || n.includes(norm(d.name)))))?.id ?? null;
  };

  return (
    <>
      <Link href="/donors" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Donors
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Donor sign-ups</h1>
        <p className="text-sm text-muted-foreground">
          New donors who created their own account. Verify the organisation (call or email them) before approving: an approved account
          can see every project its donor organisation funds.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Waiting for review ({pending.length})</h2>
        {pending.map((s) => {
          const match = similar(s.organisation_name);
          return (
            <Card key={s.id}>
              <CardHeader>
                <CardTitle className="text-base">{s.organisation_name}</CardTitle>
                <CardDescription>
                  {FUNDING_TYPES[s.funding_type as keyof typeof FUNDING_TYPES]} · signed up {formatDateTime(s.created_at)}
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 lg:grid-cols-2">
                <div className="space-y-2 text-sm">
                  <p className="font-medium">{s.contact_person}</p>
                  <a href={`mailto:${s.email}`} className="flex items-center gap-2 hover:underline">
                    <Mail className="size-4 text-muted-foreground" aria-hidden /> {s.email}
                  </a>
                  <a href={`tel:${s.phone}`} className="flex items-center gap-2 hover:underline">
                    <Phone className="size-4 text-muted-foreground" aria-hidden /> {formatPhone(s.phone)}
                  </a>
                  {s.address && (
                    <p className="flex items-start gap-2">
                      <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> {s.address}
                    </p>
                  )}
                  {s.message && <p className="rounded-md border bg-card p-2 text-muted-foreground">“{s.message}”</p>}
                  {match && (
                    <p className="rounded-md border border-status-at-risk/40 bg-status-at-risk/10 p-2 text-xs">
                      A donor called <strong>{donorName.get(match)}</strong> already exists. If this person works there, link the account
                      instead of creating a duplicate.
                    </p>
                  )}
                </div>
                <SignupReview signupId={s.id} organisation={s.organisation_name} donors={donorList} suggestedDonorId={match} />
              </CardContent>
            </Card>
          );
        })}
        {pending.length === 0 && <p className="text-sm text-muted-foreground">No sign-ups waiting. New ones also appear in your notifications.</p>}
      </section>

      {reviewed.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Reviewed</h2>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {reviewed.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span>
                  <span className="font-medium">{s.organisation_name}</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {s.contact_person} · {s.status === "approved" ? `approved${s.donor_id ? ` as ${donorName.get(s.donor_id) ?? "donor"}` : ""}` : "declined"} by{" "}
                    {reviewers.get(s.reviewed_by ?? "") ?? "staff"} · {formatDateTime(s.reviewed_at)}
                  </span>
                  {s.review_note && <span className="block text-xs text-muted-foreground">Note: {s.review_note}</span>}
                </span>
                {s.donor_id && (
                  <Link href={`/donors/${s.donor_id}`} className="text-xs font-medium text-primary hover:underline">
                    Open donor
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

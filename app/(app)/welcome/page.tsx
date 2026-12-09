import Link from "next/link";
import { redirect } from "next/navigation";
import { Clock, Mail, Phone, XCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getSession, landingPath } from "@/lib/session";
import { formatDateTime } from "@/lib/format";
import { formatPhone, FUNDING_TYPES } from "@/lib/validation";

/** Where a self-registered donor waits while Nirmaan verifies their organisation. */
export default async function WelcomePage() {
  const { supabase, ctx } = await getSession();
  if (!ctx.signupStatus) redirect(landingPath(ctx));

  const [{ data: signup }, { data: office }] = await Promise.all([
    supabase
      .from("donor_signups")
      .select("organisation_name, funding_type, contact_person, email, phone, address, message, status, review_note, created_at")
      .eq("user_id", ctx.userId)
      .maybeSingle(),
    supabase.from("organisation_offices").select("email, phones").order("is_primary", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (!signup) redirect("/dashboard");
  const rejected = signup.status === "rejected";

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <div className="space-y-2">
        <p className="text-sm font-medium text-primary">Hello, {ctx.fullName.split(" ")[0]}</p>
        <h1 className="text-3xl font-semibold tracking-tight">{rejected ? "We couldn't verify your sign-up" : "Thanks for signing up"}</h1>
        <p className="text-muted-foreground">
          {rejected
            ? "Our Partnerships team wasn't able to verify the organisation details below."
            : `Our Partnerships team is verifying ${signup.organisation_name}. Once that's done you'll see the projects you fund, their approved progress and your contributions here.`}
        </p>
      </div>

      <Card className={rejected ? "border-status-delayed/40" : "border-status-at-risk/40"}>
        <CardContent className="flex gap-3">
          {rejected ? (
            <XCircle className="mt-0.5 size-5 shrink-0 text-status-delayed" aria-hidden />
          ) : (
            <Clock className="mt-0.5 size-5 shrink-0 text-status-at-risk" aria-hidden />
          )}
          <div className="space-y-1 text-sm">
            <p className="font-medium">{rejected ? "Not verified" : "Verification in progress"}</p>
            <p className="text-muted-foreground">
              {rejected ? signup.review_note : `Submitted ${formatDateTime(signup.created_at)}. This usually takes up to two working days; you'll get a notification here.`}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">What you told us</CardTitle>
          <CardDescription>Only Nirmaan staff can see these details.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Organisation</dt>
              <dd className="font-medium">{signup.organisation_name}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Type of funds</dt>
              <dd>{FUNDING_TYPES[signup.funding_type as keyof typeof FUNDING_TYPES]}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Contact</dt>
              <dd>{signup.contact_person}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Email · mobile</dt>
              <dd>
                {signup.email} · {formatPhone(signup.phone)}
              </dd>
            </div>
            {signup.address && (
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Address</dt>
                <dd>{signup.address}</dd>
              </div>
            )}
            {signup.message && (
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Interested in</dt>
                <dd>{signup.message}</dd>
              </div>
            )}
          </dl>
        </CardContent>
      </Card>

      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        Questions? Talk to Nirmaan:
        {office?.email && (
          <a href={`mailto:${office.email}`} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
            <Mail className="size-4" aria-hidden /> {office.email}
          </a>
        )}
        {office?.phones?.[0] && (
          <a href={`tel:${office.phones[0]}`} className="inline-flex items-center gap-1 hover:underline">
            <Phone className="size-4" aria-hidden /> {formatPhone(office.phones[0])}
          </a>
        )}
        <Link href="/contact" className="hover:underline">
          All offices
        </Link>
      </p>
    </div>
  );
}

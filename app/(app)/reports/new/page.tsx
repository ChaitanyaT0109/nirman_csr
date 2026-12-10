import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AlertTriangle, EyeOff } from "lucide-react";
import { EditionView } from "@/components/edition-view";
import { IssueEditionForm } from "@/components/issue-edition-form";
import { getSession, landingPath } from "@/lib/session";
import { formatDate } from "@/lib/format";
import { buildEditionPayload, defaultPeriodLabel, signEditionPhotos } from "@/lib/edition";
import { cn } from "@/lib/utils";
import { aiEnabled } from "@/lib/ai";

interface FunderRow {
  donor_id: string;
  is_lead: boolean;
  donors: { name: string } | null;
}

export default async function NewEditionPage({ searchParams }: { searchParams: Promise<{ project?: string; donor?: string }> }) {
  const { project, donor } = await searchParams;
  if (!project) notFound();
  const { supabase, ctx } = await getSession();

  if (ctx.roles[project] !== "partnerships" && !ctx.isAdmin) redirect(ctx.roles[project] ? `/projects/${project}` : landingPath(ctx));

  const { data: fundersData } = await supabase
    .from("project_donors")
    .select("donor_id, is_lead, donors(name)")
    .eq("project_id", project)
    .order("is_lead", { ascending: false });
  const funders = (fundersData ?? []) as unknown as FunderRow[];
  const chosen = funders.find((f) => f.donor_id === donor) ?? funders[0];
  if (!chosen) notFound();

  const period = defaultPeriodLabel();
  const { data: itemRows } = await supabase.from("milestones").select("id").eq("project_id", project);
  const itemIds = (itemRows ?? []).map((m) => m.id as string);
  const [payload, { data: previous }, { count: pending }, { count: returned }] = await Promise.all([
    buildEditionPayload(supabase, project, chosen.donor_id, period, null, ctx.fullName),
    supabase
      .from("donor_reports")
      .select("id, period_label, revision, issued_at")
      .eq("project_id", project)
      .eq("donor_id", chosen.donor_id)
      .order("issued_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("progress_updates")
      .select("id", { count: "exact", head: true })
      .in("milestone_id", itemIds)
      .eq("status", "pending"),
    supabase
      .from("progress_updates")
      .select("id", { count: "exact", head: true })
      .in("milestone_id", itemIds)
      .eq("status", "rejected"),
  ]);
  if (!payload) notFound();
  const photoUrls = await signEditionPhotos(supabase, payload);

  const withFigures = payload.milestones.filter((m) => m.approved_actual != null || m.approved_text != null).length;
  const nothingApproved = payload.milestones.length > 0 && withFigures === 0;

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_22rem] [&>*]:min-w-0">
      <div className="space-y-3">
        {funders.length > 1 && (
          <nav aria-label="Which donor is this edition for" className="no-print flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Edition for</span>
            {funders.map((f) => (
              <Link
                key={f.donor_id}
                href={`/reports/new?project=${project}&donor=${f.donor_id}`}
                aria-current={f.donor_id === chosen.donor_id ? "page" : undefined}
                className={cn(
                  "rounded-full border px-3 py-1",
                  f.donor_id === chosen.donor_id ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {f.donors?.name ?? "Donor"}
                {f.is_lead ? " · lead" : " · co-funder"}
              </Link>
            ))}
          </nav>
        )}

        <div className="no-print space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <p className="flex items-start gap-2">
            <EyeOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span>
              <span className="font-medium">Left out on purpose: </span>
              {pending ? `${pending} update${pending === 1 ? "" : "s"} waiting for approval` : "no updates waiting for approval"}
              {returned ? `, ${returned} returned update${returned === 1 ? "" : "s"}` : ""}. Names and beneficiary details never go
              into an edition; photos appear only with recorded consent ({payload.photos?.length ?? 0} included here). Other
              donors on this project are not mentioned.
            </span>
          </p>
          {nothingApproved && (
            <p role="alert" className="flex items-start gap-2 text-status-at-risk">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              Nothing has been approved on this project yet, so the report would show no progress. Approve field updates first.
            </p>
          )}
          {previous && (
            <p className="text-muted-foreground">
              Last edition for this donor:{" "}
              <Link href={`/reports/${previous.id}`} className="underline">
                {previous.period_label} · Edition {String(previous.revision).padStart(2, "0")}
              </Link>
              , issued {formatDate(previous.issued_at)}. Issuing again for the same period replaces it with the next number.
            </p>
          )}
        </div>

        <p className="no-print text-sm text-muted-foreground">Preview: approved figures as of now.</p>
        <EditionView payload={payload} revision={null} issuedAt={null} draft photoUrls={photoUrls} />
      </div>
      <div className="xl:sticky xl:top-4 xl:self-start">
        <IssueEditionForm projectId={project} donorId={chosen.donor_id} donorName={chosen.donors?.name ?? "this donor"} defaultPeriod={period} ai={aiEnabled()} />
      </div>
    </div>
  );
}

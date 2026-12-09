import Link from "next/link";
import { projectSpending } from "@/lib/queries";
import { notFound } from "next/navigation";
import { FileText, Paperclip, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProjectStatusBadge, ReferenceBadge, StatusBadge, UpdateStateBadge } from "@/components/status-badge";
import { DonorContribution, ProjectFinance } from "@/components/project-finance";
import { AlertStakeholdersDialog } from "@/components/finance-forms";
import { namesFor } from "@/lib/queries";
import type { CommitmentRow, DonationRow, ExpenseRow } from "@/lib/finance";
import type { ProjectStatus } from "@/lib/validation";
import { MilestoneProgress } from "@/components/milestone-progress";
import { SourceLink, type SourceInfo } from "@/components/source-link";
import { getSession, roleLabel } from "@/lib/session";
import { formatDate, formatDateTime, formatINR, formatNumber } from "@/lib/format";
import { normaliseMilestone, sortByRisk } from "@/lib/status";
import { AddLineItemDialog, EditLineItemDialog } from "@/components/line-item-dialog";
import type { LineItemValues, MetricOption } from "@/lib/line-items";

interface UpdateRow {
  id: string;
  milestone_id: string;
  origin: "live_entry" | "public_import" | "spreadsheet_import";
  value_form: "exact" | "qualified";
  metric_value: string | null;
  reported_text: string | null;
  note: string | null;
  locator: string | null;
  status: "pending" | "approved" | "rejected";
  review_note: string | null;
  created_at: string;
  submitted_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  sources: SourceInfo | null;
  evidence: { id: string; storage_path: string; mime_type: string }[];
  milestones: { title: string; project_id: string; target_locator: string | null; metrics: { unit: string } | null };
}

const ORIGIN_LABEL = {
  live_entry: "Submitted in app",
  public_import: "Published reference",
  spreadsheet_import: "Imported from spreadsheet",
} as const;

function canEditItems(isStaff: boolean, isReference: boolean) {
  return isStaff && !isReference;
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, ctx } = await getSession();

  const { data: project } = await supabase
    .from("projects")
    .select("id, title, program, location, budget_inr, start_date, end_date, status, is_reference, notes, donors!projects_donor_id_fkey(name, funding_type)")
    .eq("id", id)
    .maybeSingle();
  if (!project) notFound();

  const role = ctx.roles[id];
  const isOps = role === "operations" || ctx.isAdmin;
  const isStaff = role === "partnerships" || ctx.isAdmin;
  const isInternal = isStaff || role === "operations";
  const donor = project.donors as unknown as { name: string; funding_type: string } | null;

  const [
    { data: msData },
    { data: updData },
    { data: editions },
    { data: milestoneSources },
    { data: linkData },
    { data: donationData },
    { data: expenseData },
    { data: teamData },
    { data: rawItems },
    { data: metricData },
    { data: updateCounts },
  ] = await Promise.all([
    supabase.from("milestone_status").select("*").eq("project_id", id),
    supabase
      .from("progress_updates")
      .select(
        "id, milestone_id, origin, value_form, metric_value, reported_text, note, locator, status, review_note, created_at, submitted_by, reviewed_by, reviewed_at, sources(publisher, title, url), evidence(id, storage_path, mime_type), milestones!inner(title, project_id, target_locator, metrics(unit))",
      )
      .eq("milestones.project_id", id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("donor_reports")
      .select("id, period_label, revision, issued_at")
      .eq("project_id", id)
      .order("issued_at", { ascending: false }),
    supabase.from("milestones").select("id, target_locator, sources(publisher, title, url)").eq("project_id", id),
    supabase
      .from("project_donors")
      .select("project_id, donor_id, committed_inr, commitment_ends_on, is_lead, donors(name, funding_type)")
      .eq("project_id", id),
    supabase
      .from("donations")
      .select("id, project_id, donor_id, amount_inr, received_on, reference, note, recorded_by")
      .eq("project_id", id)
      .order("received_on", { ascending: false }),
    supabase
      .from("expenses")
      .select("id, project_id, category, amount_inr, spent_on, description, donor_id, recorded_by")
      .eq("project_id", id)
      .order("spent_on", { ascending: false }),
    supabase.from("project_members").select("user_id, role").eq("project_id", id).in("role", ["partnerships", "operations"]),
    canEditItems(isStaff, project.is_reference)
      ? supabase
          .from("milestones")
          .select("id, title, metric_id, start_date, due_date, target_value, scope_label, period_label")
          .eq("project_id", id)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    canEditItems(isStaff, project.is_reference)
      ? supabase.from("metrics").select("id, name, unit").eq("project_id", id).order("name")
      : Promise.resolve({ data: [] as MetricOption[] }),
    canEditItems(isStaff, project.is_reference)
      ? supabase.from("progress_updates").select("milestone_id, milestones!inner(project_id)").eq("milestones.project_id", id)
      : Promise.resolve({ data: [] as { milestone_id: string }[] }),
  ]);

  const commitments: CommitmentRow[] = (linkData ?? [])
    .map((l) => {
      const d = l.donors as unknown as { name: string; funding_type: string } | null;
      return {
        project_id: l.project_id,
        donor_id: l.donor_id,
        committed_inr: l.committed_inr === null ? null : Number(l.committed_inr),
        commitment_ends_on: l.commitment_ends_on,
        is_lead: l.is_lead,
        donor_name: d?.name ?? "Donor",
        funding_type: d?.funding_type ?? "domestic",
      };
    })
    .sort((a, b) => Number(b.is_lead) - Number(a.is_lead) || a.donor_name.localeCompare(b.donor_name));
  const donations = (donationData ?? []) as unknown as DonationRow[];
  const expenses = (expenseData ?? []) as unknown as ExpenseRow[];
  const donorProjectSpend =
    !project.is_reference && !isInternal && role === "donor_reader" ? await projectSpending(supabase, [id]) : null;
  const team = teamData ?? [];

  const milestones = sortByRisk((msData ?? []).map(normaliseMilestone));
  const editable = canEditItems(isStaff, project.is_reference);
  const metrics = (metricData ?? []) as MetricOption[];
  const updatesPerItem = new Map<string, number>();
  for (const u of (updateCounts ?? []) as { milestone_id: string }[]) {
    updatesPerItem.set(u.milestone_id, (updatesPerItem.get(u.milestone_id) ?? 0) + 1);
  }
  const itemValues = new Map<string, LineItemValues>(
    ((rawItems ?? []) as Record<string, unknown>[]).map((r) => [
      r.id as string,
      {
        id: r.id as string,
        title: r.title as string,
        metric_id: r.metric_id as string,
        start_date: (r.start_date as string | null) ?? null,
        due_date: (r.due_date as string | null) ?? null,
        target_value: r.target_value == null ? null : Number(r.target_value),
        scope_label: (r.scope_label as string | null) ?? null,
        period_label: (r.period_label as string | null) ?? null,
        updates: updatesPerItem.get(r.id as string) ?? 0,
      },
    ]),
  );
  const itemDialogProps = { projectId: id, projectStart: project.start_date, projectEnd: project.end_date, metrics };
  const updates = (updData ?? []) as unknown as UpdateRow[];
  const targetSource = new Map(
    (milestoneSources ?? []).map((m) => [m.id as string, { source: m.sources as unknown as SourceInfo | null, locator: m.target_locator as string | null }]),
  );

  // Names of people who submitted (internal users can read profiles)
  const submitterIds = updates.flatMap((u) => [u.submitted_by, u.reviewed_by]).filter(Boolean) as string[];
  const nameOf = await namesFor(supabase, [
    ...submitterIds,
    ...team.map((m) => m.user_id),
    ...donations.map((d) => d.recorded_by),
    ...expenses.map((e) => e.recorded_by),
  ]);
  const teamNames = (r: string) => team.filter((m) => m.role === r).map((m) => nameOf.get(m.user_id) ?? "Team member");

  // Short-lived signed links for evidence files (private bucket)
  const paths = updates.flatMap((u) => u.evidence.map((e) => e.storage_path));
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data: urls } = await supabase.storage.from("evidence").createSignedUrls(paths, 600);
    for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
  }

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{project.title}</h1>
            {project.is_reference ? <ReferenceBadge /> : <ProjectStatusBadge status={project.status as ProjectStatus} />}
          </div>
          <p className="text-sm text-muted-foreground">
            {commitments.length > 1
              ? `${commitments.map((c) => c.donor_name).join(", ")}`
              : `${commitments[0]?.donor_name ?? donor?.name ?? ""}${(commitments[0]?.funding_type ?? donor?.funding_type) === "foreign_fcra" ? " (foreign funds, FCRA)" : ""}`}{" "}
            · {project.program}
            {project.location ? ` · ${project.location}` : ""}
          </p>
          {!project.is_reference && (
            <p className="text-sm text-muted-foreground">
              Budget {formatINR(project.budget_inr)} · {formatDate(project.start_date)} – {formatDate(project.end_date)}
            </p>
          )}
          {project.notes && <p className="max-w-3xl text-sm text-muted-foreground">{project.notes}</p>}
          <p className="text-xs text-muted-foreground">Your role on this project: {roleLabel(role, ctx.isAdmin)}</p>
          {isInternal && !project.is_reference && (
            <p className="text-xs text-muted-foreground">
              Partnerships: {teamNames("partnerships").join(", ") || "not assigned"} · Operations: {teamNames("operations").join(", ") || "not assigned"}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {isStaff && !project.is_reference && (
            <Button asChild variant="outline">
              <Link href={`/projects/${id}/edit`}>
                <Pencil aria-hidden /> Edit project
              </Link>
            </Button>
          )}
          {isStaff && !project.is_reference && <AlertStakeholdersDialog projectId={id} />}
          {isOps && !project.is_reference && (
            <Button asChild>
              <Link href={`/updates/new?project=${id}`}>
                <Plus aria-hidden /> Log update
              </Link>
            </Button>
          )}
          {isStaff && (
            <Button asChild variant="outline">
              <Link href={`/reports/new?project=${id}`}>
                <FileText aria-hidden /> Issue donor edition
              </Link>
            </Button>
          )}
        </div>
      </div>

      <section className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {project.is_reference ? "Published figures" : "MoU line items"}
              {!project.is_reference && <span className="ml-2 text-sm font-normal text-muted-foreground">(milestones)</span>}
            </h2>
            {editable && milestones.length > 0 && <AddLineItemDialog {...itemDialogProps} />}
          </div>
          {milestones.map((m) => {
            const ts = targetSource.get(m.milestone_id);
            return (
              <Card key={m.milestone_id} className="gap-3 py-4">
                <CardHeader className="px-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{m.title}</CardTitle>
                      <CardDescription>
                        {m.metric_name}
                        {m.scope_label ? ` · ${m.scope_label}` : ""}
                        {m.period_label ? ` · ${m.period_label}` : ""}
                        {m.due_date ? ` · ${m.start_date ? `${formatDate(m.start_date)} – ` : "due "}${formatDate(m.due_date)}` : ""}
                      </CardDescription>
                    </div>
                    <div className="flex items-center gap-1">
                      <StatusBadge status={m.status} />
                      {editable && itemValues.get(m.milestone_id) && (
                        <EditLineItemDialog {...itemDialogProps} item={itemValues.get(m.milestone_id)!} />
                      )}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2 px-4">
                  <MilestoneProgress row={m} />
                  {ts?.source && (
                    <div className="text-xs text-muted-foreground">
                      Target source: <SourceLink source={ts.source} locator={ts.locator} />
                    </div>
                  )}
                  {isOps && !m.is_reference && (
                    <Link
                      href={`/updates/new?project=${id}&milestone=${m.milestone_id}`}
                      className="inline-block text-sm font-medium text-primary hover:underline"
                    >
                      + Log progress for this line item
                    </Link>
                  )}
                </CardContent>
              </Card>
            );
          })}
          {milestones.length === 0 &&
            (editable ? (
              <Card className="border-dashed py-6">
                <CardContent className="space-y-3 px-4 text-center">
                  <p className="text-sm text-muted-foreground">
                    No line items yet. Add what the MoU promises (numbers to reach and deliverables to finish), so the
                    Operations team can log progress against them.
                  </p>
                  <AddLineItemDialog {...itemDialogProps} variant="default" />
                </CardContent>
              </Card>
            ) : (
              <p className="text-sm text-muted-foreground">No line items yet.</p>
            ))}
        </div>

        <div className="space-y-3">
          <h2 className="text-lg font-semibold">Donor editions</h2>
          <Card className="py-4">
            <CardContent className="space-y-2 px-4">
              {(editions ?? []).map((e) => (
                <Link key={e.id} href={`/reports/${e.id}`} className="flex items-center justify-between rounded-md border p-2 text-sm hover:bg-accent">
                  <span>
                    {e.period_label} · Edition {String(e.revision).padStart(2, "0")}
                  </span>
                  <span className="text-xs text-muted-foreground">{formatDate(e.issued_at)}</span>
                </Link>
              ))}
              {(editions ?? []).length === 0 && (
                <p className="text-sm text-muted-foreground">No editions issued yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </section>

      {!project.is_reference && isInternal && (
        <ProjectFinance
          projectId={id}
          budget={project.budget_inr}
          commitments={commitments}
          donations={donations}
          expenses={expenses}
          names={nameOf}
          canRecordDonation={isStaff}
          canRecordExpense={isInternal}
        />
      )}
      {!project.is_reference && !isInternal && role === "donor_reader" && (
        <DonorContribution
          commitments={commitments}
          donations={donations}
          expenses={expenses}
          budget={project.budget_inr}
          projectSpend={donorProjectSpend?.get(id) ?? (donorProjectSpend ? [] : null)}
        />
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Updates and figures</h2>
        <div className="space-y-2">
          {updates.map((u) => (
            <Card key={u.id} className="gap-2 py-3">
              <CardContent className="space-y-1.5 px-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm">
                    <span className="font-semibold tabular-nums">
                      {u.value_form === "exact"
                        ? `${formatNumber(u.metric_value)} ${u.milestones.metrics?.unit ?? ""}`
                        : `“${u.reported_text}”`}
                    </span>{" "}
                    <span className="text-muted-foreground">· {u.milestones.title}</span>
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{ORIGIN_LABEL[u.origin]}</span>
                    {u.origin === "live_entry" && <UpdateStateBadge status={u.status} />}
                  </div>
                </div>
                {u.note && <p className="text-sm text-muted-foreground">{u.note}</p>}
                {u.status === "rejected" && u.review_note && (
                  <p className="rounded-md border border-status-delayed/30 bg-status-delayed/5 p-2 text-sm">
                    Returned: {u.review_note}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  {u.origin === "live_entry" && (
                    <ol className="flex flex-wrap items-center gap-1" aria-label="Who did what">
                      <li>
                        Submitted by {nameOf.get(u.submitted_by ?? "") ?? "Team member"} · {formatDateTime(u.created_at)}
                      </li>
                      <li aria-hidden>→</li>
                      <li className={u.status === "pending" ? "text-status-at-risk" : undefined}>
                        {u.status === "pending"
                          ? "Waiting for Partnerships review"
                          : `${u.status === "approved" ? "Approved" : "Returned"} by ${nameOf.get(u.reviewed_by ?? "") ?? "Partnerships"} · ${formatDateTime(u.reviewed_at)}`}
                      </li>
                    </ol>
                  )}
                  <SourceLink source={u.sources} locator={u.locator} />
                  {u.evidence.map((e) =>
                    signed.get(e.storage_path) ? (
                      <a
                        key={e.id}
                        href={signed.get(e.storage_path)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 hover:bg-accent"
                      >
                        <Paperclip className="size-3" aria-hidden />
                        {e.mime_type === "application/pdf" ? "PDF evidence" : "Photo evidence"}
                      </a>
                    ) : null,
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
          {updates.length === 0 && <p className="text-sm text-muted-foreground">No updates yet.</p>}
        </div>
      </section>
    </>
  );
}

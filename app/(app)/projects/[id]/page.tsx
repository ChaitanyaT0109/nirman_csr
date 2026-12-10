import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, FileText, Hourglass, Mail, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProjectStatusBadge, ReferenceBadge, StatusBadge } from "@/components/status-badge";
import { DonorContribution, ProjectFinance, type BudgetChange } from "@/components/project-finance";
import { AlertStakeholdersDialog } from "@/components/finance-forms";
import { BudgetChangeDialog, DecideChangeDialog, LogEntryDialog, SetStatusDialog, WithdrawChangeButton } from "@/components/workflow-dialogs";
import { ProjectTabNav, type ProjectTab } from "@/components/project/tab-nav";
import { OverviewTab } from "@/components/project/overview-tab";
import { ItemsTab } from "@/components/project/items-tab";
import { LogTab } from "@/components/project/log-tab";
import { HistoryTab } from "@/components/project/history-tab";
import { DownloadButton } from "@/components/download-button";
import { PROJECT_FIELDS, placeOf, type ProjectInfo } from "@/components/project/types";
import { namesFor, projectSpending } from "@/lib/queries";
import { formatDate, formatINR } from "@/lib/format";
import { mailtoLink } from "@/lib/file-type";
import { budgetEmail } from "@/lib/workflow";
import type { CommitmentRow, DonationRow, ExpenseRow } from "@/lib/finance";
import { total } from "@/lib/finance";
import type { ProjectStatus } from "@/lib/validation";
import { getSession } from "@/lib/session";
import { normaliseMilestone, projectHealth } from "@/lib/status";

type Search = Promise<{ tab?: string; view?: string; fy?: string; show?: string }>;

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Search }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { supabase, ctx } = await getSession();

  const { data: projectData } = await supabase.from("projects").select(PROJECT_FIELDS).eq("id", id).maybeSingle();
  if (!projectData) notFound();
  const project = projectData as unknown as ProjectInfo;

  const role = ctx.roles[id];
  const isOps = role === "operations" || ctx.isAdmin;
  const isStaff = role === "partnerships" || ctx.isAdmin;
  const isInternal = isStaff || role === "operations";
  const isDonor = !isInternal && role === "donor_reader";
  const canSeeMoney = !project.is_reference && (isInternal || isDonor);
  const editable = isStaff && !project.is_reference;

  const tabs: ProjectTab[] = ["overview", "items"];
  if (canSeeMoney) tabs.push("money");
  if (isInternal && !project.is_reference) tabs.push("log");
  if (isStaff && !project.is_reference) tabs.push("history");
  const asked = sp.tab === "line-items" ? "items" : sp.tab ?? ""; // older notification links
  const tab: ProjectTab = (tabs as string[]).includes(asked) ? (asked as ProjectTab) : "overview";

  const [{ data: msData }, { data: linkData }, { data: teamData }, { data: donationData }, { data: expenseData }] = await Promise.all([
    supabase.from("milestone_status").select("*").eq("project_id", id),
    supabase
      .from("project_donors")
      .select("project_id, donor_id, committed_inr, commitment_ends_on, is_lead, donors(name, funding_type)")
      .eq("project_id", id),
    isInternal
      ? supabase.from("project_members").select("user_id, role").eq("project_id", id).in("role", ["partnerships", "operations"])
      : Promise.resolve({ data: [] as { user_id: string; role: string }[] }),
    canSeeMoney && (tab === "money" || tab === "overview")
      ? supabase
          .from("donations")
          .select("id, project_id, donor_id, amount_inr, received_on, reference, note, recorded_by")
          .eq("project_id", id)
          .order("received_on", { ascending: false })
      : Promise.resolve({ data: [] }),
    canSeeMoney && (tab === "money" || tab === "overview")
      ? supabase
          .from("expenses")
          .select("id, project_id, category, amount_inr, spent_on, description, donor_id, recorded_by")
          .eq("project_id", id)
          .order("spent_on", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);

  const milestones = (msData ?? []).map(normaliseMilestone);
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
  const team = (teamData ?? []) as { user_id: string; role: string }[];
  const donorNames = commitments.map((c) => c.donor_name);
  const place = placeOf(project);
  const live = project.status !== "completed" && project.status !== "cancelled";

  // Donors see total project spending through a summary function (other funders' entries stay private)
  const donorSpend = isDonor && canSeeMoney ? await projectSpending(supabase, [id]) : null;
  const spent = !canSeeMoney
    ? null
    : isDonor
      ? donorSpend
        ? total(donorSpend.get(id) ?? [], (r) => r.amount_inr)
        : null
      : total(expenses, (e) => e.amount_inr);

  let body: React.ReactNode = null;
  if (tab === "overview") {
    const names = await namesFor(supabase, [...team.map((m) => m.user_id), project.rag_set_by]);
    const teamNames = (r: string) => team.filter((m) => m.role === r).map((m) => names.get(m.user_id) ?? "Team member");
    body = (
      <OverviewTab
        supabase={supabase}
        project={project}
        milestones={milestones}
        donorNames={donorNames}
        team={isInternal ? { partnerships: teamNames("partnerships"), operations: teamNames("operations") } : null}
        names={names}
        spent={spent}
        canSeeMoney={canSeeMoney}
        statusAction={editable && live ? <SetStatusDialog projectId={id} rag={project.rag} reason={project.rag_reason} /> : undefined}
      />
    );
  } else if (tab === "items") {
    body = (
      <ItemsTab
        supabase={supabase}
        project={project}
        milestones={isInternal ? milestones : milestones.filter((m) => m.is_tracked || m.status === "reference")}
        view={sp.view === "months" ? "months" : "list"}
        fyParam={sp.fy}
        isOps={isOps && live}
        editable={editable}
        userId={ctx.userId}
      />
    );
  } else if (tab === "money") {
    if (isInternal) {
      const { data: changeData } = await supabase
        .from("change_requests")
        .select("id, old_budget_inr, new_budget_inr, reason, status, raised_by, raised_at, decided_by, decided_at, decision_note, decided_via, donor_decided_on, donor_reference")
        .eq("project_id", id)
        .eq("kind", "budget")
        .order("raised_at", { ascending: false });
      const changes = (changeData ?? []) as BudgetChange[];
      const open = changes.find((c) => c.status === "pending");
      const lead = commitments[0]; // lead donor first
      const { data: leadDonor } =
        isStaff && lead
          ? await supabase.from("donors").select("name, contact_email, contact_person").eq("id", lead.donor_id).maybeSingle()
          : { data: null };
      const names = await namesFor(supabase, [
        ...donations.map((d) => d.recorded_by),
        ...expenses.map((e) => e.recorded_by),
        ...changes.flatMap((c) => [c.raised_by, c.decided_by]),
      ]);
      body = (
        <ProjectFinance
          projectId={id}
          budget={project.budget_inr}
          commitments={commitments}
          donations={donations}
          expenses={expenses}
          changes={changes}
          names={names}
          canRecordDonation={isStaff}
          canRecordExpense={isInternal}
          notice={
            isStaff && open && live ? (
              <div className="flex flex-col gap-3 rounded-xl border border-status-at-risk/30 bg-status-at-risk/5 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-status-at-risk/15 text-status-at-risk">
                    <Hourglass className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Budget change waiting for the donor</p>
                    <p className="text-sm text-muted-foreground">
                      From <span className="tabular-nums">{formatINR(open.old_budget_inr)}</span> to{" "}
                      <span className="font-medium text-foreground tabular-nums">{formatINR(open.new_budget_inr)}</span> · asked on{" "}
                      {formatDate(open.raised_at)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 sm:shrink-0 sm:justify-end">
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={mailtoLink({
                        to: leadDonor?.contact_email,
                        ...budgetEmail({
                          projectTitle: project.title,
                          from: open.old_budget_inr,
                          to: open.new_budget_inr,
                          reason: open.reason,
                          donorName: leadDonor?.name ?? null,
                          person: leadDonor?.contact_person ?? null,
                          sender: ctx.fullName,
                        }),
                      })}
                    >
                      <Mail aria-hidden /> Email donor
                    </a>
                  </Button>
                  <WithdrawChangeButton projectId={id} id={open.id} />
                  <DecideChangeDialog
                    projectId={id}
                    request={{
                      id: open.id,
                      kind: "budget",
                      title: project.title,
                      lines: [`Budget changes from ${formatINR(open.old_budget_inr)} to ${formatINR(open.new_budget_inr)}`],
                      reason: open.reason,
                    }}
                  />
                </div>
              </div>
            ) : undefined
          }
          actions={
            isStaff && project.budget_inr != null && live && !open ? (
              <BudgetChangeDialog
                projectId={id}
                budget={Number(project.budget_inr)}
                committed={commitments.reduce((n, c) => n + Number(c.committed_inr ?? 0), 0)}
              />
            ) : undefined
          }
        />
      );
    } else {
      body = (
        <DonorContribution
          commitments={commitments}
          donations={donations}
          expenses={expenses}
          budget={project.budget_inr}
          projectSpend={donorSpend?.get(id) ?? (donorSpend ? [] : null)}
        />
      );
    }
  } else if (tab === "log") {
    const { data: reportList } = await supabase
      .from("donor_reports")
      .select("id, period_label, revision")
      .eq("project_id", id)
      .order("issued_at", { ascending: false })
      .limit(24);
    body = (
      <LogTab
        supabase={supabase}
        projectId={id}
        show={sp.show === "messages" ? "messages" : "all"}
        actions={
          <LogEntryDialog
            projectId={id}
            reports={(reportList ?? []).map((r) => ({ id: r.id, label: r.revision > 1 ? `${r.period_label} (rev ${r.revision})` : r.period_label }))}
          />
        }
      />
    );
  } else if (tab === "history") {
    body = (
      <div className="space-y-3">
        <div className="flex justify-end">
          <DownloadButton href={`/export?type=project&project=${id}`} label="Download audit trail" />
        </div>
        <HistoryTab supabase={supabase} projectId={id} />
      </div>
    );
  }


  return (
    <>
      <header className="space-y-3">
        <Link
          href={ctx.isDonorOnly ? "/dashboard" : "/projects"}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="size-4" aria-hidden /> {ctx.isDonorOnly ? "Your projects" : "Projects"}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight">{project.title}</h1>
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              {project.is_reference ? <ReferenceBadge /> : <StatusBadge status={projectHealth(project)} />}
              {(project.status === "planning" || project.status === "on_hold") && <ProjectStatusBadge status={project.status as ProjectStatus} />}
              <span>{[donorNames.join(", "), place].filter(Boolean).join(" · ")}</span>
            </div>
          </div>
          {!project.is_reference && (
            <div className="flex flex-wrap gap-2">
              {isStaff && (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/projects/${id}/edit`}>
                    <Pencil aria-hidden /> Edit
                  </Link>
                </Button>
              )}
              {isStaff && <AlertStakeholdersDialog projectId={id} />}
              {isStaff && (
                <Button asChild variant="outline" size="sm">
                  <Link href={`/reports/new?project=${id}`}>
                    <FileText aria-hidden /> New report
                  </Link>
                </Button>
              )}
              {isOps && live && (
                <Button asChild size="sm">
                  <Link href={`/updates/new?project=${id}`}>
                    <Plus aria-hidden /> Log update
                  </Link>
                </Button>
              )}
            </div>
          )}
        </div>
      </header>

      <ProjectTabNav projectId={id} tabs={tabs} active={tab} />

      {body}
    </>
  );
}

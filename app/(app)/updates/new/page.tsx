import { notFound, redirect } from "next/navigation";
import { UpdateForm, type MilestoneOption, type ReportedStatus } from "@/components/update-form";
import { getSession, landingPath } from "@/lib/session";
import { formatNumber } from "@/lib/format";
import { normaliseMilestone } from "@/lib/status";
import { aiEnabled } from "@/lib/ai";

export default async function NewUpdatePage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; milestone?: string; revise?: string }>;
}) {
  const { project, milestone, revise } = await searchParams;
  if (!project) notFound();
  const { supabase, ctx } = await getSession();

  if (ctx.roles[project] !== "operations" && !ctx.isAdmin) redirect(ctx.roles[project] ? `/projects/${project}` : landingPath(ctx));

  const [{ data: proj }, { data: ms }, { data: prev }] = await Promise.all([
    supabase.from("projects").select("id, title, is_reference").eq("id", project).maybeSingle(),
    supabase.from("milestone_status").select("*").eq("project_id", project),
    revise
      ? supabase.from("progress_updates").select("metric_value, note, review_note, reported_status").eq("id", revise).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!proj || proj.is_reference) notFound();

  // Only agreed line items take updates (drafts are still waiting for the Ops feasibility check)
  const options: MilestoneOption[] = (ms ?? [])
    .map(normaliseMilestone)
    .filter((m) => m.is_tracked)
    .map((m) => ({
      id: m.milestone_id,
      title: m.title,
      unit: m.metric_unit,
      kind: m.kind,
      summary:
        m.kind === "number" && m.target_value != null
          ? `${formatNumber(m.approved_actual ?? 0)} of ${formatNumber(m.target_value)} ${m.metric_unit} approved so far`
          : m.latest_note
            ? `Last note: ${m.latest_note}`
            : "",
    }));

  return (
    <div className="mx-auto w-full max-w-xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Log update</h1>
        <p className="text-sm text-muted-foreground">{proj.title}</p>
      </div>
      {prev?.review_note && (
        <p className="rounded-md border border-status-delayed/30 bg-status-delayed/5 p-3 text-sm">
          <span className="font-medium">Returned by reviewer:</span> {prev.review_note}
        </p>
      )}
      <UpdateForm
        projectId={project}
        milestones={options}
        defaultMilestoneId={milestone}
        defaultValue={prev?.metric_value != null ? String(prev.metric_value) : ""}
        defaultNote={prev?.note ?? ""}
        defaultStatus={(prev?.reported_status as ReportedStatus | null) ?? ""}
        ai={aiEnabled() && !revise}
      />
    </div>
  );
}

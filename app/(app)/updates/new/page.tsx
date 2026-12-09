import Link from "next/link";
import { notFound } from "next/navigation";
import { UpdateForm, type MilestoneOption } from "@/components/update-form";
import { getSession } from "@/lib/session";
import { formatNumber } from "@/lib/format";
import { normaliseMilestone } from "@/lib/status";

export default async function NewUpdatePage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; milestone?: string; revise?: string }>;
}) {
  const { project, milestone, revise } = await searchParams;
  if (!project) notFound();
  const { supabase, ctx } = await getSession();

  if (ctx.roles[project] !== "operations" && !ctx.isAdmin) {
    return (
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">Log update</h1>
        <p className="text-sm text-muted-foreground">
          Only the project&apos;s Operations Manager can submit progress.{" "}
          <Link href={`/projects/${project}`} className="underline">Back to project</Link>
        </p>
      </div>
    );
  }

  const [{ data: proj }, { data: ms }, { data: prev }] = await Promise.all([
    supabase.from("projects").select("id, title, is_reference").eq("id", project).maybeSingle(),
    supabase.from("milestone_status").select("*").eq("project_id", project),
    revise
      ? supabase.from("progress_updates").select("metric_value, note, review_note").eq("id", revise).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!proj || proj.is_reference) notFound();

  const options: MilestoneOption[] = (ms ?? []).map(normaliseMilestone).map((m) => ({
    id: m.milestone_id,
    title: m.title,
    unit: m.metric_unit,
    summary:
      m.target_value != null
        ? `${formatNumber(m.approved_actual ?? 0)} of ${formatNumber(m.target_value)} ${m.metric_unit} approved so far`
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
      />
    </div>
  );
}

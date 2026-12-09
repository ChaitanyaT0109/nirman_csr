import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface ReturnedUpdate {
  id: string;
  metric_value: string | null;
  note: string | null;
  review_note: string | null;
  created_at: string;
  milestone_id: string;
  milestones: { title: string; project_id: string; projects: { title: string } | null; metrics: { unit: string } | null };
}

/**
 * Rejected updates of mine that I haven't followed up yet.
 * A rejection counts as handled once I submit a newer update on the same milestone.
 */
export async function openReturnedUpdates(supabase: Supabase, userId: string): Promise<ReturnedUpdate[]> {
  const { data } = await supabase
    .from("progress_updates")
    .select(
      "id, metric_value, note, review_note, created_at, milestone_id, status, milestones(title, project_id, projects(title), metrics(unit))",
    )
    .eq("submitted_by", userId)
    .eq("origin", "live_entry")
    .order("created_at", { ascending: false })
    .limit(300);
  const rows = (data ?? []) as unknown as (ReturnedUpdate & { status: string })[];
  return rows.filter(
    (u) =>
      u.status === "rejected" &&
      !rows.some((x) => x.milestone_id === u.milestone_id && x.created_at > u.created_at),
  );
}

/** Display names for a set of user ids (internal users can read profiles; others get their own only). */
export async function namesFor(supabase: Supabase, ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean))) as string[];
  if (!unique.length) return new Map();
  const { data } = await supabase.from("profiles").select("id, full_name").in("id", unique);
  return new Map((data ?? []).map((p) => [p.id as string, (p.full_name as string) ?? "Team member"]));
}

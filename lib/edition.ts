import type { createClient } from "@/lib/supabase/server";
import { normaliseMilestone, sortByRisk, type MilestoneStatus } from "@/lib/status";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export interface EditionSource {
  n: number;
  publisher: string;
  title: string;
  url: string | null;
  locator: string | null;
}

/** Everything a donor edition shows. Stored frozen in donor_reports.frozen_payload. */
export interface EditionPayload {
  version: 1;
  generated_at: string;
  period_label: string;
  intro: string | null;
  issued_by_name: string;
  project: {
    title: string;
    program: string;
    location: string | null;
    start_date: string | null;
    end_date: string | null;
    budget_inr: number | null;
    is_reference: boolean;
  };
  donor: { name: string; funding_type: string; is_lead?: boolean; committed_inr?: number | null; logo_url?: string | null };
  /** The earlier edition (same project, donor and period) that this one replaces, if any. */
  supersedes?: { revision: number; issued_at: string } | null;
  summary: Record<MilestoneStatus, number> & { total: number };
  milestones: {
    title: string;
    metric_name: string;
    unit: string;
    due_date: string | null;
    period_label: string | null;
    scope_label: string | null;
    target_value: number | null;
    target_text: string | null;
    approved_actual: number | null;
    approved_text: string | null;
    progress: number | null;
    status: MilestoneStatus;
    target_source_n: number | null;
  }[];
  highlights: {
    milestone_title: string;
    value_label: string;
    note: string | null;
    date: string;
    source_n: number | null;
  }[];
  /** Photos with recorded consent, from approved updates only. Paths in the private bucket. */
  photos?: { path: string; caption: string; date: string }[];
  sources: EditionSource[];
}

interface SourceRow {
  publisher: string;
  title: string;
  url: string | null;
}

/**
 * Builds an edition from APPROVED data only (pending/rejected never reach a donor).
 * Runs with the caller's session, so RLS decides what can be included.
 */
export async function buildEditionPayload(
  supabase: Supabase,
  projectId: string,
  donorId: string,
  periodLabel: string,
  intro: string | null,
  issuedByName: string,
): Promise<EditionPayload | null> {
  // Only agreed line items go to donors (staff sessions can also see drafts)
  const { data: agreed } = await supabase.from("milestones").select("id").eq("project_id", projectId).not("agreed_at", "is", null);
  const agreedIds = (agreed ?? []).map((m) => m.id as string);
  const [{ data: project }, { data: link }, { data: ms }, { data: msSources }, { data: updates }] = await Promise.all([
    supabase
      .from("projects")
      .select("title, program, location, start_date, end_date, budget_inr, is_reference")
      .eq("id", projectId)
      .maybeSingle(),
    supabase
      .from("project_donors")
      .select("is_lead, committed_inr, donors(name, funding_type)")
      .eq("project_id", projectId)
      .eq("donor_id", donorId)
      .maybeSingle(),
    // Only agreed line items go to donors (staff sessions can also see drafts)
    supabase.from("milestone_status").select("*").eq("project_id", projectId).eq("is_tracked", true),
    supabase.from("milestones").select("id, target_locator, sources(publisher, title, url)").eq("project_id", projectId).not("agreed_at", "is", null),
    supabase
      .from("progress_updates")
      .select("milestone_id, value_form, metric_value, reported_text, reported_status, note, locator, created_at, reviewed_at, sources(publisher, title, url), evidence(storage_path, mime_type, has_consent), milestones!inner(title, scope_label, project_id, agreed_at, metrics(unit))")
      .in("milestone_id", agreedIds)
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  // Each co-funder gets its own edition; the donor must actually fund this project.
  if (!project || !link) return null;

  // Logo is optional (and the column only exists after migration 006): never fail the edition over it.
  const { data: logoRow, error: logoErr } = await supabase.from("donors").select("logo_path").eq("id", donorId).maybeSingle();
  const logoPath = !logoErr ? ((logoRow as { logo_path?: string | null } | null)?.logo_path ?? null) : null;
  const logoUrl = logoPath ? supabase.storage.from("donor-logos").getPublicUrl(logoPath).data.publicUrl : null;

  // Number every distinct source so each figure can point at [n]
  const sources: EditionSource[] = [];
  const sourceN = (s: SourceRow | null, locator: string | null): number | null => {
    if (!s) return null;
    const found = sources.find((x) => x.url === s.url && x.title === s.title && x.locator === locator);
    if (found) return found.n;
    const n = sources.length + 1;
    sources.push({ n, publisher: s.publisher, title: s.title, url: s.url, locator });
    return n;
  };

  const targetSrc = new Map(
    (msSources ?? []).map((m) => [m.id as string, { s: m.sources as unknown as SourceRow | null, loc: m.target_locator as string | null }]),
  );

  const rows = sortByRisk((ms ?? []).map((m) => normaliseMilestone(m as Record<string, unknown>)));
  const milestones = rows.map((m) => {
    const ts = targetSrc.get(m.milestone_id);
    return {
      title: m.title,
      metric_name: m.metric_name,
      unit: m.metric_unit,
      due_date: m.due_date,
      period_label: m.period_label,
      scope_label: m.scope_label,
      target_value: m.target_value,
      target_text: m.target_text,
      approved_actual: m.approved_actual,
      approved_text: m.approved_text,
      progress: m.progress,
      status: m.status,
      target_source_n: ts ? sourceN(ts.s, ts.loc) : null,
    };
  });

  type U = {
    value_form: string; metric_value: string | null; reported_text: string | null; note: string | null;
    locator: string | null; created_at: string; reviewed_at: string | null; sources: SourceRow | null;
    milestones: { title: string; scope_label: string | null; metrics: { unit: string } | null };
    evidence: { storage_path: string; mime_type: string; has_consent: boolean }[] | null;
  };
  const approvedUpdates = (updates ?? []) as unknown as U[];
  const photos = approvedUpdates
    .flatMap((u) =>
      (u.evidence ?? [])
        .filter((e) => e.has_consent && e.mime_type.startsWith("image/"))
        .map((e) => ({
          path: e.storage_path,
          caption: [u.milestones.title, u.milestones.scope_label].filter(Boolean).join(" · "),
          date: u.reviewed_at ?? u.created_at,
        })),
    )
    .slice(0, 6);
  const highlights = approvedUpdates.slice(0, 8).map((u) => ({
    milestone_title: u.milestones.title,
    value_label:
      u.value_form === "exact"
        ? `${Number(u.metric_value).toLocaleString("en-IN")} ${u.milestones.metrics?.unit ?? ""}`.trim()
        : `“${u.reported_text}”`,
    note: u.note,
    date: u.reviewed_at ?? u.created_at,
    source_n: sourceN(u.sources, u.locator),
  }));

  const summary = { total: rows.length, on_track: 0, at_risk: 0, delayed: 0, complete: 0, draft: 0, reference: 0, no_data: 0 };
  for (const r of rows) summary[r.status] += 1;

  const donor = link.donors as unknown as { name: string; funding_type: string } | null;
  return {
    version: 1,
    generated_at: new Date().toISOString(),
    period_label: periodLabel,
    intro,
    issued_by_name: issuedByName,
    project: {
      title: project.title,
      program: project.program,
      location: project.location,
      start_date: project.start_date,
      end_date: project.end_date,
      budget_inr: project.budget_inr == null ? null : Number(project.budget_inr),
      is_reference: project.is_reference,
    },
    donor: { name: donor?.name ?? "Donor", funding_type: donor?.funding_type ?? "domestic", is_lead: link.is_lead,
      committed_inr: link.committed_inr == null ? null : Number(link.committed_inr),
      logo_url: logoUrl,
    },
    photos,
    supersedes: null,
    summary,
    milestones,
    highlights,
    sources,
  };
}

export function defaultPeriodLabel() {
  return new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
}

/**
 * Short-lived links for an edition's photos, made with the VIEWER's session: a donor can only
 * open photos that have consent and belong to approved updates (storage policy, migration 006).
 * A photo whose consent was withdrawn later simply stops loading.
 */
export async function signEditionPhotos(supabase: Supabase, payload: EditionPayload): Promise<Record<string, string>> {
  const paths = (payload.photos ?? []).map((p) => p.path);
  if (!paths.length) return {};
  const { data } = await supabase.storage.from("evidence").createSignedUrls(paths, 3600);
  const out: Record<string, string> = {};
  for (const s of (data ?? []) as { path: string | null; signedUrl: string | null; error: string | null }[]) {
    if (s.path && s.signedUrl && !s.error) out[s.path] = s.signedUrl;
  }
  return out;
}

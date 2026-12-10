import type { createClient } from "@/lib/supabase/server";

export type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The project fields the project page and its tabs use. */
export interface ProjectInfo {
  id: string;
  title: string;
  program: string;
  location: string | null;
  district: string | null;
  state: string | null;
  vertical: string | null;
  project_type: string | null;
  beneficiaries: number | null;
  started_fy: string | null;
  budget_inr: number | string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  is_reference: boolean;
  notes: string | null;
  rag: string | null;
  rag_reason: string | null;
  rag_set_at: string | null;
  rag_set_by: string | null;
}

export const PROJECT_FIELDS =
  "id, title, program, location, district, state, vertical, project_type, beneficiaries, started_fy, budget_inr, start_date, end_date, status, is_reference, notes, rag, rag_reason, rag_set_at, rag_set_by";

export function placeOf(p: Pick<ProjectInfo, "district" | "location" | "state">) {
  return [p.district ?? p.location, p.state].filter(Boolean).join(", ");
}

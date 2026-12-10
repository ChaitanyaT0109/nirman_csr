/**
 * Adds the round-2 demo moments to the existing demo projects (no reset, nothing deleted):
 *   - Red / Amber / Green with reasons, district/state, beneficiaries, type, started FY
 *   - Digital Labs & Coding: deliverable line items from nirmaan.org with monthly status notes
 *   - PwD Skilling: draft line items sent to Ops for a feasibility check
 *   - Village Adoption: Ops proposed a new due date (waiting for Partnerships)
 *   - Digital Classrooms: budget over-run, revision emailed to the donor (waiting for their reply)
 *   - Coding for Girls: completed, so archived
 *   - Three planned expansions, part-funded, open to co-funders (donor "Funding" page)
 *
 *   npm run seed:workflow
 *
 * Workflow steps run as the real personas (one-time sign-in links, no passwords) through the same
 * database functions the app uses, so notifications, the project log and history are genuine.
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

config({ path: ".env.local", quiet: true });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};
const monthOf = (offset: number) => `${day(offset).slice(0, 7)}-01`;
const at = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString();

async function as(key: string): Promise<SupabaseClient> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: `${key}@demo.nirmaan.test` });
  if (error) throw new Error(`link for ${key}: ${error.message}`);
  const client = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: e2 } = await client.auth.verifyOtp({ type: "magiclink", token_hash: data.properties.hashed_token });
  if (e2) throw new Error(`sign-in ${key}: ${e2.message}`);
  return client;
}
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as NonNullable<T>;
};

async function main() {
  const projects = must(await admin.from("projects").select("id, title, budget_inr").eq("is_reference", false), "projects");
  const byTitle = (prefix: string) => {
    const p = projects.find((x) => (x.title as string).startsWith(prefix));
    if (!p) throw new Error(`Demo project not found: ${prefix} (run npm run seed first)`);
    return p as { id: string; title: string; budget_inr: number | null };
  };
  const labs = byTitle("Digital Labs & Coding"), classrooms = byTitle("Digital Classrooms"), village = byTitle("Village Adoption"),
    pwd = byTitle("PwD Skilling"), girls = byTitle("Coding for Girls"), youth = byTitle("Youth Skilling"), lake = byTitle("Lake Restoration - Phase 1"),
    women = byTitle("Women in Tech Fellowship");

  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const uid = (k: string) => users!.users.find((u) => u.email === `${k}@demo.nirmaan.test`)!.id;
  await addFundingProjects(uid);

  const { count } = await admin.from("change_requests").select("id", { count: "exact", head: true }).eq("project_id", classrooms.id);
  if ((count ?? 0) > 0) {
    console.log("Workflow demo moments are already in place.");
    return;
  }

  // 1. Facts + RAG -------------------------------------------------------------------------------
  const facts: [typeof labs, Record<string, unknown>][] = [
    [youth, { district: "Hyderabad", state: "Telangana", beneficiaries: 240, project_type: "renewal", started_fy: "FY 2025-26", rag: "green" }],
    [classrooms, { district: "Ranga Reddy", state: "Telangana", beneficiaries: 3000, project_type: "multi_year", started_fy: "FY 2025-26", rag: "red",
      rag_reason: "Labs live in 6 of 10 schools. The vendor delayed hardware for the last 4, and prices have gone up." }],
    [lake, { district: "Hyderabad", state: "Telangana", beneficiaries: 5000, project_type: "new", started_fy: "FY 2026-27", rag: "green" }],
    [labs, { district: "Visakhapatnam", state: "Andhra Pradesh", beneficiaries: 400, project_type: "new", started_fy: "FY 2026-27", rag: "amber",
      rag_reason: "Midline assessment slipped by two weeks; coding cohort smaller than planned." }],
    [women, { district: "Hyderabad", state: "Telangana", beneficiaries: 200, project_type: "new", started_fy: "FY 2026-27", rag: "green" }],
    [village, { district: "Adilabad", state: "Telangana", beneficiaries: 700, project_type: "multi_year", started_fy: "FY 2025-26", rag: "amber",
      rag_reason: "Community infrastructure is behind plan (4 of 12 items) after the monsoon." }],
    [pwd, { district: "Pune", state: "Maharashtra", beneficiaries: 150, project_type: "new", started_fy: "FY 2026-27", rag: "green" }],
    [girls, { district: "Bengaluru Urban", state: "Karnataka", beneficiaries: 500, project_type: "renewal", started_fy: "FY 2025-26" }],
  ];
  for (const [p, f] of facts) must(await admin.from("projects").update(f).eq("id", p.id).select("id"), `facts ${p.title}`);

  // 2. Digital Labs: deliverables from the programme page, with monthly status notes ---------------
  const [metric] = must(await admin.from("metrics").insert({ project_id: labs.id, name: "Deliverable", unit: "done" }).select("id"), "metric");
  const items = [
    { title: "Lab set up: 20 computers, projector and furniture", start: -95, due: -60, notes: [[-80, "Vendor finalised; delivery booked.", "on_track"], [-62, "Lab handed over to the school.", "completed"]] },
    { title: "Coding curriculum built into the school timetable", start: -85, due: -50, notes: [[-70, "Two periods a week agreed with the headmistress.", "on_track"], [-52, "Timetable live for classes 6–9.", "completed"]] },
    { title: "Two trained instructors in place", start: -90, due: -55, notes: [[-58, "Both instructors joined after training.", "completed"]] },
    { title: "Project-based learning: 40 student projects", start: -45, due: 60, notes: [[-30, "Teams formed; 18 projects started.", "on_track"], [-3, "26 projects in progress, 9 demo-ready.", "on_track"]] },
    { title: "Term assessments (baseline and midline)", start: -60, due: -5, notes: [[-40, "Baseline done for 380 students.", "on_track"], [-4, "Midline moved to next week (exam clash).", "delayed"]] },
    { title: "Inter-school coding competition and exposure visit", start: 30, due: 75, notes: [] },
  ] as const;
  const ms = must(await admin.from("milestones").insert(items.map((it) => ({
    project_id: labs.id, title: it.title, metric_id: metric.id, kind: "deliverable", start_date: day(it.start), due_date: day(it.due),
    review_state: "agreed", agreed_at: at(-100), period_label: "FY 2026-27",
  }))).select("id"), "labs items");
  const ups = items.flatMap((it, i) => it.notes.map(([offset, note, status]) => ({
    milestone_id: ms[i].id, origin: "live_entry", value_form: "status", reported_status: status, note, period_month: monthOf(offset),
    submitted_by: uid("ops1"), status: "approved", reviewed_by: uid("pship1"), reviewed_at: at(offset + 1), created_at: at(offset),
  })));
  must(await admin.from("progress_updates").insert(ups).select("id"), "labs updates");

  // 3. PwD Skilling: Partnerships drafts line items and sends them to Ops ---------------------------
  const priya = await as("pship1");
  const [pm] = must(await admin.from("metrics").insert({ project_id: pwd.id, name: "Deliverable", unit: "done" }).select("id"), "pwd metric");
  must(await priya.from("milestones").insert([
    { project_id: pwd.id, title: "Accessible training centre: ramps, washroom and screen readers", metric_id: pm.id, kind: "deliverable", start_date: day(5), due_date: day(50) },
    { project_id: pwd.id, title: "Five employer partnerships signed", metric_id: pm.id, kind: "deliverable", start_date: day(10), due_date: day(90) },
    { project_id: pwd.id, title: "Sign-language interpreter for every batch", metric_id: pm.id, kind: "deliverable", start_date: day(5), due_date: day(30) },
  ]).select("id"), "pwd drafts");
  must(await priya.rpc("request_feasibility_review", { p_project: pwd.id }), "feasibility request");

  // 4. Village Adoption: Ops proposes a new due date ------------------------------------------------
  const arjun = await as("ops3");
  const infra = must(await admin.from("milestones").select("id, due_date").eq("project_id", village.id).ilike("title", "%infrastructure%").single(), "village item");
  must(await arjun.rpc("propose_line_item_change", {
    p_milestone: infra.id, p_start: null, p_due: day(165), p_target: null,
    p_reason: "Monsoon stopped civil work for six weeks; the contractor restarts in January.",
  }), "propose change");

  // 5. Digital Classrooms: budget over-run, emailed to the donor ------------------------------------
  const newBudget = Math.round(((classrooms.budget_inr ?? 5_500_000) * 1.13) / 10_000) * 10_000;
  must(await priya.rpc("request_budget_revision", {
    p_project: classrooms.id, p_new: newBudget,
    p_reason: "Hardware prices rose about 12% since the MoU. The last four labs need the extra amount.",
  }), "budget request");
  must(await priya.from("project_log").insert({
    project_id: classrooms.id, source: "manual", kind: "email_out", occurred_on: day(-1), created_by: uid("pship1"),
    summary: "Emailed Acme Tech Foundation the budget revision request",
    body: "Sent the revised budget with the vendor's new quotes. Asked for a decision by the end of the month.",
  }).select("id"), "log email");
  must(await priya.from("project_log").insert({
    project_id: labs.id, source: "manual", kind: "donor_ack", occurred_on: day(-6), created_by: uid("pship1"),
    summary: "Northwind acknowledged the November report", body: "Asked to see the student projects at the January visit.",
  }).select("id"), "log ack");

  // 6. Coding for Girls: completed, so archived -------------------------------------------------------
  must(await admin.from("projects").update({ status: "completed" }).eq("id", girls.id).select("id"), "archive");

  console.log("Added: RAG + facts on 8 projects, 6 Digital Labs deliverables with notes, a feasibility check (PwD),");
  console.log("a proposed date change (Village Adoption), a budget revision awaiting the donor (Digital Classrooms),");
  console.log("an archived project (Coding for Girls) and 3 projects open to new funding.");
}

/** Planned expansions with a lead donor's partial commitment: what the donor "Funding" page lists. */
async function addFundingProjects(uid: (k: string) => string) {
  const donors = must(await admin.from("donors").select("id, name"), "donors");
  const donor = (name: string) => donors.find((d) => d.name === name)!.id as string;
  const planned = [
    { title: "Digital Labs & Coding - 5 more schools, Visakhapatnam", program: "Digital Labs & Coding", vertical: "holistic_education", lead: "Northwind Bank CSR", committed: 1_500_000, budget: 4_000_000,
      district: "Visakhapatnam", state: "Andhra Pradesh", beneficiaries: 1800, start: 60, end: 425, ops: "ops1" },
    { title: "Women in Fintech - Warangal", program: "Women in Fintech", vertical: "economic_empowerment", lead: "Sunrise Pharma Trust", committed: 1_000_000, budget: 2_800_000,
      district: "Warangal", state: "Telangana", beneficiaries: 250, start: 45, end: 410, ops: "ops2" },
    { title: "Lake Restoration - Phase 2, Ameenpur", program: "Lake Cleaning & Restoration", vertical: "environment_sustainability", lead: "Bluefield Software CSR", committed: 500_000, budget: 2_000_000,
      district: "Sangareddy", state: "Telangana", beneficiaries: 6000, start: 90, end: 330, ops: "ops3" },
  ];
  const { data: existing } = await admin.from("projects").select("title").in("title", planned.map((x) => x.title));
  const have = new Set((existing ?? []).map((x) => x.title));
  for (const x of planned.filter((x) => !have.has(x.title))) {
    const [proj] = must(await admin.from("projects").insert({
      donor_id: donor(x.lead), program: x.program, title: x.title, vertical: x.vertical, status: "planning", budget_inr: x.budget,
      start_date: day(x.start), end_date: day(x.end), district: x.district, state: x.state, location: `${x.district}, ${x.state}`,
      beneficiaries: x.beneficiaries, project_type: "new", started_fy: "FY 2026-27", seeking_funding: true,
    }).select("id"), `planned ${x.title}`);
    must(await admin.from("project_donors").update({ committed_inr: x.committed, commitment_ends_on: day(x.end) })
      .eq("project_id", proj.id).eq("donor_id", donor(x.lead)).select("project_id"), "commitment");
    must(await admin.from("project_members").insert([
      { project_id: proj.id, user_id: uid("pship1"), role: "partnerships" },
      { project_id: proj.id, user_id: uid(x.ops), role: "operations" },
    ]).select("project_id"), "members");
    console.log(`Added planned project open to funding: ${x.title}`);
  }
  // The live demo projects are fully funded: they are not open to new funding
  await admin.from("projects").update({ seeking_funding: false }).eq("status", "active").eq("seeking_funding", true);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

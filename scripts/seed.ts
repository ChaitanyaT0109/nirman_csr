/**
 * Demo data for the Nirmaan CSR Tracker.
 *
 *   npm run seed            -> seeds an EMPTY database
 *   npm run seed -- --reset -> wipes demo data first (use a dedicated hackathon project only!)
 *
 * Needs in .env.local: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DEMO_PASSWORD.
 *
 * Two kinds of data:
 *  1. PUBLISHED REFERENCE — real, cited public figures (teammate's verified dataset,
 *     data/published_reference.json), incl. the Lloyds × Nirmaan Tolichowki centre.
 *     Read-only projects; every figure keeps its source + page ("Follow this figure").
 *  2. LIVE DEMO — fictional donors/projects/people used to show the workflow
 *     (submit → approve → status → donor edition). No personal data, no Aadhaar.
 * Dates are relative to today so the demo always shows delayed / at-risk / pending cases.
 */
import { readFileSync } from "node:fs";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { seedFinance } from "./seed-finance";

config({ path: ".env.local" });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const demoPassword = process.env.DEMO_PASSWORD;
const DEMO_DOMAIN = "demo.nirmaan.test";
const reset = process.argv.includes("--reset");

if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}
if (!demoPassword || demoPassword.length < 12) {
  console.error("Set DEMO_PASSWORD (12+ characters) in .env.local. It is used for all demo users.");
  process.exit(1);
}

// Service-role client bypasses RLS. Script use ONLY — never ship this key to the browser.
const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

type Row = Record<string, unknown>;

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};
const daysAgoTs = (offset: number) => new Date(Date.now() - offset * 86_400_000).toISOString();

async function insert(table: string, rows: Row[]): Promise<(Row & { id: string })[]> {
  const { data, error } = await db.from(table).insert(rows as never).select();
  if (error) throw new Error(`${table}: ${error.message}`);
  return data as (Row & { id: string })[];
}

async function wipe() {
  console.log("Reset: deleting donors (cascades), sources and demo users…");
  for (const table of ["donors", "sources"]) {
    const { error } = await db.from(table).delete().not("id", "is", null);
    if (error) throw new Error(`wipe ${table}: ${error.message}`);
  }
  const { data, error } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  for (const u of data.users.filter((u) => u.email?.endsWith(`@${DEMO_DOMAIN}`))) {
    await db.auth.admin.deleteUser(u.id);
  }
}

// ------------------------------------------------------------------ types for the JSON
interface RefProject { id: string; name: string; partners: string[]; location: string | null; portfolio: string; notes: string | null }
interface RefSource { id: string; publisher: string; title: string; type: string; url: string }
interface RefObservation {
  id: string; project_id: string; scope: string | null; reporting_period: string | null;
  metric: string; unit: string; target: number | null; actual: number | null;
  reported_text: string | null; source_id: string; source_locator: string | null; notes: string | null;
}
interface RefDataset { projects: RefProject[]; sources: RefSource[]; observations: RefObservation[] }

// Teammate's schema notes: "wit-plan is a qualified target, lloyds-graduation a qualified actual".
const QUALIFIED_TARGET_IDS = new Set(["wit-plan"]);

async function main() {
  const { count } = await db.from("donors").select("*", { count: "exact", head: true });
  if ((count ?? 0) > 0 && !reset) {
    console.error("Database already has data. Re-run with `npm run seed -- --reset` to wipe and reseed.");
    process.exit(1);
  }
  if (reset) await wipe();

  // ---------------------------------------------------------------- users
  const people = [
    { key: "admin", name: "Asha (Admin)", admin: true },
    { key: "pship1", name: "Priya (Partnerships)", admin: false },
    { key: "pship2", name: "Rahul (Partnerships)", admin: false },
    { key: "ops1", name: "Kiran (Ops Manager)", admin: false },
    { key: "ops2", name: "Meena (Ops Manager)", admin: false },
    { key: "ops3", name: "Arjun (Ops Manager)", admin: false },
    { key: "donor", name: "Northwind Bank CSR (Donor)", admin: false },
  ];
  const uid: Record<string, string> = {};
  for (const p of people) {
    const { data, error } = await db.auth.admin.createUser({
      email: `${p.key}@${DEMO_DOMAIN}`,
      password: demoPassword,
      email_confirm: true,
      app_metadata: { is_admin: p.admin }, // not user-editable
      user_metadata: { full_name: p.name },
    });
    if (error) throw new Error(`createUser ${p.key}: ${error.message}`);
    uid[p.key] = data.user.id;
  }

  // =============================================== 1. PUBLISHED REFERENCE DATA
  const ref = JSON.parse(readFileSync("data/published_reference.json", "utf8")) as RefDataset;

  const sources = await insert("sources", ref.sources.map((s) => ({
    publisher: s.publisher, title: s.title, type: s.type, url: s.url,
  })));
  const sourceId: Record<string, string> = {};
  ref.sources.forEach((s, i) => (sourceId[s.id] = sources[i].id));

  const refProjects = ref.projects.filter((p) => p.portfolio === "nirmaan"); // skip external benchmark
  const refProjectId: Record<string, string> = {};
  for (const p of refProjects) {
    const donorName = p.partners.join(", ");
    const [donor] = await insert("donors", [{ name: donorName, funding_type: "domestic" }]);
    const [project] = await insert("projects", [{
      donor_id: donor.id, program: "Published reference", title: p.name,
      location: p.location, is_reference: true, notes: p.notes,
    }]);
    refProjectId[p.id] = project.id;
    await insert("project_members", [
      { project_id: project.id, user_id: uid.pship1, role: "partnerships" },
      { project_id: project.id, user_id: uid.pship2, role: "partnerships" },
    ]);
  }

  const metricKey: Record<string, string> = {};
  for (const o of ref.observations.filter((o) => refProjectId[o.project_id])) {
    const projectId = refProjectId[o.project_id];
    const mk = `${projectId}|${o.metric}|${o.unit}`;
    if (!metricKey[mk]) {
      const [metric] = await insert("metrics", [{ project_id: projectId, name: o.metric, unit: o.unit }]);
      metricKey[mk] = metric.id;
    }
    const qualifiedTarget = QUALIFIED_TARGET_IDS.has(o.id) ? o.reported_text : null;
    const hasTarget = o.target != null || qualifiedTarget != null;
    const [milestone] = await insert("milestones", [{
      project_id: projectId,
      title: o.scope ? `${o.metric} — ${o.scope}` : o.metric,
      metric_id: metricKey[mk],
      target_value: o.target,
      target_text: qualifiedTarget,
      target_source_id: hasTarget ? sourceId[o.source_id] : null,
      target_locator: hasTarget ? o.source_locator : null,
      scope_label: o.scope,
      period_label: o.reporting_period,
    }]);

    const common = {
      milestone_id: milestone.id, origin: "public_import", status: "approved",
      source_id: sourceId[o.source_id], locator: o.source_locator, note: o.notes,
      submitted_by: null, created_at: daysAgoTs(30),
    };
    if (o.actual != null) {
      await insert("progress_updates", [{ ...common, value_form: "exact", metric_value: o.actual }]);
    } else if (o.reported_text && !qualifiedTarget) {
      await insert("progress_updates", [{ ...common, value_form: "qualified", reported_text: o.reported_text }]);
    }
  }

  // ===================================================== 2. LIVE DEMO DATA
  const donors = await insert("donors", [
    { name: "Northwind Bank CSR", funding_type: "domestic", contact_email: "csr@northwind.example" },
    { name: "Acme Tech Foundation", funding_type: "foreign_fcra", contact_email: "grants@acme.example" },
    { name: "Bluefield Software CSR", funding_type: "domestic", contact_email: "csr@bluefield.example" },
    { name: "Sunrise Pharma Trust", funding_type: "domestic", contact_email: "trust@sunrise.example" },
    { name: "Riverstone Analytics CSR", funding_type: "domestic", contact_email: "csr@riverstone.example" },
  ]);
  const [northwind, acme, bluefield, sunrise, riverstone] = donors;
  await db.from("profiles").update({ donor_id: northwind.id }).eq("id", uid.donor);

  const projects = await insert("projects", [
    { donor_id: northwind.id, program: "Youth Employment", title: "Youth Skilling & Placement — Gachibowli", location: "Hyderabad, Telangana", budget_inr: 4000000, start_date: day(-120), end_date: day(240) },
    { donor_id: acme.id, program: "School Transformation", title: "Digital Classrooms — Ranga Reddy Schools", location: "Ranga Reddy, Telangana", budget_inr: 5500000, start_date: day(-200), end_date: day(165) },
    { donor_id: bluefield.id, program: "Environment", title: "Lake Restoration — Phase 1", location: "Hyderabad, Telangana", budget_inr: 1800000, start_date: day(-60), end_date: day(120) },
    { donor_id: northwind.id, program: "Education", title: "Digital Labs & Coding — Visakhapatnam", location: "Visakhapatnam, Andhra Pradesh", budget_inr: 2500000, start_date: day(-90), end_date: day(180) },
    { donor_id: sunrise.id, program: "Economic Empowerment", title: "Women in Tech Fellowship", location: "Hyderabad, Telangana", budget_inr: 3000000, start_date: day(-45), end_date: day(180) },
    { donor_id: riverstone.id, program: "Rural Development", title: "Village Adoption — Adilabad Cluster", location: "Adilabad, Telangana", budget_inr: 6000000, start_date: day(-150), end_date: day(215) },
    { donor_id: acme.id, program: "Economic Empowerment", title: "PwD Skilling Programme", location: "Pune, Maharashtra", budget_inr: 2200000, start_date: day(-20), end_date: day(300) },
    { donor_id: bluefield.id, program: "Education", title: "Coding for Girls — Cohort 3", location: "Bengaluru, Karnataka", budget_inr: 1500000, start_date: day(-300), end_date: day(-5) },
  ]);
  const [pYouth, pSchool, pLake, pLabs, pWomen, pVillage, pPwd, pGirls] = projects;

  // Per-project roles
  const opsOf: Record<string, string> = {
    [pYouth.id]: "ops1", [pLabs.id]: "ops1",
    [pSchool.id]: "ops2", [pWomen.id]: "ops2", [pPwd.id]: "ops2",
    [pLake.id]: "ops3", [pVillage.id]: "ops3", [pGirls.id]: "ops3",
  };
  const members: Row[] = [];
  for (const p of projects) {
    members.push({ project_id: p.id, user_id: uid.pship1, role: "partnerships" });
    members.push({ project_id: p.id, user_id: uid[opsOf[p.id]], role: "operations" });
  }
  // Rahul is Partnerships on two projects and Ops on another: per-project roles in action
  members.push({ project_id: pLake.id, user_id: uid.pship2, role: "partnerships" });
  members.push({ project_id: pVillage.id, user_id: uid.pship2, role: "partnerships" });
  members.push({ project_id: pGirls.id, user_id: uid.pship2, role: "operations" });
  // The donor account needs no rows here: the database gives it read-only access to every
  // project Northwind funds (lead or co-funder) automatically (migration 003).
  await insert("project_members", members);

  const metrics = await insert("metrics", [
    { project_id: pYouth.id, name: "Youth trained", unit: "people" },                    // 0
    { project_id: pYouth.id, name: "Youth placed", unit: "people" },                     // 1
    { project_id: pSchool.id, name: "Schools with digital labs", unit: "schools" },      // 2
    { project_id: pSchool.id, name: "Students reached", unit: "students" },              // 3
    { project_id: pLake.id, name: "Waste removed", unit: "kg" },                         // 4
    { project_id: pLabs.id, name: "Students trained in coding", unit: "students" },      // 5
    { project_id: pWomen.id, name: "Women enrolled", unit: "people" },                   // 6
    { project_id: pVillage.id, name: "Households reached", unit: "households" },         // 7
    { project_id: pVillage.id, name: "Infrastructure items completed", unit: "items" },  // 8
    { project_id: pPwd.id, name: "Candidates trained", unit: "people" },                 // 9
    { project_id: pGirls.id, name: "Girls completing course", unit: "people" },          // 10
  ]);
  const m = metrics.map((x) => x.id);

  const tranches = await insert("tranches", [
    { project_id: pYouth.id, label: "Tranche 1", amount_inr: 1500000, amount_received_inr: 1500000, due_date: day(-120), status: "paid" },
    { project_id: pYouth.id, label: "Tranche 2", amount_inr: 1500000, amount_received_inr: 0, due_date: day(10), status: "requested" },
    { project_id: pYouth.id, label: "Tranche 3", amount_inr: 1000000, amount_received_inr: 0, due_date: day(150), status: "pending" },
    { project_id: pSchool.id, label: "Tranche 1", amount_inr: 2000000, amount_received_inr: 2000000, due_date: day(-200), status: "paid" },
    { project_id: pSchool.id, label: "Tranche 2", amount_inr: 2000000, amount_received_inr: 800000, due_date: day(-20), status: "partly_paid" },
  ]);

  // Expected status today is noted on each line (see milestone_status view).
  const milestones = await insert("milestones", [
    { project_id: pYouth.id, title: "Batch 1 — 120 youth trained", start_date: day(-120), due_date: day(-30), metric_id: m[0], target_value: 120 },                                   // complete
    { project_id: pYouth.id, title: "Batch 2 — 120 youth trained", start_date: day(-30), due_date: day(5), metric_id: m[0], target_value: 120, tranche_id: tranches[1].id },           // AT RISK → on track after approving the pending update
    { project_id: pYouth.id, title: "Batch 1 — 80 placements", start_date: day(-30), due_date: day(60), metric_id: m[1], target_value: 80 },                                           // on track
    { project_id: pSchool.id, title: "Digital labs live in 10 schools", start_date: day(-200), due_date: day(-10), metric_id: m[2], target_value: 10 },                                // DELAYED (past due)
    { project_id: pSchool.id, title: "3,000 students reached", start_date: day(-200), due_date: day(100), metric_id: m[3], target_value: 3000 },                                       // at risk
    { project_id: pLake.id, title: "Phase 1 clean-up — 5,000 kg", start_date: day(-60), due_date: day(30), metric_id: m[4], target_value: 5000 },                                      // on track
    { project_id: pLabs.id, title: "400 students trained in coding", start_date: day(-90), due_date: day(90), metric_id: m[5], target_value: 400 },                                    // DELAYED (far behind)
    { project_id: pWomen.id, title: "200 women enrolled", start_date: day(-45), due_date: day(45), metric_id: m[6], target_value: 200 },                                               // on track (+pending)
    { project_id: pVillage.id, title: "700 households reached", start_date: day(-150), due_date: day(60), metric_id: m[7], target_value: 700 },                                        // on track
    { project_id: pVillage.id, title: "12 community infrastructure items", start_date: day(-150), due_date: day(120), metric_id: m[8], target_value: 12 },                             // at risk
    { project_id: pPwd.id, title: "150 candidates trained", start_date: day(-20), due_date: day(100), metric_id: m[9], target_value: 150 },                                            // on track
    { project_id: pGirls.id, title: "500 girls complete the course", start_date: day(-300), due_date: day(-10), metric_id: m[10], target_value: 500 },                                 // complete
  ]);
  const ms = milestones.map((x) => x.id);

  await insert("activities", [
    { milestone_id: ms[1], title: "Batch 2 orientation", activity_date: day(-28), location: "Gachibowli centre" },
    { milestone_id: ms[1], title: "Module 2: workplace communication", activity_date: day(-10), location: "Gachibowli centre" },
    { milestone_id: ms[3], title: "Lab hardware installation — 3 schools", activity_date: day(-40), location: "Ranga Reddy" },
    { milestone_id: ms[5], title: "Volunteer clean-up drive", activity_date: day(-7), location: "Lake shore, west bank" },
    { milestone_id: ms[8], title: "Household survey round 2", activity_date: day(-15), location: "Adilabad cluster" },
  ]);

  const ok = (milestone: number, value: number, ops: string, ago: number, note: string): Row => ({
    milestone_id: ms[milestone], metric_value: value, note, submitted_by: uid[ops], status: "approved",
    reviewed_by: uid.pship1, reviewed_at: daysAgoTs(ago - 1), created_at: daysAgoTs(ago),
  });
  const pending = (milestone: number, value: number, ops: string, ago: number, note: string): Row => ({
    milestone_id: ms[milestone], metric_value: value, note, submitted_by: uid[ops], status: "pending", created_at: daysAgoTs(ago),
  });
  const rejected = (milestone: number, value: number, ops: string, ago: number, note: string, reason: string): Row => ({
    milestone_id: ms[milestone], metric_value: value, note, submitted_by: uid[ops], status: "rejected",
    reviewed_by: uid.pship1, reviewed_at: daysAgoTs(ago - 1), review_note: reason, created_at: daysAgoTs(ago),
  });

  await insert("progress_updates", [
    ok(0, 60, "ops1", 70, "Batch 1 first half completed foundation modules."),
    ok(0, 65, "ops1", 35, "Batch 1 second half completed; certificates issued."),
    ok(1, 40, "ops1", 20, "Batch 2 week 2: 40 youth completed module 1."),
    ok(1, 35, "ops1", 8, "Batch 2 week 4: 35 more completed module 2."),
    pending(1, 40, "ops1", 1, "Batch 2 week 5: 40 youth completed the final assessment. Attendance sheets attached."),
    ok(2, 20, "ops1", 6, "First 20 placements confirmed with partner employers."),
    rejected(2, 15, "ops1", 3, "15 more placements confirmed.", "Please attach the offer-letter summary sheet before resubmitting."),
    ok(3, 4, "ops2", 90, "Labs live in 4 schools."),
    ok(3, 2, "ops2", 30, "Labs live in 2 more schools; 4 pending hardware delivery."),
    ok(4, 900, "ops2", 60, "Term 1 sessions reached 900 students."),
    ok(4, 600, "ops2", 15, "Term 2 sessions reached 600 more students."),
    ok(5, 2100, "ops3", 40, "Clean-up drives 1–3."),
    ok(5, 1700, "ops3", 7, "Clean-up drives 4–5 with 60 corporate volunteers."),
    ok(6, 50, "ops1", 30, "First coding cohort of 50 students started."),
    ok(7, 110, "ops2", 10, "110 women enrolled after two outreach camps."),
    pending(7, 25, "ops2", 2, "25 more enrolments from the college outreach camp."),
    ok(8, 300, "ops3", 100, "Household survey round 1."),
    ok(8, 220, "ops3", 14, "Household survey round 2."),
    ok(9, 4, "ops3", 20, "4 items completed: 2 borewells, 1 school toilet block, 1 solar street-light set."),
    pending(9, 2, "ops3", 1, "2 more items completed: community hall repair, water tank."),
    ok(10, 15, "ops2", 5, "First 15 candidates trained in data-entry skills."),
    ok(11, 260, "ops3", 150, "Cohort 3 first half completed."),
    ok(11, 260, "ops3", 20, "Cohort 3 second half completed."),
  ]);

  await seedFinance(db);

  console.log("\nSeeded. Log in with any of these (password = DEMO_PASSWORD from .env.local):");
  for (const p of people) console.log(`  ${p.key.padEnd(7)} ${p.key}@${DEMO_DOMAIN}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * Access-rule tests against the real database, signed in as each demo role.
 *
 *   npm run test:rls
 *
 * Sessions come from one-time magic links made with the service key (no passwords involved).
 * Most checks only read, or try writes that MUST fail. The donor sign-up check creates a
 * throwaway account and donor, and deletes them again at the end.
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

config({ path: ".env.local", quiet: true });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const service = process.env.SUPABASE_SERVICE_ROLE_KEY!;
if (!url || !publishable || !service) {
  console.error("Needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY in .env.local");
  process.exit(1);
}
const DOMAIN = "demo.nirmaan.test";
const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "  ✓" : "  ✗"} ${name}${!ok && detail ? `  (${detail})` : ""}`);
}

async function sessionFor(email: string): Promise<SupabaseClient> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw new Error(`link for ${email}: ${error.message}`);
  const client = createClient(url, publishable, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: otpError } = await client.auth.verifyOtp({ type: "magiclink", token_hash: data.properties.hashed_token });
  if (otpError) throw new Error(`sign-in ${email}: ${otpError.message}`);
  return client;
}

async function main() {
  const { data: donors } = await admin.from("donors").select("id, name");
  const donorId = (name: string) => donors!.find((d) => d.name === name)!.id as string;
  const northwind = donorId("Northwind Bank CSR");
  const { data: projects } = await admin.from("projects").select("id, title, donor_id, is_reference");
  const projectId = (prefix: string) => projects!.find((p) => !p.is_reference && (p.title as string).startsWith(prefix))!.id as string;
  const womenInTech = projectId("Women in Tech");
  const lake = projectId("Lake Restoration - Phase 1");
  const youth = projectId("Youth Skilling");

  // ------------------------------------------------------------------ donor account
  console.log("\nDonor account (Northwind Bank CSR)");
  const donor = await sessionFor(`donor@${DOMAIN}`);
  const { data: dProjects } = await donor.from("projects").select("id");
  const { data: nwFunded } = await admin.from("project_donors").select("project_id").eq("donor_id", northwind);
  check(
    "sees exactly the projects Northwind funds (lead or co-funder)",
    dProjects?.length === nwFunded?.length && dProjects!.every((p) => nwFunded!.some((f) => f.project_id === p.id)),
    `${dProjects?.length} vs ${nwFunded?.length}`,
  );
  const { data: dLinks } = await donor.from("project_donors").select("donor_id").eq("project_id", womenInTech);
  check("on a co-funded project, sees only its own commitment", dLinks?.length === 1 && dLinks[0].donor_id === northwind, JSON.stringify(dLinks));
  const { data: dDonations } = await donor.from("donations").select("donor_id");
  check("sees only its own donations", (dDonations ?? []).every((d) => d.donor_id === northwind) && (dDonations ?? []).length > 0);
  const { data: dExpenses } = await donor.from("expenses").select("donor_id");
  check("sees no spending that wasn't paid from its funds", (dExpenses ?? []).every((e) => e.donor_id === northwind));
  const { data: dDonors } = await donor.from("donors").select("id");
  check("sees no other donor organisation", dDonors?.length === 1 && dDonors[0].id === northwind, `${dDonors?.length} donors`);
  const { data: dLake } = await donor.from("projects").select("id").eq("id", lake);
  check("can't open a project it doesn't fund", (dLake ?? []).length === 0);
  const { error: dIns } = await donor.from("donations").insert({ project_id: youth, donor_id: northwind, amount_inr: 1, received_on: "2026-12-01" });
  check("can't record a donation (must fail)", Boolean(dIns));
  const { error: dNotify } = await donor.rpc("notify", { p_users: [], p_project: null, p_kind: "thank_you", p_title: "x", p_body: "x", p_link: null });
  check("can't call the internal notify() function (must fail)", Boolean(dNotify));
  const { error: dAlert } = await donor.rpc("send_stakeholder_alert", { p_project: youth, p_audience: "everyone", p_title: "Spam", p_body: "" });
  check("can't alert a project's stakeholders (must fail)", Boolean(dAlert));

  // ------------------------------------------------------------------ operations
  console.log("\nOperations (Kiran, assigned to 2 projects)");
  const ops = await sessionFor(`ops1@${DOMAIN}`);
  const { data: opsId } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const kiran = opsId.users.find((u) => u.email === `ops1@${DOMAIN}`)!.id;
  const { data: kiranRoles } = await admin.from("project_members").select("project_id").eq("user_id", kiran);
  const { data: oProjects } = await ops.from("projects").select("id");
  check("sees only assigned projects", oProjects?.length === kiranRoles?.length, `${oProjects?.length} vs ${kiranRoles?.length}`);
  const { data: oDonors } = await ops.from("donors").select("id");
  const { data: assignedDonors } = await admin.from("project_donors").select("donor_id").in("project_id", kiranRoles!.map((r) => r.project_id));
  check(
    "sees only donors of assigned projects",
    (oDonors ?? []).every((d) => assignedDonors!.some((a) => a.donor_id === d.id)),
    `${oDonors?.length} donors visible`,
  );
  const { data: oTeam } = await ops.from("project_members").select("user_id, role").eq("project_id", youth);
  check("sees the project's Partnerships team", (oTeam ?? []).some((m) => m.role === "partnerships"));
  const { error: oDon } = await ops.from("donations").insert({ project_id: youth, donor_id: northwind, amount_inr: 1, received_on: "2026-12-01", recorded_by: kiran });
  check("can't record a donation (Partnerships only, must fail)", Boolean(oDon));
  const { error: oProj } = await ops.from("projects").update({ budget_inr: 1 }).eq("id", youth).select("id").then((r) => ({ error: r.error ?? (r.data?.length ? null : { message: "no rows" }) }));
  check("can't change a project's budget (must fail)", Boolean(oProj));
  const { data: oSignups } = await ops.from("donor_signups").select("id");
  check("can't see donor sign-ups", (oSignups ?? []).length === 0);

  // ------------------------------------------------------------------ partnerships
  console.log("\nPartnerships (Rahul, assigned to some projects)");
  const rahul = await sessionFor(`pship2@${DOMAIN}`);
  const { data: rYouth } = await rahul.from("projects").select("id").eq("id", youth);
  check("can't open a project he isn't assigned to", (rYouth ?? []).length === 0);
  const { data: rLake } = await rahul.from("project_donors").select("donor_id").eq("project_id", lake);
  check("sees every donor on his own project", (rLake ?? []).length >= 1);

  console.log("\nPartnerships (Priya): donor editions");
  const priyaS = await sessionFor(`pship1@${DOMAIN}`);
  const priyaId = opsId.users.find((u) => u.email === `pship1@${DOMAIN}`)!.id;
  const { data: priyaRoles } = await admin.from("project_members").select("project_id").eq("user_id", priyaId).eq("role", "partnerships");
  const priyaProject = priyaRoles!.map((r) => r.project_id as string).find((id) => !projects!.find((p) => p.id === id)?.is_reference)!;
  const { data: funders } = await admin.from("project_donors").select("donor_id").eq("project_id", priyaProject);
  const outsider = donors!.find((d) => !funders!.some((f) => f.donor_id === d.id))!.id as string;
  const { data: wrongEdition, error: wrongErr } = await priyaS
    .from("donor_reports")
    .insert({ project_id: priyaProject, donor_id: outsider, period_label: "RLS test", revision: 1, issued_by: priyaId, frozen_payload: {} })
    .select("id");
  check("can't issue an edition to a donor that doesn't fund the project (must fail)", Boolean(wrongErr));
  if (wrongEdition?.length) await admin.from("donor_reports").delete().in("id", wrongEdition.map((r) => r.id));

  // ------------------------------------------------------------------ line items, logos, sends (migration 006)
  console.log("\nLine items, logos and sending editions (needs migration 006)");
  const { error: probe } = await admin.rpc("send_edition", { p_report: "00000000-0000-0000-0000-000000000000", p_message: null });
  if (probe && /schema cache|function/i.test(probe.message)) {
    console.log("  - skipped: run supabase/migrations/006 first");
  } else {
    const { data: aMetric } = await admin.from("metrics").select("id").eq("project_id", priyaProject).limit(1).single();
    // Ops can't add line items
    const kiranProject = kiranRoles![0].project_id as string;
    const { data: kMetric } = await admin.from("metrics").select("id").eq("project_id", kiranProject).limit(1).single();
    const { error: opsAdd } = await ops.from("milestones").insert({ project_id: kiranProject, title: "RLS test item", metric_id: kMetric!.id, due_date: "2026-12-31", target_value: 5 }).select("id");
    check("Ops can't add a line item (must fail)", Boolean(opsAdd));
    // Partnerships can add and delete an empty one
    const { data: added, error: addErr } = await priyaS
      .from("milestones")
      .insert({ project_id: priyaProject, title: "RLS test item", metric_id: aMetric!.id, due_date: "2026-12-31", target_value: 5 })
      .select("id")
      .single();
    check("Partnerships can add a line item", !addErr && Boolean(added), addErr?.message);
    if (added) {
      const { data: gone } = await priyaS.from("milestones").delete().eq("id", added.id).select("id");
      check("…and delete it while it has no updates", (gone ?? []).length === 1);
      await admin.from("milestones").delete().eq("id", added.id);
    }
    // …but not one that already has reported figures
    const { data: withUpdates } = await admin
      .from("progress_updates")
      .select("milestone_id, milestones!inner(project_id)")
      .eq("milestones.project_id", priyaProject)
      .limit(1)
      .maybeSingle();
    if (withUpdates) {
      const { error: delErr } = await priyaS.from("milestones").delete().eq("id", withUpdates.milestone_id).select("id");
      const { count: still } = await admin.from("milestones").select("id", { count: "exact", head: true }).eq("id", withUpdates.milestone_id);
      check("can't delete a line item with reported figures (must fail)", Boolean(delErr) && still === 1, delErr?.message);
      const { data: other } = await admin.from("metrics").insert({ project_id: priyaProject, name: "RLS other measure", unit: "x" }).select("id").single();
      const { error: swapErr } = await priyaS.from("milestones").update({ metric_id: other!.id }).eq("id", withUpdates.milestone_id).select("id");
      check("can't change what a reported line item measures (must fail)", Boolean(swapErr), swapErr?.message);
      await admin.from("metrics").delete().eq("id", other!.id);
    }
    // Logos: staff of the donor's projects may upload; a donor account may not
    const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");
    const { error: donorLogo } = await donor.storage.from("donor-logos").upload(`${northwind}/${crypto.randomUUID()}.png`, png, { contentType: "image/png" });
    check("a donor account can't upload logos (must fail)", Boolean(donorLogo));
    const nwOnPriya = (await admin.from("project_donors").select("project_id").eq("donor_id", northwind)).data!.some((r) =>
      priyaRoles!.some((pr) => pr.project_id === r.project_id),
    );
    if (nwOnPriya) {
      const logoPath = `${northwind}/${crypto.randomUUID()}.png`;
      const { error: staffLogo } = await priyaS.storage.from("donor-logos").upload(logoPath, png, { contentType: "image/png" });
      check("Partnerships can upload a logo for a donor on their project", !staffLogo, staffLogo?.message);
      await admin.storage.from("donor-logos").remove([logoPath]);
    }
    // Sending editions
    const { data: anyReport } = await admin.from("donor_reports").select("id, project_id").limit(1).maybeSingle();
    if (anyReport) {
      const { error: donorSend } = await donor.rpc("send_edition", { p_report: anyReport.id, p_message: null });
      check("a donor can't send editions (must fail)", Boolean(donorSend));
      const { error: opsSend } = await ops.rpc("send_edition", { p_report: anyReport.id, p_message: null });
      check("Ops can't send editions (must fail)", Boolean(opsSend));
      const { error: sendsInsert } = await priyaS.from("edition_sends").insert({ report_id: anyReport.id, accounts: 99 });
      check("nobody can fake a send record directly (must fail)", Boolean(sendsInsert));
    }
  }

  // ------------------------------------------------------------------ project spending totals (migration 007)
  console.log("\nProject spending totals (needs migration 007)");
  const { data: allProjects } = await admin.from("projects").select("id");
  const ids = (allProjects ?? []).map((p) => p.id as string);
  const { data: donorSpend, error: spendErr } = await donor.rpc("project_spending", { p_projects: ids });
  if (spendErr && /schema cache|function/i.test(spendErr.message)) {
    console.log("  - skipped: run supabase/migrations/007 first");
  } else {
    const { data: visible } = await donor.from("projects").select("id");
    const canSee = new Set((visible ?? []).map((p) => p.id as string));
    const got = new Set(((donorSpend ?? []) as { project_id: string }[]).map((r) => r.project_id));
    check("donor gets spending totals for projects it funds", got.size > 0, spendErr?.message);
    check("…and none for projects it can't see", [...got].every((id) => canSee.has(id)));
    const { error: anonSpend } = await createClient(url, publishable, { auth: { persistSession: false } }).rpc(
      "project_spending",
      { p_projects: ids },
    );
    check("signed-out visitors get nothing (must fail)", Boolean(anonSpend));
  }

  // ------------------------------------------------------------------ Ops workflow (migration 008)
  console.log("\nOps workflow: line-item agreement, change requests, log, history (needs migration 008)");
  const { error: probe8 } = await admin.rpc("projects_seeking_funding");
  if (probe8 && /schema cache|function/i.test(probe8.message)) {
    console.log("  - skipped: run supabase/migrations/008 first");
  } else {
    const startedAt = new Date().toISOString();
    const { data: liveProjects } = await admin
      .from("projects")
      .select("id, title, status, budget_inr, start_date, end_date, is_reference")
      .eq("is_reference", false)
      .eq("status", "active");
    const live = liveProjects ?? [];
    const kiranLive = live.find((p) => kiranRoles!.some((r) => r.project_id === p.id))!;
    const notKiran = live.find((p) => !kiranRoles!.some((r) => r.project_id === p.id))!;
    const nwLive = live.find((p) => nwFunded!.some((f) => f.project_id === p.id))!;
    const dueIn = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
    const newItem = async (projectId: string, agreed: boolean, kind: "number" | "deliverable" = "number") => {
      const { data: metric } = await admin
        .from("metrics")
        .insert({ project_id: projectId, name: kind === "deliverable" ? "Deliverable" : "RLS test measure", unit: kind === "deliverable" ? "done" : "x" })
        .select("id")
        .single();
      const { data: item, error } = await admin
        .from("milestones")
        .insert({
          project_id: projectId,
          title: `RLS test ${kind} item`,
          metric_id: metric!.id,
          kind,
          start_date: dueIn(-30),
          due_date: dueIn(60),
          target_value: kind === "deliverable" ? 1 : 10,
          review_state: agreed ? "agreed" : "draft",
          agreed_at: agreed ? new Date().toISOString() : null,
        })
        .select("id, metric_id")
        .single();
      if (error) throw new Error(`test item: ${error.message}`);
      return { ...item!, ownMetric: true };
    };
    const created: { id: string; metric_id: string; ownMetric: boolean }[] = [];
    const logIds: string[] = [];
    try {
      // --- donors never see drafts, the log, change requests or history
      const draft = await newItem(nwLive.id, false);
      created.push(draft);
      const { data: dDraft } = await donor.from("milestones").select("id").eq("id", draft.id);
      const { data: dDraftView } = await donor.from("milestone_status").select("milestone_id").eq("milestone_id", draft.id);
      check("donor can't see a draft line item", (dDraft ?? []).length === 0 && (dDraftView ?? []).length === 0);
      const { data: pDraft } = await priyaS.from("milestone_status").select("status").eq("milestone_id", draft.id).maybeSingle();
      check("…Partnerships see it, marked draft", pDraft?.status === "draft", JSON.stringify(pDraft));
      const { data: dLog } = await donor.from("project_log").select("id").limit(5);
      const { data: dCr } = await donor.from("change_requests").select("id").limit(5);
      check("donor sees no communication log and no change requests", (dLog ?? []).length === 0 && (dCr ?? []).length === 0);
      const { error: dLogIns } = await donor.from("project_log").insert({ project_id: nwLive.id, kind: "note", summary: "Donor note" });
      check("donor can't write to the log (must fail)", Boolean(dLogIns));
      const { error: dBudget } = await donor.rpc("request_budget_revision", { p_project: nwLive.id, p_new: 1e9, p_reason: "More please" });
      check("donor can't request a budget change (must fail)", Boolean(dBudget));
      const { error: dHist } = await donor.rpc("project_history", { p_project: nwLive.id, p_limit: 10 });
      check("donor can't read project history (must fail)", Boolean(dHist));

      // --- funding opportunities: no donor data, and signed-out visitors get nothing
      // Use the projects already open to funding; only if there are none, open three for the test
      // (flipping every project would flood each project's History with test changes)
      const { count: openCount } = await admin.from("projects").select("id", { count: "exact", head: true }).eq("seeking_funding", true);
      const { data: flags } = openCount
        ? { data: [] as { id: string }[] }
        : await admin.from("projects").select("id").eq("seeking_funding", false).eq("is_reference", false).not("budget_inr", "is", null).limit(3);
      const flipped = (flags ?? []).map((p) => p.id as string);
      if (flipped.length) await admin.from("projects").update({ seeking_funding: true }).in("id", flipped);
      const { data: offers, error: offersErr } = await donor.rpc("projects_seeking_funding");
      if (flipped.length) await admin.from("projects").update({ seeking_funding: false }).in("id", flipped);
      const allowed = new Set(["project_id", "title", "vertical", "program", "location", "district", "state", "beneficiaries", "start_date", "end_date", "budget_inr", "gap_inr", "funded_pct", "you_fund"]);
      check(
        "funding list shows project facts only, never donor names or amounts",
        !offersErr && ((offers ?? []) as Record<string, unknown>[]).every((r) => Object.keys(r).every((k) => allowed.has(k))),
        offersErr?.message,
      );
      const { error: anonOffers } = await createClient(url, publishable, { auth: { persistSession: false } }).rpc("projects_seeking_funding");
      check("signed-out visitors can't list funding opportunities (must fail)", Boolean(anonOffers));

      // --- line items start as drafts; only Ops confirm them
      const { data: kMetric2 } = await admin.from("metrics").select("id").eq("project_id", kiranLive.id).limit(1).single();
      const { data: sneaky, error: sneakyErr } = await priyaS
        .from("milestones")
        .insert({ project_id: kiranLive.id, title: "RLS test sneaky item", metric_id: kMetric2!.id, due_date: dueIn(60), target_value: 5, review_state: "agreed", agreed_at: new Date().toISOString() })
        .select("id, review_state, agreed_at, metric_id")
        .single();
      if (sneaky) created.push({ id: sneaky.id, metric_id: sneaky.metric_id, ownMetric: false });
      check("Partnerships can't mark their own line item agreed (saved as draft)", !sneakyErr && sneaky?.review_state === "draft" && !sneaky?.agreed_at, sneakyErr?.message);
      if (sneaky) {
        const { data: ask, error: askErr } = await priyaS.rpc("request_feasibility_review", { p_project: kiranLive.id });
        check("Partnerships can send drafts to Ops for a feasibility check", !askErr && Number(ask) >= 1, askErr?.message);
        await ops.from("milestones").update({ review_state: "agreed" }).eq("id", sneaky.id);
        const { data: still } = await admin.from("milestones").select("review_state").eq("id", sneaky.id).single();
        check("Ops can't flip a line item to agreed directly", still?.review_state === "draft");
        const { error: opsUpdDraft } = await ops.from("progress_updates").insert({ milestone_id: sneaky.id, value_form: "status", reported_status: "on_track", note: "RLS test", submitted_by: kiran });
        check("Ops can't report on a draft line item (must fail)", Boolean(opsUpdDraft));
        const { data: accepted, error: accErr } = await ops.rpc("accept_line_items", { p_ids: [sneaky.id] });
        const { data: nowAgreed } = await admin.from("milestones").select("review_state, agreed_at").eq("id", sneaky.id).single();
        check("Ops can confirm a draft as feasible", !accErr && accepted === 1 && nowAgreed?.review_state === "agreed" && Boolean(nowAgreed?.agreed_at), accErr?.message);
      }
      const otherDraft = await newItem(notKiran.id, false);
      created.push(otherDraft);
      const { error: accOther } = await ops.rpc("accept_line_items", { p_ids: [otherDraft.id] });
      check("Ops can't confirm line items on someone else's project (must fail)", Boolean(accOther));

      // --- status updates on agreed deliverables
      const deliverable = await newItem(kiranLive.id, true, "deliverable");
      created.push(deliverable);
      const { data: stUpd, error: stErr } = await ops
        .from("progress_updates")
        .insert({ milestone_id: deliverable.id, value_form: "status", reported_status: "at_risk", note: "RLS test: vendor quotes pending", submitted_by: kiran })
        .select("id")
        .single();
      check("Ops can post a monthly status + note on an agreed deliverable", !stErr && Boolean(stUpd), stErr?.message);
      if (stUpd) {
        await priyaS.from("progress_updates").update({ status: "approved", reported_status: "completed", note: "rewritten" }).eq("id", stUpd.id);
        const { data: frozen } = await admin.from("progress_updates").select("status, reported_status, note").eq("id", stUpd.id).single();
        check("approving keeps what Ops reported (status and note can't be rewritten)", frozen?.status === "approved" && frozen?.reported_status === "at_risk" && frozen?.note === "RLS test: vendor quotes pending", JSON.stringify(frozen));
        const { data: viewRow } = await priyaS.from("milestone_status").select("status, latest_note").eq("milestone_id", deliverable.id).single();
        check("the deliverable's status follows the approved report", viewRow?.status === "at_risk" && viewRow?.latest_note === "RLS test: vendor quotes pending", JSON.stringify(viewRow));
        await admin.from("progress_updates").delete().eq("id", stUpd.id);
      }

      // --- Ops propose a change; Partnerships decide
      const agreed = await newItem(kiranLive.id, true);
      created.push(agreed);
      const { data: crId, error: crErr } = await ops.rpc("propose_line_item_change", { p_milestone: agreed.id, p_start: null, p_due: dueIn(90), p_target: null, p_reason: "Monsoon delays site work" });
      check("Ops can suggest new dates for a line item", !crErr && Boolean(crId), crErr?.message);
      const { error: crTwice } = await ops.rpc("propose_line_item_change", { p_milestone: agreed.id, p_start: null, p_due: dueIn(120), p_target: null, p_reason: "Another change" });
      check("…but only one pending suggestion per line item (must fail)", Boolean(crTwice));
      if (crId) {
        const { error: opsDecide } = await ops.rpc("decide_change_request", { p_id: crId, p_decision: "approved" });
        check("Ops can't decide their own suggestion (must fail)", Boolean(opsDecide));
        const { error: noNote } = await priyaS.rpc("decide_change_request", { p_id: crId, p_decision: "declined", p_note: "" });
        check("declining needs a reason for Ops (must fail)", Boolean(noNote));
        const { error: okDecide } = await priyaS.rpc("decide_change_request", { p_id: crId, p_decision: "approved", p_note: "Fine" });
        const { data: moved } = await admin.from("milestones").select("due_date, review_state").eq("id", agreed.id).single();
        check("Partnerships approve it and the new date applies", !okDecide && moved?.due_date === dueIn(90) && moved?.review_state === "agreed", okDecide?.message);
      }

      // --- budget changes need the donor's emailed decision
      const youthP = live.find((p) => p.id === youth) ?? kiranLive;
      const { error: directBudget } = await priyaS
        .from("projects")
        .update({ budget_inr: Number(youthP.budget_inr ?? 0) + 1 })
        .eq("id", youthP.id)
        .select("id");
      check("Partnerships can't edit a running project's budget directly (must fail)", Boolean(directBudget));
      const { error: backToPlanning } = await priyaS.from("projects").update({ status: "planning" }).eq("id", youthP.id).select("id");
      check("…nor move it back to planning to get round that (must fail)", Boolean(backToPlanning));
      const newBudget = Number(youthP.budget_inr ?? 0) + 100000;
      const { data: bId, error: bErr } = await priyaS.rpc("request_budget_revision", { p_project: youthP.id, p_new: newBudget, p_reason: "Hardware prices rose 12%" });
      check("Partnerships can request a budget change", !bErr && Boolean(bId), bErr?.message);
      if (bId) {
        if (youthP.id === youth) {
          const { error: rahulDecide } = await rahul.rpc("decide_change_request", { p_id: bId, p_decision: "approved", p_donor_date: dueIn(0), p_donor_ref: "Re: budget" });
          check("Partnerships not on the project can't decide it (must fail)", Boolean(rahulDecide));
        }
        const { error: noRef } = await priyaS.rpc("decide_change_request", { p_id: bId, p_decision: "approved", p_note: "ok" });
        check("approving a budget needs the donor's email reference (must fail)", Boolean(noRef));
        const { error: yesRef } = await priyaS.rpc("decide_change_request", { p_id: bId, p_decision: "approved", p_note: "Donor agreed", p_donor_date: dueIn(0), p_donor_ref: "Re: Revised budget for labs" });
        const { data: after } = await admin.from("projects").select("budget_inr").eq("id", youthP.id).single();
        check("with it, the budget updates", !yesRef && Number(after?.budget_inr) === newBudget, yesRef?.message);
        const { data: entries } = await admin.from("project_log").select("id, kind").eq("change_request_id", bId);
        logIds.push(...(entries ?? []).map((e) => e.id as string));
        check("the request and the donor's decision are in the project log", (entries ?? []).some((e) => e.kind === "change_requested") && (entries ?? []).some((e) => e.kind === "change_decided"));
        const { data: hist, error: histErr } = await priyaS.rpc("project_history", { p_project: youthP.id, p_limit: 50 });
        check("project history shows the budget change", !histErr && ((hist ?? []) as { entity: string; changes: Record<string, unknown> }[]).some((h) => h.entity === "projects" && "budget_inr" in (h.changes ?? {})), histErr?.message);
        await admin.from("change_requests").delete().eq("id", bId);
      }
      await admin.from("projects").update({ budget_inr: youthP.budget_inr, status: youthP.status }).eq("id", youthP.id);
      const { error: opsHist } = await ops.rpc("project_history", { p_project: kiranLive.id, p_limit: 10 });
      check("Ops can't read project history (must fail)", Boolean(opsHist));

      // --- RAG needs a reason unless green
      const { data: ragBefore } = await admin.from("projects").select("rag, rag_reason").eq("id", kiranLive.id).single();
      const { error: redNoReason } = await priyaS.from("projects").update({ rag: "red", rag_reason: null }).eq("id", kiranLive.id).select("id");
      check("a Delayed (red) status needs a reason (must fail)", Boolean(redNoReason));
      if (!redNoReason) await admin.from("projects").update(ragBefore!).eq("id", kiranLive.id);

      // --- the communication log is append-only and team-only
      const { error: sysLog } = await ops.from("project_log").insert({ project_id: kiranLive.id, source: "system", kind: "edition_sent", summary: "Fake system entry" });
      check("nobody can write fake system entries (must fail)", Boolean(sysLog));
      const { error: foreignLog } = await ops.from("project_log").insert({ project_id: notKiran.id, kind: "note", summary: "Wrong project" });
      check("Ops can't log on a project they're not on (must fail)", Boolean(foreignLog));
      const { data: myLog, error: myLogErr } = await ops
        .from("project_log")
        .insert({ project_id: kiranLive.id, kind: "email_in", summary: "Donor asked for photos of the lab", occurred_on: dueIn(-1) })
        .select("id")
        .single();
      check("Ops can log an email on their project", !myLogErr && Boolean(myLog), myLogErr?.message);
      if (myLog) {
        logIds.push(myLog.id);
        await priyaS.from("project_log").update({ summary: "Edited later" }).eq("id", myLog.id);
        await priyaS.from("project_log").delete().eq("id", myLog.id);
        const { data: kept } = await admin.from("project_log").select("summary").eq("id", myLog.id).maybeSingle();
        check("log entries can't be edited or deleted", kept?.summary === "Donor asked for photos of the lab");
      }

      // --- editions can't pretend to be spreadsheet imports
      const { data: fundersK } = await admin.from("project_donors").select("donor_id").eq("project_id", kiranLive.id).limit(1).single();
      const { data: fakeImport, error: fakeErr } = await priyaS
        .from("donor_reports")
        .insert({ project_id: kiranLive.id, donor_id: fundersK!.donor_id, period_label: "RLS test", revision: 99, issued_by: priyaId, frozen_payload: {}, origin: "spreadsheet_import" })
        .select("id");
      check("staff can't create 'imported' report records (must fail)", Boolean(fakeErr));
      if (fakeImport?.length) await admin.from("donor_reports").delete().in("id", fakeImport.map((r) => r.id));
    } finally {
      for (const item of created.reverse()) {
        await admin.from("progress_updates").delete().eq("milestone_id", item.id);
        await admin.from("milestones").delete().eq("id", item.id);
        if (item.ownMetric) await admin.from("metrics").delete().eq("id", item.metric_id);
      }
      await admin
        .from("project_log")
        .delete()
        .gte("created_at", startedAt)
        .in("project_id", [kiranLive.id, notKiran.id, nwLive.id, youth])
        .in("kind", ["review_requested", "line_items_agreed", "change_requested", "change_decided", "budget_changed", "update_reviewed", "rag_changed", "status_changed", "email_in"]);
      if (logIds.length) await admin.from("project_log").delete().in("id", logIds);
      await admin.from("notifications").delete().gte("created_at", startedAt).in("kind", ["line_item_review", "change_request", "update_submitted", "update_reviewed"]);
    }
  }

  // ------------------------------------------------------------------ donor self sign-up
  console.log("\nDonor self sign-up to verification");
  const email = `signup-test-${Date.now()}@${DOMAIN}`;
  const { data: created, error: cErr } = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: "Test Sign-up" } });
  if (cErr) throw cErr;
  const testUser = created.user.id;
  let newDonor: string | null = null;
  try {
    const { data: signup, error: sErr } = await admin
      .from("donor_signups")
      .insert({ user_id: testUser, organisation_name: `Test Org ${Date.now()}`, funding_type: "domestic", contact_person: "Test Sign-up", email, phone: "+919000000000" })
      .select("id")
      .single();
    check("sign-up request saved", !sErr, sErr?.message);
    const { data: badPhone } = await admin
      .from("donor_signups")
      .insert({ user_id: testUser, organisation_name: "X Org", funding_type: "domestic", contact_person: "X", email, phone: "12345" })
      .select("id");
    check("database rejects an invalid phone number", !badPhone?.length);

    const pending = await sessionFor(email);
    const { data: pProjects } = await pending.from("projects").select("id");
    check("pending account sees no projects", (pProjects ?? []).length === 0);
    const { data: pDonors } = await pending.from("donors").select("id");
    check("pending account sees no donors", (pDonors ?? []).length === 0);
    const { data: own } = await pending.from("donor_signups").select("status");
    check("pending account sees its own request", own?.[0]?.status === "pending");
    const { error: selfApprove } = await pending.rpc("review_donor_signup", { p_signup: signup!.id, p_decision: "approve", p_existing_donor: northwind, p_note: null });
    check("can't approve itself into Northwind (must fail)", Boolean(selfApprove));
    const { error: selfUpdate } = await pending.from("donor_signups").update({ status: "approved" }).eq("id", signup!.id);
    const { data: still } = await admin.from("donor_signups").select("status").eq("id", signup!.id).single();
    check("can't mark its own request approved (must fail)", still?.status === "pending", selfUpdate?.message);

    const { data: alerts } = await admin.from("notifications").select("user_id").eq("dedupe_key", `signup:${signup!.id}`);
    check("admins and Partnerships were notified", (alerts ?? []).length >= 2, `${alerts?.length} notified`);

    const priya = await sessionFor(`pship1@${DOMAIN}`);
    const { data: approved, error: aErr } = await priya.rpc("review_donor_signup", { p_signup: signup!.id, p_decision: "approve", p_existing_donor: null, p_note: "Verified by phone" });
    newDonor = approved as string | null;
    check("Partnerships can approve as a new donor", !aErr && Boolean(newDonor), aErr?.message);
    const { data: profile } = await admin.from("profiles").select("donor_id").eq("id", testUser).single();
    check("account is linked to the new donor", profile?.donor_id === newDonor);
    const { data: welcome } = await admin.from("notifications").select("kind").eq("user_id", testUser).eq("kind", "account_update");
    check("donor was told they're verified", (welcome ?? []).length === 1);
    const { error: again } = await priya.rpc("review_donor_signup", { p_signup: signup!.id, p_decision: "reject", p_existing_donor: null, p_note: "Changed my mind" });
    check("a reviewed sign-up can't be reviewed again (must fail)", Boolean(again));
  } finally {
    await admin.from("notifications").delete().like("dedupe_key", "signup:%").in("user_id", [testUser]);
    const { data: sg } = await admin.from("donor_signups").select("id").eq("user_id", testUser);
    for (const s of sg ?? []) await admin.from("notifications").delete().like("dedupe_key", `signup:${s.id}%`);
    await admin.auth.admin.deleteUser(testUser);
    if (newDonor) await admin.from("donors").delete().eq("id", newDonor);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

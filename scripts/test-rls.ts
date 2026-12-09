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
  const projectId = (prefix: string) => projects!.find((p) => (p.title as string).startsWith(prefix))!.id as string;
  const womenInTech = projectId("Women in Tech");
  const lake = projectId("Lake Restoration");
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
    console.log("  – skipped: run supabase/migrations/006 first");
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
    console.log("  – skipped: run supabase/migrations/007 first");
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

  // ------------------------------------------------------------------ donor self sign-up
  console.log("\nDonor self sign-up → verification");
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

/**
 * Demo money data: donor contacts, co-funders and commitments, donations received and spending.
 * Safe to re-run: commitments are upserted, and donations/expenses are only added when a project
 * has none yet.
 *
 *   npm run seed:finance        (also runs at the end of `npm run seed`)
 *
 * Recording donations fires the real database triggers, so donors get thank-you notifications
 * and the project teams get collection alerts, exactly as in the app.
 * All organisations and people are fictional; phone numbers are left blank on purpose.
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const DEMO_DOMAIN = "demo.nirmaan.test";

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};
const L = (lakh: number) => lakh * 100_000;

export async function seedFinance(db: SupabaseClient) {
  const { data: users, error: userError } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (userError) throw userError;
  const uid = (key: string) => {
    const u = users.users.find((x) => x.email === `${key}@${DEMO_DOMAIN}`);
    if (!u) throw new Error(`Demo user ${key} not found. Run npm run seed first.`);
    return u.id;
  };

  const { data: donorRows, error: donorError } = await db.from("donors").select("id, name");
  if (donorError) throw donorError;
  const donor = (name: string) => {
    const d = donorRows.find((x) => x.name === name);
    if (!d) throw new Error(`Donor ${name} not found`);
    return d.id as string;
  };
  const { data: projectRows, error: projectError } = await db.from("projects").select("id, title").eq("is_reference", false);
  if (projectError) throw projectError;
  const project = (prefix: string) => {
    const p = projectRows.find((x) => (x.title as string).startsWith(prefix));
    if (!p) throw new Error(`Project ${prefix}… not found`);
    return p.id as string;
  };

  // ------------------------------------------------------------ donor contacts
  const contacts: Record<string, { contact_person: string; address: string }> = {
    "Northwind Bank CSR": { contact_person: "Neha (CSR Manager)", address: "Financial District, Nanakramguda, Hyderabad, Telangana 500032" },
    "Acme Tech Foundation": { contact_person: "Daniel (Grants Lead)", address: "Seattle, WA, USA" },
    "Bluefield Software CSR": { contact_person: "Farah (CSR Lead)", address: "HITEC City, Madhapur, Hyderabad, Telangana 500081" },
    "Sunrise Pharma Trust": { contact_person: "Vikram (Trustee)", address: "Genome Valley, Shamirpet, Telangana 500078" },
    "Riverstone Analytics CSR": { contact_person: "Ananya (Sustainability Head)", address: "Outer Ring Road, Bengaluru, Karnataka 560103" },
  };
  for (const [name, c] of Object.entries(contacts)) {
    const { error } = await db.from("donors").update(c).eq("id", donor(name));
    if (error) throw new Error(`donor contact ${name}: ${error.message}`);
  }

  // ------------------------------------------------------------ commitments (lead first, then co-funders)
  const commitments = [
    { p: "Youth Skilling", d: "Northwind Bank CSR", amt: L(30), ends: day(200) },
    { p: "Youth Skilling", d: "Sunrise Pharma Trust", amt: L(10), ends: day(20) }, // reminder due soon
    { p: "Digital Classrooms", d: "Acme Tech Foundation", amt: L(40), ends: day(150) },
    { p: "Digital Classrooms", d: "Riverstone Analytics CSR", amt: L(15), ends: day(-10) }, // expired, money still due
    { p: "Lake Restoration", d: "Bluefield Software CSR", amt: L(18), ends: day(25) },
    { p: "Digital Labs", d: "Northwind Bank CSR", amt: L(25), ends: day(170) },
    { p: "Women in Tech", d: "Sunrise Pharma Trust", amt: L(20), ends: day(160) },
    { p: "Women in Tech", d: "Northwind Bank CSR", amt: L(10), ends: day(90) },
    { p: "Village Adoption", d: "Riverstone Analytics CSR", amt: L(60), ends: day(210) },
    { p: "PwD Skilling", d: "Acme Tech Foundation", amt: L(22), ends: day(290) },
    { p: "Coding for Girls", d: "Bluefield Software CSR", amt: L(15), ends: day(-5) },
  ];
  const { error: cError } = await db.from("project_donors").upsert(
    commitments.map((c) => ({ project_id: project(c.p), donor_id: donor(c.d), committed_inr: c.amt, commitment_ends_on: c.ends })),
    { onConflict: "project_id,donor_id" },
  );
  if (cError) throw new Error(`commitments: ${cError.message}`);

  // ------------------------------------------------------------ donations and spending (only for projects with none)
  const { data: existingDonations } = await db.from("donations").select("project_id");
  const { data: existingExpenses } = await db.from("expenses").select("project_id");
  const hasDonations = new Set((existingDonations ?? []).map((r) => r.project_id));
  const hasExpenses = new Set((existingExpenses ?? []).map((r) => r.project_id));
  const pship = uid("pship1");

  const donations = [
    { p: "Youth Skilling", d: "Northwind Bank CSR", amt: L(15), on: day(-110), ref: "UTR NWB0001" },
    { p: "Youth Skilling", d: "Northwind Bank CSR", amt: L(7.5), on: day(-30), ref: "UTR NWB0042" },
    { p: "Youth Skilling", d: "Sunrise Pharma Trust", amt: L(4), on: day(-40), ref: "CHQ 018822" },
    { p: "Digital Classrooms", d: "Acme Tech Foundation", amt: L(25), on: day(-190), ref: "FCRA SWIFT 77120" },
    { p: "Digital Classrooms", d: "Acme Tech Foundation", amt: L(10), on: day(-60), ref: "FCRA SWIFT 80431" },
    { p: "Digital Classrooms", d: "Riverstone Analytics CSR", amt: L(10), on: day(-100), ref: "UTR RVS1090" },
    { p: "Lake Restoration", d: "Bluefield Software CSR", amt: L(9), on: day(-55), ref: "UTR BFS2210" },
    { p: "Digital Labs", d: "Northwind Bank CSR", amt: L(12), on: day(-85), ref: "UTR NWB0019" },
    { p: "Women in Tech", d: "Sunrise Pharma Trust", amt: L(10), on: day(-40), ref: "CHQ 018790" },
    { p: "Village Adoption", d: "Riverstone Analytics CSR", amt: L(30), on: day(-140), ref: "UTR RVS1001" },
    { p: "PwD Skilling", d: "Acme Tech Foundation", amt: L(5), on: day(-15), ref: "FCRA SWIFT 81002" },
    { p: "Coding for Girls", d: "Bluefield Software CSR", amt: L(15), on: day(-290), ref: "UTR BFS1987" },
  ].filter((x) => !hasDonations.has(project(x.p)));
  if (donations.length) {
    const { error } = await db.from("donations").insert(
      donations.map((x) => ({ project_id: project(x.p), donor_id: donor(x.d), amount_inr: x.amt, received_on: x.on, reference: x.ref, recorded_by: pship })),
    );
    if (error) throw new Error(`donations: ${error.message}`);
  }

  type E = { p: string; cat: string; amt: number; on: number; desc: string; d?: string; by: string };
  const expenses: E[] = [
    { p: "Youth Skilling", cat: "training", amt: L(6.2), on: -95, desc: "Trainer fees, batches 1–2", by: "ops1" },
    { p: "Youth Skilling", cat: "materials", amt: L(2.4), on: -80, desc: "Laptops for training lab (refurbished)", by: "ops1" },
    { p: "Youth Skilling", cat: "program_delivery", amt: L(3.1), on: -40, desc: "Placement drive and employer meet", by: "ops1" },
    { p: "Youth Skilling", cat: "travel", amt: L(0.6), on: -20, desc: "Field visits to partner employers", by: "ops1" },
    { p: "Youth Skilling", cat: "administration", amt: L(1.1), on: -10, desc: "Centre rent, November", by: "pship1" },
    { p: "Digital Classrooms", cat: "materials", amt: L(18.5), on: -170, desc: "Smart boards for 12 schools", d: "Acme Tech Foundation", by: "ops2" },
    { p: "Digital Classrooms", cat: "training", amt: L(4.2), on: -120, desc: "Teacher training, 48 teachers", d: "Acme Tech Foundation", by: "ops2" },
    { p: "Digital Classrooms", cat: "staff", amt: L(6), on: -60, desc: "Programme coordinators (6 months)", d: "Riverstone Analytics CSR", by: "pship1" },
    { p: "Lake Restoration", cat: "program_delivery", amt: L(7.4), on: -45, desc: "De-weeding and silt removal", by: "ops3" },
    { p: "Lake Restoration", cat: "materials", amt: L(2.8), on: -30, desc: "Fencing and bund strengthening", by: "ops3" },
    { p: "Lake Restoration", cat: "travel", amt: L(0.9), on: -12, desc: "Volunteer drive logistics", by: "ops3" },
    { p: "Digital Labs", cat: "materials", amt: L(8.9), on: -70, desc: "Lab desktops and networking", by: "ops1" },
    { p: "Digital Labs", cat: "training", amt: L(1.8), on: -35, desc: "Coding instructor stipends", by: "ops1" },
    { p: "Women in Tech", cat: "training", amt: L(3.5), on: -30, desc: "Fellowship cohort 1 bootcamp", by: "ops2" },
    { p: "Village Adoption", cat: "program_delivery", amt: L(16), on: -120, desc: "Water tanks and solar lights, 4 villages", by: "ops3" },
    { p: "Village Adoption", cat: "staff", amt: L(5.5), on: -60, desc: "Village coordinators", by: "pship1" },
    { p: "PwD Skilling", cat: "materials", amt: L(1.2), on: -10, desc: "Assistive keyboards and screen readers", d: "Acme Tech Foundation", by: "ops2" },
    { p: "Coding for Girls", cat: "training", amt: L(9.8), on: -250, desc: "Instructors, full cohort", by: "ops3" },
    { p: "Coding for Girls", cat: "materials", amt: L(4.1), on: -200, desc: "Laptops for cohort 3", by: "ops3" },
    { p: "Coding for Girls", cat: "program_delivery", amt: L(2.3), on: -30, desc: "Demo day and certification", by: "ops3" },
  ].filter((x) => !hasExpenses.has(project(x.p)));
  if (expenses.length) {
    const { error } = await db.from("expenses").insert(
      expenses.map((x) => ({
        project_id: project(x.p),
        category: x.cat,
        amount_inr: x.amt,
        spent_on: day(x.on),
        description: x.desc,
        donor_id: x.d ? donor(x.d) : null,
        recorded_by: uid(x.by),
      })),
    );
    if (error) throw new Error(`expenses: ${error.message}`);
  }

  console.log(`Finance demo: ${commitments.length} commitments, ${donations.length} new donations, ${expenses.length} new expenses.`);
}

// Standalone: npm run seed:finance
if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/seed-finance.ts")) {
  config({ path: ".env.local", quiet: true });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
    process.exit(1);
  }
  seedFinance(createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

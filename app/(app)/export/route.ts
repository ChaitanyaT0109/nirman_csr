import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/session";
import { namesFor } from "@/lib/queries";
import { projectMoney, toNum } from "@/lib/finance";
import { normaliseMilestone, type MilestoneRow } from "@/lib/status";
import { EXPENSE_CATEGORIES, FUNDING_TYPES, PROJECT_STATUS } from "@/lib/validation";
import { buildXlsx, type Cell, type Sheet } from "@/lib/xlsx";

/**
 * "Download as Excel". Runs with the signed-in person's own session, so row-level security
 * decides what lands in the file: Partnerships get their projects, admins everything.
 *   /export?type=portfolio | finance | donors   (&donor=<id> for one donor)
 */
export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  on_track: "On track (green)",
  at_risk: "At risk (amber)",
  delayed: "Delayed (red)",
  complete: "Complete",
  no_data: "No data yet",
  reference: "Published reference",
};
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Nirmaan's trackers run April–March: the 12 month columns of the current financial year. */
function fyMonths(): { key: string; label: string }[] {
  const now = new Date(today());
  const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(startYear, 3 + i, 1));
    const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return { key: d.toISOString().slice(0, 7), label: `${MON[d.getUTCMonth()]}-${String(d.getUTCFullYear()).slice(2)}` };
  });
}

type Supabase = Awaited<ReturnType<typeof getSession>>["supabase"];

async function portfolioSheets(supabase: Supabase): Promise<Sheet[]> {
  const [{ data: projects }, { data: links }, { data: donations }, { data: expenses }, { data: ms }, { data: approved }, { data: members }] =
    await Promise.all([
      supabase.from("projects").select("id, title, program, location, status, start_date, end_date, budget_inr").eq("is_reference", false).order("title"),
      supabase.from("project_donors").select("project_id, committed_inr, is_lead, donors(name)"),
      supabase.from("donations").select("project_id, amount_inr"),
      supabase.from("expenses").select("project_id, amount_inr"),
      supabase.from("milestone_status").select("*").eq("is_reference", false),
      supabase
        .from("progress_updates")
        .select("milestone_id, metric_value, created_at, milestones!inner(project_id)")
        .eq("status", "approved")
        .eq("value_form", "exact"),
      supabase.from("project_members").select("project_id, user_id, role").in("role", ["partnerships", "operations"]),
    ]);

  const P = projects ?? [];
  const L = (links ?? []) as unknown as { project_id: string; committed_inr: string; is_lead: boolean; donors: { name: string } | null }[];
  const M = ((ms ?? []) as Record<string, unknown>[]).map(normaliseMilestone);
  const names = await namesFor(supabase, (members ?? []).map((m) => m.user_id as string));
  const team = (pid: string, role: string) =>
    (members ?? []).filter((m) => m.project_id === pid && m.role === role).map((m) => names.get(m.user_id as string) ?? "").filter(Boolean).join(", ");
  const donorsOf = (pid: string) =>
    L.filter((l) => l.project_id === pid)
      .sort((a, b) => Number(b.is_lead) - Number(a.is_lead))
      .map((l) => l.donors?.name ?? "")
      .join(", ");
  const projectOf = new Map(P.map((p) => [p.id as string, p]));

  const projectRows: Cell[][] = P.map((p) => {
    const money = projectMoney(
      p.budget_inr,
      L.filter((l) => l.project_id === p.id),
      (donations ?? []).filter((d) => d.project_id === p.id),
      (expenses ?? []).filter((e) => e.project_id === p.id),
    );
    const mine = M.filter((m) => m.project_id === p.id);
    const count = (s: MilestoneRow["status"]) => mine.filter((m) => m.status === s).length;
    return [
      p.program, donorsOf(p.id), p.title, p.location, PROJECT_STATUS[p.status as keyof typeof PROJECT_STATUS] ?? p.status,
      p.start_date, p.end_date, money.budget, money.committed, money.received, money.spent, money.utilisation,
      mine.length, count("complete"), count("on_track"), count("at_risk"), count("delayed"),
      team(p.id, "partnerships"), team(p.id, "operations"),
    ];
  });

  // Monthly approved progress per line item, like the "Detailed Projects" tabs (Apr → Mar)
  const months = fyMonths();
  const perMonth = new Map<string, number>();
  for (const u of (approved ?? []) as { milestone_id: string; metric_value: string | null; created_at: string }[]) {
    const k = `${u.milestone_id}|${u.created_at.slice(0, 7)}`;
    perMonth.set(k, (perMonth.get(k) ?? 0) + toNum(u.metric_value));
  }
  const itemRows: Cell[][] = M.sort((a, b) => a.project_title.localeCompare(b.project_title) || (a.due_date ?? "").localeCompare(b.due_date ?? "")).map((m) => [
    donorsOf(m.project_id) || m.donor_name, m.project_title, projectOf.get(m.project_id)?.location ?? null, m.title, m.scope_label,
    m.metric_name, m.metric_unit, m.start_date, m.due_date, m.target_value ?? m.target_text, m.approved_actual ?? m.approved_text,
    m.progress, STATUS_LABEL[m.status] ?? m.status, m.pending_updates || null,
    ...months.map((mo) => perMonth.get(`${m.milestone_id}|${mo.key}`) ?? null),
  ]);

  return [
    {
      name: "Projects",
      note: `Nirmaan CSR Tracker · live projects · downloaded ${today()} · money in rupees; utilisation = spent ÷ budget`,
      columns: [
        { header: "Programme", width: 20 }, { header: "Donors (lead first)", width: 34 }, { header: "Project", width: 40 },
        { header: "Location", width: 24 }, { header: "Status", width: 12 }, { header: "Start", type: "date", width: 13 },
        { header: "End", type: "date", width: 13 }, { header: "Budget", type: "inr", width: 14 }, { header: "Committed", type: "inr", width: 14 },
        { header: "Received", type: "inr", width: 14 }, { header: "Spent", type: "inr", width: 14 }, { header: "Utilisation", type: "percent", width: 12 },
        { header: "Line items", type: "number" }, { header: "Complete", type: "number" }, { header: "On track", type: "number" },
        { header: "At risk", type: "number" }, { header: "Delayed", type: "number" }, { header: "Partnerships", width: 24 }, { header: "Operations", width: 24 },
      ],
      rows: projectRows,
    },
    {
      name: "Line items",
      note: `MoU line items with approved progress only; monthly columns = approved figures by month reported (FY ${months[0].label} to ${months[11].label})`,
      columns: [
        { header: "Donor(s)", width: 30 }, { header: "Project", width: 36 }, { header: "Location", width: 22 }, { header: "Line item as per MoU", width: 40 },
        { header: "Where", width: 20 }, { header: "Measure", width: 20 }, { header: "Unit", width: 10 }, { header: "Start", type: "date", width: 13 },
        { header: "End", type: "date", width: 13 }, { header: "Target", type: "number", width: 11 }, { header: "Achieved (approved)", type: "number", width: 14 },
        { header: "Progress", type: "percent", width: 10 }, { header: "RAG status", width: 18 }, { header: "Awaiting approval", type: "number", width: 12 },
        ...months.map((mo) => ({ header: mo.label, type: "number" as const, width: 9 })),
      ],
      rows: itemRows,
    },
  ];
}

async function financeSheets(supabase: Supabase, donorId: string | null): Promise<Sheet[]> {
  let dq = supabase.from("donations").select("received_on, amount_inr, reference, note, recorded_by, donor_id, donors(name), projects(title)").order("received_on", { ascending: false });
  let eq = supabase.from("expenses").select("spent_on, amount_inr, category, description, recorded_by, donor_id, donors(name), projects(title)").order("spent_on", { ascending: false });
  let lq = supabase.from("project_donors").select("project_id, donor_id, committed_inr, commitment_ends_on, is_lead, donors(name), projects(title, is_reference)");
  if (donorId) {
    dq = dq.eq("donor_id", donorId);
    eq = eq.eq("donor_id", donorId);
    lq = lq.eq("donor_id", donorId);
  }
  const [{ data: donations }, { data: expenses }, { data: links }, { data: allDonations }] = await Promise.all([
    dq,
    eq,
    lq,
    supabase.from("donations").select("project_id, donor_id, amount_inr"),
  ]);
  type Named = { donors: { name: string } | null; projects: { title: string } | null; recorded_by: string };
  const D = (donations ?? []) as unknown as (Named & { received_on: string; amount_inr: string; reference: string | null; note: string | null })[];
  const E = (expenses ?? []) as unknown as (Named & { spent_on: string; amount_inr: string; category: string; description: string | null })[];
  const Lk = ((links ?? []) as unknown as {
    project_id: string; donor_id: string; committed_inr: string | null; commitment_ends_on: string | null; is_lead: boolean;
    donors: { name: string } | null; projects: { title: string; is_reference: boolean } | null;
  }[]).filter((l) => !l.projects?.is_reference);
  const names = await namesFor(supabase, [...D, ...E].map((r) => r.recorded_by));

  return [
    {
      name: "Commitments",
      note: `What each donor committed per project, what has arrived and what is still due · downloaded ${today()}`,
      columns: [
        { header: "Donor", width: 28 }, { header: "Project", width: 40 }, { header: "Role" }, { header: "Committed", type: "inr", width: 14 },
        { header: "Commitment ends", type: "date", width: 15 }, { header: "Received", type: "inr", width: 14 }, { header: "Still due", type: "inr", width: 14 },
      ],
      rows: Lk.map((l) => {
        const received = (allDonations ?? []).filter((d) => d.project_id === l.project_id && d.donor_id === l.donor_id).reduce((s, d) => s + toNum(d.amount_inr), 0);
        const committed = toNum(l.committed_inr);
        return [l.donors?.name, l.projects?.title, l.is_lead ? "Lead donor" : "Co-funder", committed, l.commitment_ends_on, received, Math.max(committed - received, 0)];
      }),
    },
    {
      name: "Money received",
      columns: [
        { header: "Received on", type: "date", width: 13 }, { header: "Donor", width: 28 }, { header: "Project", width: 40 }, { header: "Amount", type: "inr", width: 14 },
        { header: "Reference (UTR / cheque)", width: 22 }, { header: "Note", width: 30 }, { header: "Recorded by", width: 20 },
      ],
      rows: D.map((d) => [d.received_on, d.donors?.name, d.projects?.title, toNum(d.amount_inr), d.reference, d.note, names.get(d.recorded_by) ?? null]),
    },
    {
      name: "Spending",
      columns: [
        { header: "Spent on", type: "date", width: 13 }, { header: "Project", width: 40 }, { header: "Category", width: 20 }, { header: "Amount", type: "inr", width: 14 },
        { header: "Paid from donor", width: 26 }, { header: "Description", width: 36 }, { header: "Recorded by", width: 20 },
      ],
      rows: E.map((e) => [
        e.spent_on, e.projects?.title, EXPENSE_CATEGORIES[e.category as keyof typeof EXPENSE_CATEGORIES] ?? e.category, toNum(e.amount_inr),
        e.donors?.name ?? null, e.description, names.get(e.recorded_by) ?? null,
      ]),
    },
  ];
}

async function donorSheets(supabase: Supabase): Promise<Sheet[]> {
  const [{ data: donors }, { data: links }, { data: donations }] = await Promise.all([
    supabase.from("donors").select("id, name, funding_type, contact_person, contact_email, phone, address").order("name"),
    supabase.from("project_donors").select("donor_id, committed_inr, projects(title, is_reference)"),
    supabase.from("donations").select("donor_id, amount_inr"),
  ]);
  const L = (links ?? []) as unknown as { donor_id: string; committed_inr: string | null; projects: { title: string; is_reference: boolean } | null }[];
  return [
    {
      name: "Donors",
      note: `Donor directory · downloaded ${today()} · contains contact details: share only inside Nirmaan`,
      columns: [
        { header: "Donor", width: 30 }, { header: "Funding type", width: 16 }, { header: "Contact person", width: 22 }, { header: "Email", width: 28 },
        { header: "Phone", width: 16 }, { header: "Address", width: 34 }, { header: "Projects", width: 44 }, { header: "Committed", type: "inr", width: 14 },
        { header: "Received", type: "inr", width: 14 },
      ],
      rows: (donors ?? []).map((d) => {
        const mine = L.filter((l) => l.donor_id === d.id && !l.projects?.is_reference);
        return [
          d.name, FUNDING_TYPES[d.funding_type as keyof typeof FUNDING_TYPES] ?? d.funding_type, d.contact_person, d.contact_email, d.phone, d.address,
          mine.map((l) => l.projects?.title).join(", "), mine.reduce((s, l) => s + toNum(l.committed_inr), 0),
          (donations ?? []).filter((x) => x.donor_id === d.id).reduce((s, x) => s + toNum(x.amount_inr), 0),
        ];
      }),
    },
  ];
}

export async function GET(request: NextRequest) {
  const { supabase, ctx } = await getSession();
  if (ctx.isDonorOnly) return NextResponse.json({ error: "Downloads are for Nirmaan staff." }, { status: 403 });

  const type = request.nextUrl.searchParams.get("type");
  const donorParam = request.nextUrl.searchParams.get("donor");
  const donorId = donorParam && /^[0-9a-f-]{36}$/i.test(donorParam) ? donorParam : null;

  let sheets: Sheet[];
  let name: string;
  if (type === "portfolio") {
    sheets = await portfolioSheets(supabase);
    name = "nirmaan-portfolio";
  } else if (type === "finance") {
    sheets = await financeSheets(supabase, donorId);
    name = donorId ? "nirmaan-donor-finance" : "nirmaan-finance";
  } else if (type === "donors") {
    sheets = donorId ? await financeSheets(supabase, donorId) : await donorSheets(supabase);
    name = donorId ? "nirmaan-donor" : "nirmaan-donors";
  } else {
    return NextResponse.json({ error: "Unknown download type." }, { status: 400 });
  }

  const file = buildXlsx(sheets);
  return new NextResponse(Buffer.from(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${name}-${today()}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}

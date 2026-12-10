/**
 * Loads Nirmaan's Ops tracker workbook (FY 2025-26) into the app, with every date moved forward one
 * year (so it reads as the current FY 2026-27).
 *
 *   npm run import:ops                      -> dry run: reads the workbook, prints what it would load
 *   npm run import:ops -- --apply           -> loads it (adds to what's there)
 *   npm run import:ops -- --apply --replace -> first removes what the previous run loaded
 *
 * Input:  data/private/nirmaan-ops-fy2526.xlsx — Nirmaan's internal data. Git-ignored: never commit it.
 * Output: data/private/ops-import-manifest.json — ids this run created (used by --replace).
 *
 * What is loaded: donors (companies), one project per school/village/centre (vertical, place,
 * beneficiaries, type, started FY, Red/Amber/Green + reason), the MoU line items (agreed), the
 * Apr–Mar notes as approved monthly updates (only months up to today), Skills training/placement
 * figures, and the Reports Status sheet ("Yes" = report sent).
 *
 * Privacy: staff names, phone numbers and the Remarks columns are NOT loaded. Names found in those
 * columns are also removed from any note that is loaded, along with phone numbers, emails and long
 * ID-like numbers. The Team tracker, Events and Volunteering sheets are skipped.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { excelDate, readXlsx, type Cell, type Sheet } from "./lib/xlsx";

config({ path: ".env.local", quiet: true });

const WORKBOOK = "data/private/nirmaan-ops-fy2526.xlsx";
const MANIFEST = "data/private/ops-import-manifest.json";
const apply = process.argv.includes("--apply");
const replace = process.argv.includes("--replace");
const SHIFT_YEARS = 1;
const FY_LABEL = "FY 2026-27";
const FY_START = "2026-04-01";
const FY_END = "2027-03-31";
const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
const now = new Date();
const THIS_MONTH = `${now.toISOString().slice(0, 7)}-01`;

/** FY month index (0 = April) → first day of that month, after the shift. */
const monthStart = (i: number) => {
  const y = 2025 + SHIFT_YEARS + (i >= 9 ? 1 : 0);
  return `${y}-${String(((i + 3) % 12) + 1).padStart(2, "0")}-01`;
};

const VERTICALS = [
  { sheet: "Edu", vertical: "holistic_education", ops: "ops1", reports: "Education" },
  { sheet: "Skills", vertical: "economic_empowerment", ops: "ops2", reports: "Skills" },
  { sheet: "DEIHIC", vertical: "community_development", ops: "ops2", reports: "DEI/HIC" },
  { sheet: "Health", vertical: "health_wellbeing", ops: "ops3", reports: "Health" },
  { sheet: "Environment", vertical: "environment_sustainability", ops: "ops3", reports: "Environment" },
  { sheet: "Rural Devt", vertical: "rural_development", ops: "ops3", reports: "Rural Development" },
  { sheet: "DR", vertical: "disaster_relief", ops: "ops3", reports: "DR" },
] as const;
/** Rahul (pship2) is Partnerships on these verticals, Priya (pship1) on everything. */
const PSHIP2_VERTICALS = new Set(["environment_sustainability", "rural_development"]);

// ------------------------------------------------------------------------------------ text helpers
const s = (c: Cell) => (c == null ? "" : String(c).replace(/\s+/g, " ").trim());
const norm = (c: Cell) => s(c).toLowerCase().replace(/[^a-z0-9]/g, "");
const isCaps = (t: string) => /[A-Z]/.test(t) && t === t.toUpperCase();
const SMALL = new Set(["of", "in", "and", "for", "the", "to", "a", "at", "on"]);
/** ALL-CAPS → Title Case, keeping short acronyms (HSBC, CGI, IT, ETC) as they are. */
function tidyCaps(t: string): string {
  if (!isCaps(t)) return t;
  return t
    .split(" ")
    .map((w, i) => {
      const letters = w.replace(/[^A-Za-z]/g, "");
      if (letters.length <= 4 && letters.length > 1 && !SMALL.has(letters.toLowerCase())) return w;
      const lw = w.toLowerCase();
      return i > 0 && SMALL.has(lw) ? lw : lw.charAt(0).toUpperCase() + lw.slice(1);
    })
    .join(" ");
}
const FIXES: [RegExp, string][] = [
  [/\bProogram\b/gi, "Program"],
  [/\bFamiliy\b/gi, "Family"],
  [/\bTelangna\b/gi, "Telangana"],
  [/\bMaharatsra\b/gi, "Maharashtra"],
  [/\bAgriculute\b/gi, "Agriculture"],
  [/\bAssesments\b/gi, "Assessments"],
  [/\bFinacial\b/gi, "Financial"],
];
const fix = (t: string) => FIXES.reduce((acc, [re, to]) => acc.replace(re, to), t);
const clean = (c: Cell) => fix(tidyCaps(s(c)));
const ABBREV: Record<string, string> = { stp: "School Transformation Program", vap: "Village Adoption Program" };
const DISTRICT: Record<string, string> = { rr: "Ranga Reddy" };

function lev(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = t;
    }
  }
  return d[b.length];
}
const similar = (a: string, b: string) =>
  a === b || (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) || (Math.min(a.length, b.length) >= 6 && lev(a, b) <= 2);

// ------------------------------------------------------------------------------------ dates
const MONTH_NO: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** A workbook date (serial number or text like "26th October 2025", "20-02-2026") → ISO, unshifted. */
function parseDate(c: Cell): string | null {
  if (typeof c === "number") return excelDate(c);
  const t = s(c).toLowerCase();
  let m = /^(\d{1,2})(?:st|nd|rd|th|s)?\s+([a-z]{3})[a-z]*\.?\s+(\d{4})$/.exec(t);
  if (m && MONTH_NO[m[2]]) return iso(+m[3], MONTH_NO[m[2]], +m[1]);
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/.exec(t);
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  return null;
}
function iso(y: number, mo: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || y < 2015 || y > 2032) return null;
  return dt.toISOString().slice(0, 10);
}
function shift(date: string | null): string | null {
  if (!date) return null;
  const dt = new Date(`${date}T00:00:00Z`);
  dt.setUTCFullYear(dt.getUTCFullYear() + SHIFT_YEARS);
  return dt.toISOString().slice(0, 10);
}
/** "FY 2024-25", "2025", "APR'25 TO MAR'26", a date… → shifted "FY yyyy-yy", or null. */
function startedFy(c: Cell): string | null {
  let y: number | null = null;
  if (typeof c === "number") {
    const d = excelDate(c);
    if (d) y = +d.slice(0, 4) - (+d.slice(5, 7) < 4 ? 1 : 0);
  } else {
    const t = s(c);
    const m =
      /(20\d{2})\s*[-–]\s*\d{2,4}/.exec(t) ?? /FY\s*'?(\d{2})\s*[-–]\s*\d{2}/i.exec(t) ?? /(20\d{2})/.exec(t) ?? /[a-z]{3}\s*'\s*(\d{2})\b/i.exec(t) ?? /[a-z]{3}(\d{2})\b/i.exec(t);
    if (m) y = m[1].length === 2 ? 2000 + +m[1] : +m[1];
  }
  if (y == null || y < 2015 || y > 2030) return null;
  const sy = y + SHIFT_YEARS;
  return `FY ${sy}-${String((sy + 1) % 100).padStart(2, "0")}`;
}

// ------------------------------------------------------------------------------------ privacy
const STOP = new Set(["the", "and", "team", "sir", "madam", "project", "lead", "manager", "centre", "center", "ngo", "csr", "not", "yet", "all", "hyderabad", "bengalore", "bangalore"]);
let nameRe: RegExp | null = null;
function buildNameFilter(wb: Map<string, Sheet>) {
  const PERSONAL = /project lead|vertical lead|partnership(s)? manager|finance poc|center manager|centre manager|^name$|partnership poc|operations poc/i;
  const tokens = new Set<string>();
  for (const [, rows] of wb) {
    for (let h = 0; h < Math.min(rows.length, 4); h++) {
      rows[h].forEach((head, col) => {
        if (!PERSONAL.test(s(head))) return;
        for (const r of rows.slice(h + 1)) {
          for (const w of s(r[col]).split(/[^A-Za-z]+/)) {
            if (w.length >= 3 && !STOP.has(w.toLowerCase())) tokens.add(w.toLowerCase());
          }
        }
      });
    }
  }
  const alt = [...tokens].sort((a, b) => b.length - a.length).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  nameRe = new RegExp(`\\b(?:(?:Dr|Mr|Ms|Mrs)\\.?\\s+)?(?:${alt.join("|")})(?:\\s+(?:${alt.join("|")}))*\\b(?:\\s+(?:sir|garu|madam))?`, "gi");
  return tokens.size;
}
let scrubbed = 0;
const scrubSamples: string[] = [];
function scrub(text: string): string {
  let t = text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email removed]")
    .replace(/(?:\+?91[\s-]?)?\b[6-9]\d{9}\b/g, "[phone removed]")
    .replace(/\b\d{4}\s?\d{4}\s?\d{4}\b/g, "[number removed]");
  if (nameRe) t = t.replace(nameRe, "a team member");
  // Other people named in notes ("Ravi Kumar, the lab instructor, …"): drop a capitalised name that
  // is followed within a few words by a role
  const ROLE = /^(?:[\w&.-]+\s+){0,3}(?:instructor|teacher|trainer|student|coordinator|principal|headmaster|headmistress|hm|volunteer|mentor|beneficiary|sarpanch|doctor|nurse|warden|parent)s?\b/i;
  const NOT_NAME = /^(?:The|Our|A|An|This|That|One|Two|Three|Each|Every|All|School|Project|Lab|Team|Donor)\b/;
  t = t.replace(/\b(?:(?:Mr|Ms|Mrs|Dr)\.?\s+)?[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2},\s+/g, (m, offset: number, whole: string) =>
    ROLE.test(whole.slice(offset + m.length)) && !NOT_NAME.test(m) ? "" : m,
  );
  if (t !== text) {
    t = t.replace(/^\s*[a-z]/, (c) => c.toUpperCase());
    scrubbed++;
    scrubSamples.push(t.slice(0, 90));
  }
  return t;
}

// ------------------------------------------------------------------------------------ parse
interface Item {
  title: string; kind: "number" | "deliverable"; start: string | null; due: string | null;
  statusA: string; statusB: string; notes: { month: number; text: string; row: number }[];
  target?: number | null; monthly?: { month: number; value: number; label?: string }[]; metric?: { name: string; unit: string };
}
interface Proj {
  sheet: string; vertical: string; ops: string; row: number; donor: string; projectName: string; location: string;
  district: string; state: string; rag: string; reason: string; items: Item[];
  program?: string; beneficiaries?: number | null; type?: string | null; startedFy?: string | null; dashStatus?: string;
}

const findHeader = (rows: Sheet) => rows.findIndex((r) => r.slice(0, 4).some((c) => /^donor/i.test(s(c))));
const colOf = (H: string[], ...res: RegExp[]) => {
  for (const re of res) {
    const i = H.findIndex((h) => re.test(h));
    if (i >= 0) return i;
  }
  return -1;
};

function parseDetailed(rows: Sheet, v: (typeof VERTICALS)[number]): Proj[] {
  const hi = findHeader(rows);
  const H = rows[hi].map(s);
  const c = {
    donor: colOf(H, /^donor/i), project: colOf(H, /^project name/i),
    location: colOf(H, /school name/i, /hospital/i, /village name/i, /location name/i, /project location/i),
    district: colOf(H, /^district$/i, /^location$/i), state: colOf(H, /^state$/i),
    rag: colOf(H, /^rag status$/i), reason: colOf(H, /^reason$/i), item: colOf(H, /line items/i),
    start: colOf(H, /^start date$/i), end: colOf(H, /^end date$/i),
  };
  const monthCols = H.map((h, i) => (Number(h) > 45000 && Number(h) < 47000 ? i : -1)).filter((i) => i >= 0).slice(0, 12);
  const out: Proj[] = [];
  let cur: Proj | null = null;
  let last = { donor: "", project: "", start: null as string | null, end: null as string | null };
  rows.slice(hi + 1).forEach((r, k) => {
    const rowNo = hi + 2 + k;
    if (!r.some((x) => x != null)) return;
    if (r[0] != null && (r[c.donor] != null || r[c.project] != null || r[c.location] != null)) {
      last = { donor: s(r[c.donor]) || last.donor, project: s(r[c.project]) || last.project, start: null, end: null };
      cur = {
        sheet: v.sheet, vertical: v.vertical, ops: v.ops, row: rowNo, donor: last.donor, projectName: last.project,
        location: s(r[c.location]), district: c.district >= 0 ? s(r[c.district]) : "", state: c.state >= 0 ? s(r[c.state]) : "",
        rag: s(r[c.rag]), reason: c.reason >= 0 ? s(r[c.reason]) : "", items: [],
      };
      out.push(cur);
    }
    const title = s(r[c.item]).replace(/^\(?\d{1,2}\s*[.)\-:]\s*/, "").trim();
    if (!cur || !title) return;
    const start = parseDate(r[c.start]) ?? last.start; // merged date cells repeat down the block
    const end = parseDate(r[c.end]) ?? last.end;
    last.start = start;
    last.end = end;
    (cur as Proj).items.push({
      title, kind: "deliverable", start, due: end, statusA: s(r[c.item + 1]), statusB: s(r[c.end + 1]),
      notes: monthCols
        .map((col, month) => ({ month, text: s(r[col]), row: rowNo }))
        .filter((n) => n.text && !/^(-|na|n\/a|0)$/i.test(n.text)),
    });
  });
  return out;
}

function parseSkills(rows: Sheet, v: (typeof VERTICALS)[number]): Proj[] {
  const hi = findHeader(rows);
  // Row 1: month groups (Excel dates) and quarter totals ("Q1 (April-June)"…); each group is
  // [training target, training achieved, placement target, placement achieved]
  const groups = rows[0].map((h, i) => (typeof h === "number" && h > 45000 && h < 47000 ? i : -1)).filter((i) => i >= 0).slice(0, 12);
  const quarters = rows[0].map((h, i) => (/^q[1-4]\b/i.test(s(h)) ? i : -1)).filter((i) => i >= 0).slice(0, 4);
  const n = (x: Cell) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return rows.slice(hi + 1).flatMap((r, k): Proj[] => {
    if (r[0] == null || r[1] == null) return [];
    const trainT = n(r[10]), placeT = n(r[12]);
    const mk = (title: string, metric: string, target: number | null, offset: number): Item => ({
      title, kind: "number", start: FY_START, due: FY_END, statusA: "", statusB: "", notes: [], target: target && target > 0 ? target : null,
      metric: { name: metric, unit: "people" },
      // Quarter totals are complete in the sheet (monthly cells often aren't): one figure per quarter,
      // dated to the quarter's last month; fall back to the sum of that quarter's monthly cells
      monthly: [0, 1, 2, 3]
        .map((q) => {
          const total = quarters[q] != null ? n(r[quarters[q] + offset]) : null;
          const sum = groups.slice(q * 3, q * 3 + 3).reduce((a, col) => a + (n(r[col + offset]) ?? 0), 0);
          return { month: q * 3 + 2, value: total ?? sum, label: `Q${q + 1}` };
        })
        .filter((x) => x.value > 0),
    });
    return [{
      sheet: v.sheet, vertical: v.vertical, ops: v.ops, row: hi + 2 + k, donor: s(r[1]), projectName: s(r[2]) || s(r[3]),
      location: s(r[7]) || s(r[3]), district: s(r[8]), state: s(r[6]), rag: s(r[9]), reason: "",
      items: [
        mk(trainT ? `Train ${trainT} candidates` : "Candidates trained", "Candidates trained", trainT, 1),
        mk(placeT ? `Place ${placeT} candidates in jobs` : "Candidates placed", "Candidates placed", placeT, 3),
      ],
    }];
  });
}

function enrichFromDashboard(projects: Proj[], rows: Sheet) {
  const hi = findHeader(rows);
  const H = rows[hi].map(s);
  const c = {
    donor: colOf(H, /^donor/i), program: colOf(H, /^program$/i), project: colOf(H, /^project name/i),
    location: colOf(H, /school name/i, /hospital/i, /project location/i, /location name/i, /village/i),
    district: colOf(H, /^district$/i), state: colOf(H, /^state$/i),
    ben: colOf(H, /no\.? ?of (students|benificiaries|beneficiaries)/i), fy: colOf(H, /started financial year/i),
    type: colOf(H, /^type/i), status: colOf(H, /^status$/i),
  };
  const free = new Set(projects);
  let matched = 0;
  for (const r of rows.slice(hi + 1)) {
    if (r[c.donor] == null) continue;
    const d = norm(r[c.donor]), l = norm(r[c.location]);
    const pool = [...free].filter((p) => norm(p.donor) === d);
    const p = pool.find((p) => norm(p.location) === l) ?? pool.find((p) => similar(norm(p.location), l));
    if (!p) continue;
    free.delete(p);
    matched++;
    p.program = c.program >= 0 ? s(r[c.program]) : undefined;
    if (c.project >= 0 && s(r[c.project])) p.projectName = s(r[c.project]);
    p.district ||= s(r[c.district]);
    p.state ||= s(r[c.state]);
    p.beneficiaries = typeof r[c.ben] === "number" ? Math.round(r[c.ben] as number) : null;
    p.startedFy = startedFy(r[c.fy]);
    const t = s(r[c.type]).toLowerCase();
    p.type = /renew/.test(t) ? "renewal" : /multi/.test(t) ? "multi_year" : /new/.test(t) ? "new" : null;
    p.dashStatus = s(r[c.status]).toLowerCase();
  }
  return matched;
}

// ------------------------------------------------------------------------------------ mapping
function itemOutcome(it: Item): "completed" | "delayed" | "on_track" | null {
  const a = it.statusA.toLowerCase(), b = it.statusB.toLowerCase();
  if (a.includes("completed") || b === "completed") return "completed";
  if (a.includes("didn't end") || a.includes("didn't start")) return "delayed";
  if (a.includes("on track") || b === "in progress") return "on_track";
  return null;
}
const OUTCOME_NOTE: Record<string, string> = {
  completed: "Line item completed (Ops tracker).",
  delayed: "Flagged red in the Ops tracker: not on schedule.",
  on_track: "In progress (Ops tracker).",
};
function ragOf(p: Proj): { rag: string | null; status: "active" | "completed"; reason: string | null } {
  const r = p.rag.toLowerCase();
  if (r === "completed" || /complet/.test(p.dashStatus ?? "")) return { rag: null, status: "completed", reason: null };
  const rag = r === "red" ? "red" : r === "amber" ? "amber" : r === "green" ? "green" : null;
  let reason = p.reason ? scrub(p.reason).slice(0, 500) : null;
  if ((rag === "red" || rag === "amber") && (!reason || reason.length < 5)) {
    const late = p.items.filter((i) => itemOutcome(i) === "delayed").length;
    reason = late ? `${late} line item${late === 1 ? " is" : "s are"} behind schedule (Ops tracker).` : "Marked in the Ops tracker; reason not recorded.";
  }
  return { rag, status: "active", reason: rag === "green" ? null : reason };
}
const projectTitle = (p: Proj) => {
  const name = fix(tidyCaps(ABBREV[norm(p.projectName)] ?? p.projectName)) || "Project";
  const place = clean(p.location);
  return (place && norm(place) !== norm(name) ? `${name} — ${place}` : name).slice(0, 200);
};

// ------------------------------------------------------------------------------------ main
async function main() {
  if (!existsSync(WORKBOOK)) throw new Error(`Workbook not found: ${WORKBOOK}`);
  const wb = readXlsx(WORKBOOK);
  const nameTokens = buildNameFilter(wb);

  const projects: Proj[] = [];
  for (const v of VERTICALS) {
    const det = wb.get(`${v.sheet} - Detailed Projects`);
    const dash = wb.get(`${v.sheet} - Dashboard`);
    if (!det) throw new Error(`Missing sheet: ${v.sheet} - Detailed Projects`);
    const ps = v.sheet === "Skills" ? parseSkills(det, v) : parseDetailed(det, v);
    const matched = dash ? enrichFromDashboard(ps, dash) : 0;
    console.log(`${v.sheet.padEnd(12)} ${String(ps.length).padStart(4)} projects, ${String(ps.reduce((a, p) => a + p.items.length, 0)).padStart(5)} line items, dashboard facts for ${matched}`);
    projects.push(...ps);
  }

  // Donors (dedupe case-insensitively)
  const donorNames = new Map<string, string>();
  for (const p of projects) if (!donorNames.has(norm(p.donor))) donorNames.set(norm(p.donor), clean(p.donor));

  // Build rows (no DB yet) so the dry run shows exactly what would be written
  let notes = 0, futureSkipped = 0, figures = 0, outcomes = 0;
  const plan = projects.map((p) => {
    const { rag, status, reason } = ragOf(p);
    const items = p.items.map((it) => {
      let start = it.kind === "number" ? it.start : shift(it.start);
      let due = it.kind === "number" ? it.due : shift(it.due);
      if (start && due && due < start) [start, due] = [due, start];
      const title = scrub(fix(tidyCaps(it.title))).slice(0, 200).padEnd(3, ".");
      const updates: Record<string, unknown>[] = [];
      for (const nt of it.notes) {
        const pm = monthStart(nt.month);
        if (pm > THIS_MONTH) { futureSkipped++; continue; }
        updates.push({ value_form: "status", note: scrub(nt.text).slice(0, 2000), period_month: pm, locator: `${p.sheet} - Detailed Projects, row ${nt.row}, ${MONTHS[nt.month]}` });
        notes++;
      }
      for (const m of it.monthly ?? []) {
        const pm = monthStart(m.month);
        if (pm > THIS_MONTH) { futureSkipped++; continue; }
        updates.push({ value_form: "exact", metric_value: m.value, period_month: pm, note: m.label ? `${m.label} total (Ops tracker).` : null, locator: `${p.sheet} - Detailed Projects, row ${p.row}, ${m.label ?? MONTHS[m.month]}` });
        figures++;
      }
      const outcome = it.kind === "deliverable" ? itemOutcome(it) : null;
      if (outcome) {
        const dueMonth = due ? `${due.slice(0, 7)}-01` : THIS_MONTH;
        updates.push({ value_form: "status", reported_status: outcome, note: OUTCOME_NOTE[outcome], period_month: dueMonth < THIS_MONTH ? dueMonth : THIS_MONTH, locator: `${p.sheet} - Detailed Projects, status columns` });
        outcomes++;
      }
      return { title, kind: it.kind, start, due, target: it.target ?? null, metric: it.metric, updates };
    });
    const starts = items.map((i) => i.start).filter(Boolean).sort() as string[];
    const dues = items.map((i) => i.due).filter(Boolean).sort() as string[];
    const start_date = starts[0] ?? null;
    let end_date = dues.at(-1) ?? null;
    if (start_date && end_date && end_date < start_date) end_date = start_date;
    const state = clean(p.state);
    return {
      p, items,
      row: {
        program: fix(tidyCaps(p.program || ABBREV[norm(p.projectName)] || p.projectName || "Programme")).slice(0, 120),
        title: projectTitle(p), location: clean(p.location) || null,
        district: DISTRICT[norm(p.district)] ?? (clean(p.district) || null), state: state || null,
        vertical: p.vertical, project_type: p.type ?? null, beneficiaries: p.beneficiaries ?? null, started_fy: p.startedFy ?? null,
        status, rag, rag_reason: reason, start_date, end_date, seeking_funding: false, is_reference: false,
      },
    };
  });

  const reportsPlan = planReports(wb, plan);
  console.log(`\nTotal: ${plan.length} projects, ${donorNames.size} donors, ${plan.reduce((a, x) => a + x.items.length, 0)} line items`);
  console.log(`Updates: ${notes} monthly notes, ${figures} Skills monthly figures, ${outcomes} line-item statuses; ${futureSkipped} future-month cells skipped`);
  console.log(`Reports Status: ${reportsPlan.rows.length} "Yes" reports matched to projects (${reportsPlan.unmatched} sheet rows unmatched, ${reportsPlan.future} future periods skipped)`);
  console.log(`Privacy: ${nameTokens} name words block-listed; ${scrubbed} text cells had names/numbers removed`);
  const rag = plan.reduce<Record<string, number>>((a, x) => ((a[x.row.status === "completed" ? "completed" : x.row.rag ?? "none"] = (a[x.row.status === "completed" ? "completed" : x.row.rag ?? "none"] ?? 0) + 1), a), {});
  console.log("Status mix:", JSON.stringify(rag));
  if (process.env.DEBUG_IMPORT) {
    for (const x of plan.filter((_, i) => i % 41 === 0)) {
      const r = x.row, it = x.items[0];
      console.log("  ·", JSON.stringify({ t: r.title, prog: r.program, d: r.district, st: r.state, fy: r.started_fy, ty: r.project_type, ben: r.beneficiaries, rag: r.rag, items: x.items.length, first: it?.title, dates: [it?.start, it?.due], ups: it?.updates.length }));
    }
    console.log("  scrubbed samples:", JSON.stringify(scrubSamples.slice(0, 11)));
  }
  if (!apply) {
    console.log("\nDry run only. Re-run with --apply to load it.");
    return;
  }

  // ------------------------------------------------------------------ write
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const insert = async (table: string, rows: Record<string, unknown>[], select = "id") => {
    const out: { id: string }[] = [];
    for (let i = 0; i < rows.length; i += 400) {
      const { data, error } = await db.from(table).insert(rows.slice(i, i + 400) as never).select(select);
      if (error) throw new Error(`${table}: ${error.message}`);
      out.push(...(data as unknown as { id: string }[]));
    }
    return out;
  };

  if (existsSync(MANIFEST)) {
    if (!replace) throw new Error(`An earlier import exists (${MANIFEST}). Use --replace to remove it first.`);
    const old = JSON.parse(readFileSync(MANIFEST, "utf8")) as { projectIds: string[]; donorIds: string[]; sourceId?: string };
    for (let i = 0; i < old.projectIds.length; i += 200) {
      const { error } = await db.from("projects").delete().in("id", old.projectIds.slice(i, i + 200));
      if (error) throw new Error(`remove projects: ${error.message}`);
    }
    for (const id of old.donorIds) await db.from("donors").delete().eq("id", id); // fails quietly if still in use
    if (old.sourceId) await db.from("sources").delete().eq("id", old.sourceId);
    console.log(`Removed the previous import (${old.projectIds.length} projects).`);
  }

  const { data: users, error: ue } = await db.auth.admin.listUsers({ perPage: 1000 });
  if (ue) throw ue;
  const uid = (k: string) => {
    const u = users.users.find((x) => x.email === `${k}@demo.nirmaan.test`);
    if (!u) throw new Error(`Demo user ${k} not found — run npm run seed first`);
    return u.id;
  };

  // Donors: reuse an existing donor with the same name, else create
  const { data: existing } = await db.from("donors").select("id, name");
  const donorId = new Map<string, string>((existing ?? []).map((d) => [norm(d.name), d.id]));
  const newDonors = [...donorNames].filter(([k]) => !donorId.has(k)).map(([, name]) => ({ name, funding_type: "domestic" }));
  const createdDonors = await insert("donors", newDonors, "id, name");
  for (const d of createdDonors as unknown as { id: string; name: string }[]) donorId.set(norm(d.name), d.id);

  const [source] = await insert("sources", [{ publisher: "Nirmaan", title: "Ops tracker FY 2025-26 (dates shown one year later)", type: "internal_tracker" }]);

  const projRows = plan.map((x) => ({ ...x.row, donor_id: donorId.get(norm(x.p.donor)) }));
  const createdProjects = await insert("projects", projRows);
  const projectIds = createdProjects.map((p) => p.id);
  writeFileSync(MANIFEST, JSON.stringify({ importedAt: new Date().toISOString(), projectIds, donorIds: createdDonors.map((d) => d.id), sourceId: source.id }, null, 1));
  console.log(`Inserted ${projectIds.length} projects`);

  // Access: Priya on everything, Rahul on two verticals, Ops by vertical
  const members: Record<string, unknown>[] = [];
  plan.forEach((x, i) => {
    members.push({ project_id: projectIds[i], user_id: uid("pship1"), role: "partnerships" });
    if (PSHIP2_VERTICALS.has(x.p.vertical)) members.push({ project_id: projectIds[i], user_id: uid("pship2"), role: "partnerships" });
    members.push({ project_id: projectIds[i], user_id: uid(x.p.ops), role: "operations" });
  });
  for (let i = 0; i < members.length; i += 500) {
    const { error } = await db.from("project_members").insert(members.slice(i, i + 500) as never);
    if (error) throw new Error(`project_members: ${error.message}`);
  }

  // Metrics: one "Deliverable" metric per project + Skills number metrics
  const metricRows: Record<string, unknown>[] = [];
  const metricIndex: number[][] = [];
  plan.forEach((x, i) => {
    const idx: number[] = [];
    let deliverable = -1;
    for (const it of x.items) {
      if (it.kind === "deliverable") {
        if (deliverable < 0) { deliverable = metricRows.length; metricRows.push({ project_id: projectIds[i], name: "Deliverable", unit: "done" }); }
        idx.push(deliverable);
      } else {
        idx.push(metricRows.length);
        metricRows.push({ project_id: projectIds[i], name: it.metric!.name, unit: it.metric!.unit });
      }
    }
    metricIndex.push(idx);
  });
  const metricIds = (await insert("metrics", metricRows)).map((m) => m.id);

  const nowIso = now.toISOString();
  const msRows: Record<string, unknown>[] = [];
  const msUpdates: Record<string, unknown>[][] = [];
  plan.forEach((x, i) => {
    x.items.forEach((it, j) => {
      const agreed = it.start && it.start < nowIso.slice(0, 10) ? `${it.start}T09:00:00+05:30` : nowIso;
      msRows.push({
        project_id: projectIds[i], title: it.title, metric_id: metricIds[metricIndex[i][j]], kind: it.kind,
        start_date: it.start, due_date: it.due, target_value: it.target, period_label: FY_LABEL,
        review_state: "agreed", agreed_at: agreed,
      });
      msUpdates.push(it.updates);
    });
  });
  const msIds = (await insert("milestones", msRows)).map((m) => m.id);
  console.log(`Inserted ${msIds.length} line items`);

  const upRows: Record<string, unknown>[] = [];
  msUpdates.forEach((ups, k) => {
    ups.forEach((u, n) => {
      const pm = u.period_month as string;
      const stamp = new Date(`${pm.slice(0, 8)}20T12:00:00+05:30`);
      stamp.setUTCMinutes(stamp.getUTCMinutes() + n); // keep the order within a month
      const at = stamp > now ? new Date(now.getTime() - 3_600_000 + n * 1000) : stamp;
      upRows.push({
        milestone_id: msIds[k], origin: "spreadsheet_import", status: "approved", submitted_by: null,
        reviewed_at: at.toISOString(), created_at: at.toISOString(), source_id: source.id,
        metric_value: null, reported_status: null, note: null, ...u,
      });
    });
  });
  await insert("progress_updates", upRows);
  console.log(`Inserted ${upRows.length} updates`);

  // Reports Status: one row per "Yes" (issued by the admin account, since the sheet doesn't say who)
  const repRows = reportsPlan.rows.map((r) => ({
    project_id: projectIds[r.projectIndex], donor_id: donorId.get(norm(plan[r.projectIndex].p.donor)), period_label: r.label,
    period_kind: r.kind, period_start: r.start, origin: "spreadsheet_import", issued_by: uid("admin"), issued_at: r.issuedAt,
    frozen_payload: { imported_from: "Nirmaan Ops tracker, Reports Status sheet", note: "Marked as sent in the tracker. The report file itself is not stored here." },
  }));
  await insert("donor_reports", repRows);
  console.log(`Inserted ${repRows.length} report records`);

  // Adding staff created one "you now have access" notification per project: remove those
  let cleared = 0;
  for (let i = 0; i < projectIds.length; i += 200) {
    const { count } = await db.from("notifications").delete({ count: "exact" }).eq("kind", "access_granted").in("project_id", projectIds.slice(i, i + 200));
    cleared += count ?? 0;
  }
  console.log(`Cleared ${cleared} access notifications. Done.`);
}

// ------------------------------------------------------------------------------------ reports
type PlanRow = { p: Proj; row: { vertical: string } };
function planReports(wb: Map<string, Sheet>, plan: PlanRow[]) {
  const rows = wb.get("Reports Status") ?? [];
  const H = (rows[0] ?? []).map(s);
  const periods: { col: number; label: string; kind: "monthly" | "quarterly" | "annual"; start: string; end: string }[] = [];
  const month = (i: number, label: string) => {
    const start = monthStart(i);
    const e = new Date(`${start}T00:00:00Z`);
    e.setUTCMonth(e.getUTCMonth() + 1, 0);
    return { label: `${label} ${start.slice(0, 4)} monthly report`, kind: "monthly" as const, start, end: e.toISOString().slice(0, 10) };
  };
  H.forEach((h, col) => {
    const m = /^(april|may|june|july|august|september|october|november|december|january|february|march)\b/i.exec(h);
    if (m) {
      const i = MONTHS.findIndex((x) => x.toLowerCase() === m[1].slice(0, 3).toLowerCase());
      periods.push({ col, ...month(i, MONTHS[i]) });
      return;
    }
    const q = /q([1-4])/i.exec(h);
    if (q) {
      const qi = +q[1] - 1;
      const start = monthStart(qi * 3), end = monthStart(qi * 3 + 2);
      const e = new Date(`${end}T00:00:00Z`);
      e.setUTCMonth(e.getUTCMonth() + 1, 0);
      periods.push({ col, label: `Q${qi + 1} ${FY_LABEL} report`, kind: "quarterly", start, end: e.toISOString().slice(0, 10) });
      return;
    }
    if (/annual/i.test(h)) periods.push({ col, label: `Annual report ${FY_LABEL}`, kind: "annual", start: FY_START, end: FY_END });
  });
  const vMap = new Map<string, string>(VERTICALS.map((v) => [v.reports.toLowerCase(), v.vertical]));
  const out: { projectIndex: number; label: string; kind: string; start: string; issuedAt: string }[] = [];
  const seen = new Set<string>();
  let unmatched = 0, future = 0;
  for (const r of rows.slice(1)) {
    const vertical = vMap.get(s(r[1]).toLowerCase());
    if (!vertical || r[2] == null) continue;
    const d = norm(r[2]), l = norm(r[4]);
    const cands = plan.map((x, i) => ({ x, i })).filter(({ x }) => x.row.vertical === vertical && similar(norm(x.p.donor), d));
    const hit = cands.find(({ x }) => norm(x.p.location) === l) ?? cands.find(({ x }) => similar(norm(x.p.location), l));
    if (!hit) { unmatched++; continue; }
    for (const per of periods) {
      if (!/^yes$/i.test(s(r[per.col]))) continue;
      const issued = new Date(`${per.end}T12:00:00+05:30`);
      issued.setUTCDate(issued.getUTCDate() + 5);
      if (issued > now) { future++; continue; }
      const k = `${hit.i}|${per.label}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ projectIndex: hit.i, label: per.label, kind: per.kind, start: per.start, issuedAt: issued.toISOString() });
    }
  }
  return { rows: out, unmatched, future };
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

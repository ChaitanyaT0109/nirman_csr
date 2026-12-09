/**
 * Spreadsheet import: maps CSV columns (from Nirmaan's existing Excel trackers,
 * our template, or the published-figures dataset) to donors / projects /
 * milestones / figures, and validates every row.
 *
 * Pure functions: the browser uses them for the preview and the server action
 * runs them AGAIN on the raw rows before writing anything.
 */

export type ImportMode = "active" | "reference";

export interface ImportSource {
  url: string | null;
  title: string;
  publisher: string;
  type: string | null;
}

export interface ImportRow {
  line: number;
  donor: string;
  funding_type: "domestic" | "foreign_fcra";
  project: string;
  program: string;
  location: string | null;
  budget_inr: number | null;
  milestone: string;
  metric: string;
  unit: string;
  target_value: number | null;
  target_text: string | null;
  actual_value: number | null;
  actual_text: string | null;
  start_date: string | null;
  due_date: string | null;
  period: string | null;
  scope: string | null;
  source: ImportSource | null;
  locator: string | null;
  notes: string | null;
}

export interface RowIssue {
  line: number;
  level: "error" | "warning";
  message: string;
}

export interface MappedImport {
  rows: ImportRow[]; // valid rows only
  issues: RowIssue[];
  totalRecords: number;
  skippedRecords: number; // excluded on purpose (e.g. external benchmarks)
  format: "published_dataset" | "published_summary" | "nirmaan_template" | "generic";
  suggestedMode: ImportMode;
  ignoredColumns: string[];
  personalDataColumns: string[];
}

export const MAX_IMPORT_ROWS = 2000;

const ALIASES: Record<string, string[]> = {
  donor: ["donor", "donor_name", "funder", "sponsor", "partner", "partners", "csr_partner", "company"],
  funding_type: ["funding_type", "fund_type", "fcra"],
  project: ["project", "project_name", "project_title"],
  program: ["program", "programme", "vertical", "program_name"],
  location: ["location", "city", "district"],
  budget: ["budget", "budget_inr", "grant_amount", "grant_inr", "amount_inr"],
  milestone: ["milestone", "milestone_title", "milestone_name", "deliverable"],
  metric: ["metric", "indicator", "kpi", "measure"],
  unit: ["unit", "units", "uom"],
  target: ["target", "target_value", "goal"],
  target_text: ["target_text"],
  actual: ["actual", "actual_value", "achieved", "achievement"],
  reported_text: ["reported_text", "actual_text"],
  start_date: ["start_date", "start"],
  due_date: ["due_date", "due", "deadline", "end_date", "target_date"],
  period: ["period", "reporting_period", "period_label", "financial_year"],
  scope: ["scope", "scope_label"],
  source_url: ["source_url", "url", "link", "source_link"],
  source_title: ["source_title", "source", "document"],
  source_publisher: ["source_publisher", "publisher"],
  source_type: ["source_type"],
  locator: ["source_locator", "locator", "page", "source_page"],
  notes: ["notes", "note", "remarks", "comments"],
  portfolio: ["portfolio"],
};
// Recognised but not stored
const KNOWN_IGNORED = new Set(["id", "project_id", "implementer", "as_of", "source_id", "row_id"]);
// Never imported: we track counts, not people (DPDP; no Aadhaar even masked)
const PERSONAL_DATA =
  /aadhaar|aadhar|^uid$|^pan(_no|_number)?$|phone|mobile|email|^dob$|date_of_birth|beneficiary_name|student_name|candidate_name|address|caste|religion/;
const ID_NUMBER_IN_TEXT = /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|\b[6-9]\d{9}\b/;

function pick(rec: Record<string, string>, field: string): string {
  for (const key of ALIASES[field]) {
    const v = rec[key];
    if (v !== undefined && v.trim() !== "") return v.trim();
  }
  return "";
}

/** "6,406" -> 6406, "₹40,00,000" -> 4000000, "" -> null, "60+ women" -> text, "45%" -> percent */
export function parseQuantity(raw: string): { num: number | null; text: string | null; percent: boolean } {
  const s = raw.trim();
  if (!s) return { num: null, text: null, percent: false };
  if (/^-?[\d,\s]*\.?\d+\s*%$/.test(s)) return { num: null, text: null, percent: true };
  const cleaned = s.replace(/[₹,\s]|INR|Rs\.?/gi, "");
  if (/^-?\d*\.?\d+$/.test(cleaned)) return { num: Number(cleaned), text: null, percent: false };
  return { num: null, text: s, percent: false };
}

/** Accepts 2027-03-31, 31/03/2027, 31-03-2027, 31.03.2027, "31 Mar 2027". Returns YYYY-MM-DD. */
export function parseDate(raw: string): string | null | "invalid" {
  const s = raw.trim();
  if (!s) return null;
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/))) [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else {
    const t = Date.parse(s);
    if (Number.isNaN(t) || !/[a-z]/i.test(s)) return "invalid";
    const dt = new Date(t);
    [y, m, d] = [dt.getFullYear(), dt.getMonth() + 1, dt.getDate()];
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "invalid";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function detectFormat(headers: string[]): MappedImport["format"] {
  const h = new Set(headers);
  if (h.has("reported_text") && h.has("source_id")) return "published_dataset";
  if (h.has("indicator") && h.has("source_url")) return "published_summary";
  if (h.has("milestone") && h.has("due_date")) return "nirmaan_template";
  return "generic";
}

export function mapRecords(headers: string[], records: Record<string, string>[], mode: ImportMode): MappedImport {
  const issues: RowIssue[] = [];
  const rows: ImportRow[] = [];
  let skippedRecords = 0;

  const aliasKeys = new Set(Object.values(ALIASES).flat());
  const personalDataColumns = headers.filter((h) => h && PERSONAL_DATA.test(h));
  const ignoredColumns = headers.filter(
    (h) => h && !aliasKeys.has(h) && !KNOWN_IGNORED.has(h) && !personalDataColumns.includes(h),
  );

  const format = detectFormat(headers);
  const hasSources = headers.some((h) => ALIASES.source_url.includes(h));
  const hasDue = headers.some((h) => ALIASES.due_date.includes(h));
  const suggestedMode: ImportMode = hasSources && !hasDue ? "reference" : "active";

  if (records.length > MAX_IMPORT_ROWS) {
    issues.push({ line: 0, level: "error", message: `Too many rows (${records.length}). Import at most ${MAX_IMPORT_ROWS} at a time.` });
    return { rows, issues, totalRecords: records.length, skippedRecords, format, suggestedMode, ignoredColumns, personalDataColumns };
  }

  records.forEach((rec, i) => {
    const line = i + 2; // header is line 1
    const err = (message: string) => issues.push({ line, level: "error", message });
    const warn = (message: string) => issues.push({ line, level: "warning", message });
    const before = issues.filter((x) => x.level === "error").length;

    if (pick(rec, "portfolio").toLowerCase() === "external_benchmark") {
      skippedRecords++;
      warn("External benchmark (not a Nirmaan project): skipped.");
      return;
    }

    const donor = pick(rec, "donor").replace(/\s*;\s*/g, ", ");
    const project = pick(rec, "project");
    const metricRaw = pick(rec, "metric");
    const milestoneRaw = pick(rec, "milestone");
    const scope = pick(rec, "scope") || null;
    if (!project) err("Project name is missing.");
    if (!donor) err("Donor / partner is missing.");
    if (!metricRaw && !milestoneRaw) err("Add a milestone or metric name.");

    const metric = metricRaw || milestoneRaw;
    const milestone = milestoneRaw || (scope ? `${metric} — ${scope}` : metric);
    const unit = pick(rec, "unit") || "count";

    // Target and actual: exact numbers, or qualified text like "60+ women" (never turned into a %)
    const target = parseQuantity(pick(rec, "target"));
    const actual = parseQuantity(pick(rec, "actual"));
    if (target.percent || actual.percent) err("Percentages can't be imported. Enter the count (e.g. 54 of 120), not 45%.");
    if (target.num !== null && target.num <= 0) err("Target must be greater than 0.");
    if (actual.num !== null && actual.num < 0) err("Actual can't be negative.");

    let targetText = pick(rec, "target_text") || target.text;
    let actualText = actual.text;
    const reported = pick(rec, "reported_text");
    if (reported) {
      // Published datasets put qualified claims in one column; a plan/target wording means it's a target
      if (/target|intend|plan|goal|commit/i.test(metric) && actual.num === null && !targetText) targetText = reported;
      else if (actual.num === null && !actualText) actualText = reported;
    }
    if (targetText && targetText.length > 200) err("Target text is longer than 200 characters.");
    if (actualText && actualText.length > 200) err("Reported text is longer than 200 characters.");
    if (target.num === null && !targetText && actual.num === null && !actualText) err("Row has neither a target nor an actual.");

    const start = parseDate(pick(rec, "start_date"));
    const due = parseDate(pick(rec, "due_date"));
    if (start === "invalid") warn("Start date not understood (use YYYY-MM-DD or DD/MM/YYYY): left empty.");
    if (due === "invalid") warn("Due date not understood (use YYYY-MM-DD or DD/MM/YYYY): left empty.");
    const startDate = start === "invalid" ? null : start;
    const dueDate = due === "invalid" ? null : due;
    if (startDate && dueDate && dueDate < startDate) err("Due date is before start date.");
    if (mode === "active" && !dueDate) warn("No due date: status will use progress only, not the schedule.");

    // Sources ("Follow this figure")
    let url: string | null = pick(rec, "source_url") || null;
    if (url && !/^https:\/\//i.test(url)) {
      warn("Source link must start with https://. Link dropped.");
      url = null;
    }
    const sourceTitle = pick(rec, "source_title");
    const publisher = pick(rec, "source_publisher");
    let host = "";
    try {
      host = url ? new URL(url).hostname.replace(/^www\./, "") : "";
    } catch {
      warn("Source link is not a valid URL. Link dropped.");
      url = null;
    }
    const source: ImportSource | null =
      url || sourceTitle
        ? { url, title: sourceTitle || host || "Source document", publisher: publisher || host || donor || "Unknown", type: pick(rec, "source_type") || null }
        : null;
    if (mode === "reference" && !source) warn("No source given: this published figure can't be followed to its document.");

    let notes = pick(rec, "notes") || null;
    if (notes && ID_NUMBER_IN_TEXT.test(notes)) err("Notes contain what looks like an ID or phone number. Remove personal data before importing.");
    if (notes && notes.length > 2000) {
      warn("Notes cut to 2,000 characters.");
      notes = notes.slice(0, 2000);
    }

    const budget = parseQuantity(pick(rec, "budget"));
    const fundingRaw = pick(rec, "funding_type").toLowerCase();

    if (issues.filter((x) => x.level === "error").length > before) return; // invalid row: not imported

    rows.push({
      line,
      donor,
      funding_type: /foreign|fcra|yes/.test(fundingRaw) ? "foreign_fcra" : "domestic",
      project,
      program: pick(rec, "program") || (mode === "reference" ? "Published reference" : "Imported"),
      location: pick(rec, "location") || null,
      budget_inr: budget.num,
      milestone: milestone.slice(0, 300),
      metric: metric.slice(0, 200),
      unit: unit.slice(0, 40),
      target_value: target.num,
      target_text: targetText || null,
      actual_value: actual.num,
      actual_text: actualText || null,
      start_date: startDate,
      due_date: dueDate,
      period: pick(rec, "period") || null,
      scope,
      source,
      locator: pick(rec, "locator").slice(0, 300) || null,
      notes,
    });
  });

  return { rows, issues, totalRecords: records.length, skippedRecords, format, suggestedMode, ignoredColumns, personalDataColumns };
}

export const FORMAT_LABEL: Record<MappedImport["format"], string> = {
  published_dataset: "Published figures dataset (with sources)",
  published_summary: "Published figures summary",
  nirmaan_template: "Nirmaan import template",
  generic: "Spreadsheet (columns matched by name)",
};

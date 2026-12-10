import { z } from "zod";
import { formatINR } from "@/lib/format";

// These rules mirror the database checks in migration 003 (is_valid_email / is_valid_phone),
// so a value the form accepts is a value the database accepts.

export const EMAIL_RE = /^[A-Z0-9._%+-]+@[A-Z0-9-]+(\.[A-Z0-9-]+)*\.[A-Z]{2,}$/i;
const E164_RE = /^\+[1-9]\d{7,14}$/;
const INDIA_RE = /^\+91[2-9]\d{9}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Accepts the ways people usually type a number and returns it in E.164 (+<country><number>),
 * or null when it isn't a valid number.
 *   98765 43210      -> +919876543210   (Indian mobile)
 *   040 4855 2071    -> +914048552071   (Indian landline with STD code)
 *   +1 (980) 710-9667 -> +19807109667
 */
export function normalisePhone(raw: string): string | null {
  let s = raw.trim().replace(/[\s().-]/g, "");
  if (!s) return null;
  if (s.startsWith("00")) s = `+${s.slice(2)}`;
  if (/^[6-9]\d{9}$/.test(s)) s = `+91${s}`;
  else if (/^0[1-9]\d{9}$/.test(s)) s = `+91${s.slice(1)}`;
  else if (/^91[2-9]\d{9}$/.test(s)) s = `+${s}`;
  if (!E164_RE.test(s)) return null;
  if (s.startsWith("+91") && !INDIA_RE.test(s)) return null;
  return s;
}

/** +919063149028 -> +91 90631 49028 ; +19807109667 -> +1 (980) 710-9667 */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "-";
  const india = e164.match(/^\+91(\d{5})(\d{5})$/);
  if (india) return `+91 ${india[1]} ${india[2]}`;
  const nanp = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  if (nanp) return `+1 (${nanp[1]}) ${nanp[2]}-${nanp[3]}`;
  return e164;
}

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be ${max} characters or fewer`)
    .transform((v) => v || null);

export const emailField = z
  .string()
  .trim()
  .toLowerCase()
  .max(160, "Email is too long")
  .refine((v) => !v || EMAIL_RE.test(v), "Enter a valid email address, like name@company.com")
  .transform((v) => v || null);

export const phoneField = z
  .string()
  .trim()
  .max(30, "Phone number is too long")
  .transform((v, ctx) => {
    if (!v) return null;
    const p = normalisePhone(v);
    if (!p) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a valid phone: a 10-digit Indian mobile (98765 43210) or a number with its country code (+1 980 710 9667)",
      });
      return z.NEVER;
    }
    return p;
  });

const dateField = (label: string) =>
  z.string().trim().regex(DATE_RE, `Pick a ${label}`);

const optionalDate = z
  .string()
  .trim()
  .refine((v) => !v || DATE_RE.test(v), "Pick a valid date")
  .transform((v) => v || null);

const money = (label: string, { optional = false } = {}) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      const cleaned = v.replace(/[₹,\s]/g, "");
      if (!cleaned) {
        if (optional) return null;
        ctx.addIssue({ code: "custom", message: `Enter the ${label}` });
        return z.NEVER;
      }
      const n = Number(cleaned);
      if (!Number.isFinite(n) || n <= 0) {
        ctx.addIssue({ code: "custom", message: `${label[0].toUpperCase()}${label.slice(1)} must be a positive amount in rupees` });
        return z.NEVER;
      }
      if (n > 1e12) {
        ctx.addIssue({ code: "custom", message: `That ${label} is too large` });
        return z.NEVER;
      }
      return Math.round(n * 100) / 100;
    });

/** What every form server action returns. */
export interface ActionResult {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
  redirectTo?: string;
}

// ---------------------------------------------------------------- donors
export const FUNDING_TYPES = { domestic: "Domestic CSR", foreign_fcra: "Foreign (FCRA)" } as const;

export const donorSchema = z
  .object({
    name: z.string().trim().min(2, "Enter the donor organisation's name").max(160, "Name is too long"),
    funding_type: z.enum(["domestic", "foreign_fcra"], { message: "Pick the type of funds" }),
    contact_person: optionalText(120, "Contact person"),
    contact_email: emailField,
    phone: phoneField,
    address: optionalText(400, "Address"),
  })
  .refine((d) => d.contact_email || d.phone, {
    message: "Add an email or a phone number so the team can reach this donor",
    path: ["contact_email"],
  });
export type DonorInput = z.infer<typeof donorSchema>;

// ---------------------------------------------------------------- projects
export const PROJECT_STATUS = {
  planning: "Planning",
  active: "Active",
  on_hold: "On hold",
  completed: "Completed",
  cancelled: "Cancelled",
} as const;
export type ProjectStatus = keyof typeof PROJECT_STATUS;

export const PROGRAMS = [
  "Youth Employment",
  "School Transformation",
  "Education",
  "Environment",
  "Village Development",
  "Health",
  "Inclusion & Livelihoods",
] as const;

export const projectSchema = z
  .object({
    title: z.string().trim().min(3, "Give the project a name").max(160, "Name is too long"),
    program: z.string().trim().min(2, "Pick a programme").max(80),
    location: optionalText(160, "Location"),
    donor_id: z.string().uuid("Pick the lead donor"),
    budget_inr: money("budget").transform((v) => v as number),
    start_date: dateField("start date"),
    end_date: dateField("end date"),
    status: z.enum(["planning", "active", "on_hold", "completed", "cancelled"], { message: "Pick a status" }),
    notes: optionalText(1000, "Notes"),
    vertical: z
      .enum(["", "holistic_education", "economic_empowerment", "health_wellbeing", "environment_sustainability", "rural_development", "disaster_relief", "community_development"], { message: "Pick a vertical" })
      .transform((v) => v || null),
    district: optionalText(80, "District"),
    state: optionalText(80, "State"),
    beneficiaries: z
      .string()
      .trim()
      .regex(/^\d{0,9}$/, "Enter a whole number of people")
      .transform((v) => (v ? Number(v) : null)),
    seeking_funding: z.string().transform((v) => v === "on" || v === "true"),
  })
  .refine((p) => p.end_date >= p.start_date, { message: "The end date must be on or after the start date", path: ["end_date"] });
export type ProjectInput = z.infer<typeof projectSchema>;

export const projectDonorSchema = z.object({
  projectId: z.string().uuid(),
  donorId: z.string().uuid("Pick a donor"),
  committed_inr: money("committed amount", { optional: true }),
  commitment_ends_on: optionalDate,
});

// ---------------------------------------------------------------- money
export const EXPENSE_CATEGORIES = {
  program_delivery: "Programme delivery",
  training: "Training",
  materials: "Materials & equipment",
  travel: "Travel",
  staff: "Staff",
  administration: "Administration",
  other: "Other",
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;

const notFuture = (v: string) => v <= new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export const donationSchema = z.object({
  projectId: z.string().uuid(),
  donorId: z.string().uuid("Pick the donor who paid"),
  amount_inr: money("amount").transform((v) => v as number),
  received_on: dateField("date received").refine(notFuture, "The date received can't be in the future"),
  reference: optionalText(80, "Reference"),
  note: optionalText(500, "Note"),
});

export const expenseSchema = z.object({
  projectId: z.string().uuid(),
  category: z.enum(Object.keys(EXPENSE_CATEGORIES) as [ExpenseCategory, ...ExpenseCategory[]], { message: "Pick a category" }),
  amount_inr: money("amount").transform((v) => v as number),
  spent_on: dateField("date").refine(notFuture, "The date can't be in the future"),
  description: optionalText(500, "Description"),
  donorId: z
    .string()
    .trim()
    .refine((v) => !v || z.string().uuid().safeParse(v).success, "Pick a donor")
    .transform((v) => v || null),
});

/** First message per field, for showing errors under each input. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

/** Read named string fields from a FormData (missing -> ""). */
export function formValues(formData: FormData, keys: readonly string[]): Record<string, string> {
  return Object.fromEntries(keys.map((k) => [k, String(formData.get(k) ?? "")]));
}

/** Turns database errors into something a person can act on. */
export function friendlyDbError(error: { code?: string; message: string }): string {
  if (error.code === "23505") return "That already exists.";
  if (error.code === "23514") {
    if (/email/i.test(error.message)) return "The database rejected the email address. Check it and try again.";
    if (/phone/i.test(error.message)) return "The database rejected the phone number. Check it and try again.";
    if (/dates_order/i.test(error.message)) return "The end date must be on or after the start date.";
    return "One of the values isn't allowed. Check the form and try again.";
  }
  if (error.code === "23503") return "That record is still in use (for example, money is recorded against it), so it can't be removed.";
  if (error.code === "42501" || /row-level security/i.test(error.message)) return "You don't have permission to do that on this project.";
  return error.message;
}

// ---------------------------------------------------------------- project form (details + donors)
export interface DonorRowInput {
  donorId: string;
  committed: string;
  endsOn: string;
}

const donorRowSchema = z.object({
  donorId: z.string().uuid("Pick a donor in every row"),
  committed: money("committed amount", { optional: true }),
  endsOn: optionalDate,
});
export type DonorRow = z.infer<typeof donorRowSchema>;

export const PROJECT_KEYS = ["title", "program", "location", "budget_inr", "start_date", "end_date", "status", "notes", "vertical", "district", "state", "beneficiaries", "seeking_funding"] as const;

/**
 * Validates the whole project form: details, cost and time, and the list of donors
 * (first row = lead donor). Used by the form for instant feedback and by the server action.
 */
export function parseProjectForm(
  formData: FormData,
): { ok: true; project: ProjectInput; donors: DonorRow[] } | { ok: false; errors: Record<string, string> } {
  let rows: unknown = [];
  try {
    rows = JSON.parse(String(formData.get("donors") ?? "[]"));
  } catch {
    rows = [];
  }
  const lead = Array.isArray(rows) && rows[0] && typeof rows[0] === "object" ? String((rows[0] as DonorRowInput).donorId ?? "") : "";
  const parsed = projectSchema.safeParse({ ...formValues(formData, PROJECT_KEYS), donor_id: lead });
  const errors: Record<string, string> = parsed.success ? {} : fieldErrors(parsed.error);
  delete errors.donor_id;

  const donors = z.array(donorRowSchema).min(1, "Add at least one donor").safeParse(rows);
  if (!donors.success) {
    errors.donors = donors.error.issues[0]?.message ?? "Check the donors";
  } else {
    const ids = donors.data.map((d) => d.donorId);
    if (new Set(ids).size !== ids.length) errors.donors = "Each donor can only be listed once";
    const committed = donors.data.reduce((n, d) => n + (d.committed ?? 0), 0);
    if (parsed.success && committed > parsed.data.budget_inr) {
      errors.donors = `Commitments add up to ${formatINR(committed)}, more than the ${formatINR(parsed.data.budget_inr)} budget. Raise the budget or lower a commitment.`;
    }
  }
  if (Object.keys(errors).length || !parsed.success || !donors.success) return { ok: false, errors };
  return { ok: true, project: parsed.data, donors: donors.data };
}

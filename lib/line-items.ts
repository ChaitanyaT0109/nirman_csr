import { z } from "zod";

/**
 * MoU line items (stored as `milestones`). Nirmaan's trackers list each project's
 * "line items as per MoU" with start/end dates; some are numbers to reach
 * (120 students trained), others are deliverables to finish (lab handed over).
 * The same rules run in the browser and on the server.
 */
export const LINE_ITEM_KEYS = [
  "projectId",
  "milestoneId",
  "title",
  "kind",
  "metricId",
  "metricName",
  "unit",
  "targetValue",
  "startDate",
  "dueDate",
  "scopeLabel",
  "periodLabel",
] as const;

export const LINE_ITEM_KINDS = {
  number: "A number to reach (e.g. 120 students trained)",
  deliverable: "A deliverable to finish (e.g. lab handed over)",
} as const;

/** Deliverables are counted as 1 when done, so they work with the same progress maths. */
export const DELIVERABLE_METRIC = { name: "Deliverable", unit: "done" } as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const toNumber = (s: string) => Number(s.replace(/[,\s₹]/g, ""));

export const lineItemSchema = z
  .object({
    projectId: z.string().uuid(),
    milestoneId: z.union([z.string().uuid(), z.literal("")]),
    title: z.string().trim().min(3, "Name the line item, e.g. Batch 2 — 120 youth trained").max(200, "Keep the name under 200 characters"),
    kind: z.enum(["number", "deliverable"], { message: "Choose what kind of line item this is" }),
    metricId: z.string(),
    metricName: z.string().trim().max(80, "Keep the measure under 80 characters"),
    unit: z.string().trim().max(40, "Keep the unit under 40 characters"),
    targetValue: z.string().trim(),
    startDate: z.union([z.string().regex(DATE, "Pick a valid date"), z.literal("")]),
    dueDate: z.string().regex(DATE, "Pick the date this should be done by"),
    scopeLabel: z.string().trim().max(120, "Keep this under 120 characters"),
    periodLabel: z.string().trim().max(60, "Keep this under 60 characters"),
  })
  .superRefine((v, ctx) => {
    if (v.kind === "number") {
      if (v.metricId === "" || v.metricId === "new") {
        if (v.metricName.length < 2) ctx.addIssue({ code: "custom", path: ["metricName"], message: "What is counted? e.g. Students trained" });
        if (v.unit.length < 1) ctx.addIssue({ code: "custom", path: ["unit"], message: "Unit, e.g. students, kg, schools" });
      }
      const n = toNumber(v.targetValue);
      if (!v.targetValue || !Number.isFinite(n) || n <= 0) {
        ctx.addIssue({ code: "custom", path: ["targetValue"], message: "Enter the target as a number above 0" });
      } else if (n > 1_000_000_000) {
        ctx.addIssue({ code: "custom", path: ["targetValue"], message: "That target looks too large" });
      }
    }
    if (v.startDate && v.dueDate && v.dueDate < v.startDate) {
      ctx.addIssue({ code: "custom", path: ["dueDate"], message: "The end date can't be before the start date" });
    }
  })
  .transform((v) => ({ ...v, target: v.kind === "number" ? toNumber(v.targetValue) : 1 }));

export type LineItemInput = z.infer<typeof lineItemSchema>;

export interface MetricOption {
  id: string;
  name: string;
  unit: string;
}

export interface LineItemValues {
  id: string;
  title: string;
  metric_id: string;
  start_date: string | null;
  due_date: string | null;
  target_value: number | null;
  scope_label: string | null;
  period_label: string | null;
  updates: number;
}

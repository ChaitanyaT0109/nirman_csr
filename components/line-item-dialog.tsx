"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ListPlus, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/form-dialog";
import { SelectField, TextField, useFormAction } from "@/components/form-kit";
import { deleteLineItem, saveLineItem } from "@/app/(app)/projects/line-item-actions";
import { fieldErrors, formValues } from "@/lib/validation";
import {
  DELIVERABLE_METRIC,
  LINE_ITEM_KEYS,
  LINE_ITEM_KINDS,
  lineItemSchema,
  type LineItemValues,
  type MetricOption,
} from "@/lib/line-items";

function validate(formData: FormData) {
  const r = lineItemSchema.safeParse(formValues(formData, LINE_ITEM_KEYS));
  return r.success ? null : fieldErrors(r.error);
}

function LineItemForm({
  projectId,
  projectStart,
  projectEnd,
  metrics,
  item,
  close,
}: {
  projectId: string;
  projectStart: string | null;
  projectEnd: string | null;
  metrics: MetricOption[];
  item?: LineItemValues;
  close: () => void;
}) {
  const router = useRouter();
  const itemMetric = metrics.find((m) => m.id === item?.metric_id);
  const isDeliverable = itemMetric?.name === DELIVERABLE_METRIC.name && itemMetric?.unit === DELIVERABLE_METRIC.unit;
  const numberMetrics = metrics.filter((m) => !(m.name === DELIVERABLE_METRIC.name && m.unit === DELIVERABLE_METRIC.unit));
  const locked = (item?.updates ?? 0) > 0;

  const [kind, setKind] = useState<"number" | "deliverable">(isDeliverable ? "deliverable" : "number");
  const [metricId, setMetricId] = useState(item ? item.metric_id : numberMetrics[0]?.id ?? "new");
  const { pending, onSubmit, errors } = useFormAction(saveLineItem, { validate, onOk: close });
  const [deleting, startDelete] = useTransition();
  const [confirming, setConfirming] = useState(false);

  function remove() {
    if (!item) return;
    startDelete(async () => {
      const r = await deleteLineItem(projectId, item.id);
      if (r.ok) {
        toast.success(r.message);
        close();
        router.refresh();
      } else toast.error(r.message);
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="milestoneId" value={item?.id ?? ""} />
      {locked && <input type="hidden" name="kind" value={kind} />}
      {locked && <input type="hidden" name="metricId" value={metricId} />}

      <TextField
        name="title"
        label="Line item (as in the MoU)"
        required
        defaultValue={item?.title ?? ""}
        placeholder="e.g. Batch 2 — 120 youth trained"
        error={errors.title}
      />

      <SelectField
        name="kind"
        label="What kind of line item?"
        required
        value={kind}
        onChange={(e) => setKind(e.target.value as "number" | "deliverable")}
        disabled={locked}
        options={Object.entries(LINE_ITEM_KINDS).map(([value, label]) => ({ value, label }))}
        error={errors.kind}
        hint={locked ? `Has ${item?.updates} update(s): what it measures can't change any more.` : undefined}
      />

      {kind === "number" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            name="metricId"
            label="Measure"
            required
            value={metricId}
            onChange={(e) => setMetricId(e.target.value)}
            disabled={locked}
            options={[
              ...numberMetrics.map((m) => ({ value: m.id, label: `${m.name} (${m.unit})` })),
              { value: "new", label: "+ New measure…" },
            ]}
            error={errors.metricId}
          />
          <TextField
            name="targetValue"
            label="Target"
            required
            inputMode="numeric"
            defaultValue={item?.target_value != null && !isDeliverable ? String(item.target_value) : ""}
            placeholder="e.g. 120"
            error={errors.targetValue}
          />
          {metricId === "new" && !locked && (
            <>
              <TextField name="metricName" label="What is counted" required placeholder="e.g. Students trained" error={errors.metricName} />
              <TextField name="unit" label="Unit" required placeholder="e.g. students" error={errors.unit} />
            </>
          )}
        </div>
      )}
      {kind === "deliverable" && (
        <p className="rounded-md bg-muted p-2 text-sm text-muted-foreground">
          The Ops Manager marks it done by logging 1 “done”, with evidence; Partnerships approves it like any update.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          name="startDate"
          label="Start date"
          type="date"
          min={projectStart ?? undefined}
          max={projectEnd ?? undefined}
          defaultValue={item?.start_date ?? ""}
          hint="Empty = the project's start"
          error={errors.startDate}
        />
        <TextField
          name="dueDate"
          label="End date (due)"
          type="date"
          required
          min={projectStart ?? undefined}
          max={projectEnd ?? undefined}
          defaultValue={item?.due_date ?? ""}
          error={errors.dueDate}
        />
        <TextField
          name="scopeLabel"
          label="Where (optional)"
          defaultValue={item?.scope_label ?? ""}
          placeholder="e.g. ZPHS Gachibowli / Centre 2"
          error={errors.scopeLabel}
        />
        <TextField
          name="periodLabel"
          label="Period (optional)"
          defaultValue={item?.period_label ?? ""}
          placeholder="e.g. FY 2026-27, Q3"
          error={errors.periodLabel}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        {item && !locked ? (
          confirming ? (
            <span className="flex items-center gap-2 text-sm">
              Delete this line item?
              <Button type="button" size="sm" variant="destructive" onClick={remove} disabled={deleting}>
                {deleting ? "Deleting…" : "Yes, delete"}
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                Keep
              </Button>
            </span>
          ) : (
            <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirming(true)}>
              <Trash2 aria-hidden /> Delete
            </Button>
          )
        ) : (
          <span className="text-xs text-muted-foreground">
            {item ? "Line items with updates can't be deleted; every change is in the audit log." : ""}
          </span>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : item ? "Save changes" : "Add line item"}
        </Button>
      </div>
    </form>
  );
}

export function AddLineItemDialog(props: {
  projectId: string;
  projectStart: string | null;
  projectEnd: string | null;
  metrics: MetricOption[];
  variant?: "default" | "outline";
}) {
  return (
    <FormDialog
      trigger={
        <>
          <ListPlus aria-hidden /> Add line item
        </>
      }
      title="Add an MoU line item"
      description="Something the MoU promises: a number to reach or a deliverable to finish, with its dates."
      variant={props.variant ?? "outline"}
      size="sm"
      wide
    >
      {(close) => <LineItemForm {...props} close={close} />}
    </FormDialog>
  );
}

export function EditLineItemDialog(props: {
  projectId: string;
  projectStart: string | null;
  projectEnd: string | null;
  metrics: MetricOption[];
  item: LineItemValues;
}) {
  return (
    <FormDialog
      trigger={
        <>
          <Pencil aria-hidden /> <span className="sr-only sm:not-sr-only">Edit</span>
        </>
      }
      title="Edit line item"
      description="Changes are recorded in the audit log. Editions already issued don't change."
      variant="ghost"
      size="sm"
      wide
    >
      {(close) => <LineItemForm {...props} close={close} />}
    </FormDialog>
  );
}

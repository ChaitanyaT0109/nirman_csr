"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Activity, CheckCheck, FilePen, Landmark, Loader2, MessageSquarePlus, Paperclip, Scale, Send, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/form-dialog";
import { SelectField, TextAreaField, TextField, useFormAction } from "@/components/form-kit";
import { STATUS_ICONS } from "@/components/status-badge";
import {
  acceptItems,
  addLogEntry,
  decideChange,
  proposeChange,
  requestBudgetChange,
  sendToOps,
  setProjectStatus,
  withdrawChange,
} from "@/app/(app)/projects/workflow-actions";
import { createClient } from "@/lib/supabase/client";
import { ALLOWED_FILE_TYPES, sniffFileType } from "@/lib/file-type";
import { formatINR } from "@/lib/format";
import { statusMeta, type MilestoneStatus } from "@/lib/status";
import { LOG_ENTRY_KINDS, LOG_ENTRY_LABEL, type LogEntryKind } from "@/lib/workflow";
import { cn } from "@/lib/utils";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function Submit({ pending, children, variant = "default" }: { pending: boolean; children: React.ReactNode; variant?: "default" | "destructive" }) {
  return (
    <div className="flex justify-end pt-2 sm:col-span-2">
      <Button type="submit" disabled={pending} variant={variant}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {children}
      </Button>
    </div>
  );
}

/** Runs a server action from a button, with a toast and a refresh. */
function useAction() {
  const [pending, start] = useTransition();
  const router = useRouter();
  const run = (fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void) =>
    start(async () => {
      try {
        const r = await fn();
        if (r.ok) {
          toast.success(r.message);
          after?.();
          router.refresh();
        } else toast.error(r.message);
      } catch {
        toast.error("Couldn't reach the server. Try again.");
      }
    });
  return { pending, run };
}

// ------------------------------------------------------------------ line items: feasibility

/** Partnerships: hand the draft line items to Ops for a feasibility check. */
export function SendToOpsButton({ projectId, count }: { projectId: string; count: number }) {
  const { pending, run } = useAction();
  return (
    <Button size="sm" disabled={pending} onClick={() => run(() => sendToOps(projectId))}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Send aria-hidden />} Send {count} to Ops
    </Button>
  );
}

/** Ops: tick the draft line items that are feasible; they become agreed and visible to the donor. */
export function ConfirmItemsDialog({ projectId, items }: { projectId: string; items: { id: string; title: string; meta: string }[] }) {
  return (
    <FormDialog
      variant="default"
      size="sm"
      trigger={
        <>
          <CheckCheck aria-hidden /> Check line items
        </>
      }
      title="Check the line items"
      description="Tick each one you can deliver as written. For the others, close this and use Suggest change."
    >
      {(close) => <ConfirmItemsForm projectId={projectId} items={items} close={close} />}
    </FormDialog>
  );
}

function ConfirmItemsForm({ projectId, items, close }: { projectId: string; items: { id: string; title: string; meta: string }[]; close: () => void }) {
  const [picked, setPicked] = useState<Set<string>>(new Set(items.map((i) => i.id)));
  const { pending, run } = useAction();
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return (
    <div className="space-y-4">
      <ul className="max-h-[50vh] divide-y overflow-y-auto rounded-lg border">
        {items.map((i) => (
          <li key={i.id}>
            <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm hover:bg-accent/50">
              <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} className="mt-0.5 size-4 accent-primary" />
              <span>
                <span className="block font-medium">{i.title}</span>
                <span className="block text-xs text-muted-foreground">{i.meta}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex justify-end">
        <Button disabled={pending || picked.size === 0} onClick={() => run(() => acceptItems(projectId, [...picked]), close)}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCheck aria-hidden />} Confirm {picked.size} as feasible
        </Button>
      </div>
    </div>
  );
}

export interface ItemForChange {
  id: string;
  title: string;
  kind: "number" | "deliverable";
  unit: string;
  start: string | null;
  due: string | null;
  target: number | null;
}

/** Ops: suggest different dates or a different target. Blank fields stay as they are. */
export function ProposeChangeDialog({ projectId, item }: { projectId: string; item: ItemForChange }) {
  return (
    <FormDialog
      variant="ghost"
      size="sm"
      trigger={
        <>
          <FilePen aria-hidden /> <span className="sr-only sm:not-sr-only">Suggest change</span>
        </>
      }
      title="Suggest a change"
      description={item.title}
    >
      {(close) => <ProposeChangeForm projectId={projectId} item={item} close={close} />}
    </FormDialog>
  );
}

function ProposeChangeForm({ projectId, item, close }: { projectId: string; item: ItemForChange; close: () => void }) {
  const { pending, onSubmit, errors } = useFormAction(proposeChange, { onOk: close });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="milestoneId" value={item.id} />
      <TextField name="start_date" label="New start date" type="date" defaultValue={item.start ?? ""} error={errors.start_date} />
      <TextField name="due_date" label="New due date" type="date" defaultValue={item.due ?? ""} error={errors.due_date} />
      {item.kind === "number" && (
        <TextField
          name="target_value"
          label={`New target (${item.unit})`}
          inputMode="decimal"
          defaultValue={item.target != null ? String(item.target) : ""}
          error={errors.target_value}
          className="sm:col-span-2"
        />
      )}
      <TextAreaField name="reason" label="Why?" required rows={3} error={errors.reason} className="sm:col-span-2" placeholder="e.g. Hardware arrives in March, so the lab can open in April." />
      <p className="text-xs text-muted-foreground sm:col-span-2">Partnerships decide. If it changes what the donor agreed, they confirm it with the donor first.</p>
      <Submit pending={pending}>Send to Partnerships</Submit>
    </form>
  );
}

// ------------------------------------------------------------------ change requests

export interface ChangeRequestView {
  id: string;
  kind: "line_item" | "budget";
  title: string;
  lines: string[];
  reason: string;
}

/** Partnerships: approve or decline a change. Budget changes record the donor's email decision. */
export function DecideChangeDialog({ projectId, request }: { projectId: string; request: ChangeRequestView }) {
  const budget = request.kind === "budget";
  return (
    <FormDialog
      variant="default"
      size="sm"
      trigger={
        <>
          <Scale aria-hidden /> {budget ? "Record donor decision" : "Decide"}
        </>
      }
      title={budget ? "Record the donor's decision" : "Decide on the change"}
      description={request.title}
    >
      {(close) => <DecideChangeForm projectId={projectId} request={request} close={close} />}
    </FormDialog>
  );
}

function DecideChangeForm({ projectId, request, close }: { projectId: string; request: ChangeRequestView; close: () => void }) {
  const budget = request.kind === "budget";
  const [decision, setDecision] = useState<"approved" | "declined" | "">("");
  const { pending, onSubmit, errors } = useFormAction(decideChange, { onOk: close });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="id" value={request.id} />
      <input type="hidden" name="kind" value={request.kind} />
      <div className="space-y-1 rounded-lg bg-muted p-3 text-sm sm:col-span-2">
        {request.lines.map((l) => (
          <p key={l} className="font-medium tabular-nums">
            {l}
          </p>
        ))}
        <p className="text-muted-foreground">{request.reason}</p>
      </div>
      <fieldset className="sm:col-span-2">
        <legend className="mb-2 text-sm font-medium">{budget ? "The donor" : "Decision"}</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["approved", "declined"] as const).map((d) => (
            <label
              key={d}
              className={cn(
                "flex h-11 cursor-pointer items-center justify-center rounded-md border text-sm font-medium has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                decision === d && (d === "approved" ? statusMeta("on_track").className : statusMeta("delayed").className),
              )}
            >
              <input type="radio" name="decision" value={d} checked={decision === d} onChange={() => setDecision(d)} className="sr-only" />
              {d === "approved" ? (budget ? "Approved" : "Accept") : budget ? "Declined" : "Decline"}
            </label>
          ))}
        </div>
        {errors.decision && <p className="mt-1 text-sm text-destructive">{errors.decision}</p>}
      </fieldset>
      <TextField
        name="donor_date"
        label={budget ? "Donor replied on" : "Donor replied on (optional)"}
        type="date"
        max={today()}
        required={budget}
        error={errors.donor_date}
      />
      <TextField
        name="donor_ref"
        label={budget ? "Email subject or reference" : "Donor email (optional)"}
        required={budget}
        error={errors.donor_ref}
        placeholder="e.g. RE: Budget revision — Digital Classrooms"
        hint={budget ? undefined : "Only if this changes what the donor agreed."}
      />
      <TextAreaField
        name="note"
        label={!budget && decision === "declined" ? "Why? (Ops will see this)" : "Note (optional)"}
        rows={2}
        error={errors.note}
        className="sm:col-span-2"
      />
      <Submit pending={pending}>Save decision</Submit>
    </form>
  );
}

export function WithdrawChangeButton({ projectId, id }: { projectId: string; id: string }) {
  const { pending, run } = useAction();
  return (
    <Button variant="ghost" size="sm" disabled={pending} onClick={() => run(() => withdrawChange(projectId, id))}>
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Undo2 aria-hidden />} Withdraw
    </Button>
  );
}

// ------------------------------------------------------------------ budget change

/** Partnerships: record a budget change for the donor to approve. The budget changes only once their decision is recorded. */
export function BudgetChangeDialog({ projectId, budget, committed }: { projectId: string; budget: number | null; committed: number }) {
  return (
    <FormDialog
      size="sm"
      trigger={
        <>
          <Landmark aria-hidden /> Change budget
        </>
      }
      title="Ask the donor for a budget change"
      description="The budget changes only after you record the donor's approval."
    >
      {(close) => <BudgetChangeForm projectId={projectId} budget={budget} committed={committed} close={close} />}
    </FormDialog>
  );
}

function BudgetChangeForm({ projectId, budget, committed, close }: { projectId: string; budget: number | null; committed: number; close: () => void }) {
  const [amount, setAmount] = useState("");
  const { pending, onSubmit, errors } = useFormAction(requestBudgetChange, { onOk: close });
  const n = Number(amount.replace(/[₹,\s]/g, ""));
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="projectId" value={projectId} />
      <div className="space-y-1 text-sm sm:col-span-2">
        <p>
          Current budget <span className="font-semibold tabular-nums">{formatINR(budget)}</span>
        </p>
        <p className="text-xs text-muted-foreground">Donors have committed {formatINR(committed)}; the new budget can&apos;t be lower.</p>
      </div>
      <TextField
        name="new_budget"
        label="New budget (₹)"
        required
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        error={errors.new_budget}
        hint={n > 0 ? formatINR(n) : undefined}
        className="sm:col-span-2"
      />
      <TextAreaField name="reason" label="Why?" required rows={3} error={errors.reason} className="sm:col-span-2" placeholder="e.g. Hardware prices rose about 12% since the MoU." />
      <p className="text-xs text-muted-foreground sm:col-span-2">Next, use Email donor to send the request from your own mailbox.</p>
      <Submit pending={pending}>Record change</Submit>
    </form>
  );
}

// ------------------------------------------------------------------ project status

const RAG_OPTIONS: { value: "green" | "amber" | "red" | ""; status: MilestoneStatus; label: string }[] = [
  { value: "green", status: "on_track", label: "On track" },
  { value: "amber", status: "at_risk", label: "At risk" },
  { value: "red", status: "delayed", label: "Delayed" },
  { value: "", status: "no_data", label: "No status" },
];

/** Partnerships: set the project status (the Ops tracker's Red/Amber/Green) with a reason. */
export function SetStatusDialog({ projectId, rag, reason }: { projectId: string; rag: string | null; reason: string | null }) {
  return (
    <FormDialog
      size="sm"
      variant="outline"
      trigger={
        <>
          <Activity aria-hidden /> Set status
        </>
      }
      title="Project status"
      description="Donors see this status and its reason."
    >
      {(close) => <SetStatusForm projectId={projectId} rag={rag} reason={reason} close={close} />}
    </FormDialog>
  );
}

function SetStatusForm({ projectId, rag, reason, close }: { projectId: string; rag: string | null; reason: string | null; close: () => void }) {
  const [value, setValue] = useState<string>(rag ?? "");
  const { pending, onSubmit, errors } = useFormAction(setProjectStatus, { onOk: close });
  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      <input type="hidden" name="projectId" value={projectId} />
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Status</legend>
        <div className="grid grid-cols-2 gap-2">
          {RAG_OPTIONS.map((o) => {
            const Icon = STATUS_ICONS[o.status];
            const on = value === o.value;
            return (
              <label
                key={o.label}
                className={cn(
                  "flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-md border text-sm font-medium has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                  on ? statusMeta(o.status).className : "hover:bg-accent",
                )}
              >
                <input type="radio" name="rag" value={o.value} checked={on} onChange={() => setValue(o.value)} className="sr-only" />
                <Icon className="size-4" aria-hidden /> {o.label}
              </label>
            );
          })}
        </div>
      </fieldset>
      <TextAreaField
        name="rag_reason"
        label={value === "amber" || value === "red" ? "Why?" : "Note (optional)"}
        required={value === "amber" || value === "red"}
        rows={3}
        defaultValue={reason ?? ""}
        error={errors.rag_reason}
      />
      <Submit pending={pending}>Save status</Submit>
    </form>
  );
}

// ------------------------------------------------------------------ communication log

/** Add an email, call, meeting or note to the project log, with an optional PDF or photo. */
export function LogEntryDialog({
  projectId,
  reports = [],
  defaultKind = "email_out",
  label = "Log email",
  defaults,
  variant = "default",
}: {
  projectId: string;
  reports?: { id: string; label: string }[];
  defaultKind?: LogEntryKind;
  label?: string;
  defaults?: { summary?: string; reportId?: string };
  variant?: "default" | "outline";
}) {
  return (
    <FormDialog
      size="sm"
      variant={variant}
      trigger={
        <>
          <MessageSquarePlus aria-hidden /> {label}
        </>
      }
      title="Add to the log"
      description="Keep every email, call and decision with the project. Entries can't be edited later."
    >
      {(close) => <LogEntryForm projectId={projectId} reports={reports} defaultKind={defaultKind} defaults={defaults} close={close} />}
    </FormDialog>
  );
}

function LogEntryForm({
  projectId,
  reports,
  defaultKind,
  defaults,
  close,
}: {
  projectId: string;
  reports: { id: string; label: string }[];
  defaultKind: LogEntryKind;
  defaults?: { summary?: string; reportId?: string };
  close: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const { pending, onSubmit, errors } = useFormAction(addLogEntry, { onOk: close });

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (file) {
      const kind = await sniffFileType(file);
      if (!kind) return toast.error("Attach a real PDF, JPG, PNG or WebP file.");
      if (file.size > 5 * 1024 * 1024) return toast.error("The attachment must be under 5 MB.");
      setUploading(true);
      const ext = kind === "application/pdf" ? "pdf" : kind.split("/")[1].replace("jpeg", "jpg");
      const path = `${projectId}/log/${crypto.randomUUID()}.${ext}`;
      const { error } = await createClient().storage.from("evidence").upload(path, file, { contentType: kind, upsert: false });
      setUploading(false);
      if (error) return toast.error("The attachment didn't upload. Nothing was saved.");
      (form.elements.namedItem("attachment_path") as HTMLInputElement).value = path;
      (form.elements.namedItem("attachment_mime") as HTMLInputElement).value = kind;
    }
    onSubmit({ ...e, currentTarget: form, preventDefault: () => undefined } as React.FormEvent<HTMLFormElement>);
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="attachment_path" defaultValue="" />
      <input type="hidden" name="attachment_mime" defaultValue="" />
      <SelectField
        name="kind"
        label="What"
        required
        defaultValue={defaultKind}
        error={errors.kind}
        options={LOG_ENTRY_KINDS.map((k) => ({ value: k, label: LOG_ENTRY_LABEL[k] }))}
      />
      <TextField name="occurred_on" label="Date" type="date" required defaultValue={today()} max={today()} error={errors.occurred_on} />
      <TextField
        name="summary"
        label="Summary"
        required
        defaultValue={defaults?.summary ?? ""}
        error={errors.summary}
        className="sm:col-span-2"
        placeholder="e.g. Donor acknowledged the November report"
      />
      <TextAreaField name="body" label="Details (optional)" rows={3} error={errors.body} className="sm:col-span-2" placeholder="Paste the key lines of the email, or what was agreed." />
      {reports.length > 0 && (
        <SelectField
          name="report_id"
          label="About a report (optional)"
          defaultValue={defaults?.reportId ?? ""}
          placeholder="No report"
          error={errors.report_id}
          className="sm:col-span-2"
          options={reports.map((r) => ({ value: r.id, label: r.label }))}
        />
      )}
      <div className="space-y-1.5 sm:col-span-2">
        <label
          htmlFor="log-file"
          className="flex h-10 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground hover:bg-accent"
        >
          <Paperclip className="size-4" aria-hidden />
          {file ? file.name : "Attach the email as PDF, or a photo (optional)"}
        </label>
        <input id="log-file" type="file" accept={ALLOWED_FILE_TYPES.join(",")} className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </div>
      <Submit pending={pending || uploading}>Add to log</Submit>
    </form>
  );
}

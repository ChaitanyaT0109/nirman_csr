"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { BellRing, HandCoins, Loader2, Megaphone, Receipt, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/form-dialog";
import { SelectField, TextAreaField, TextField, useFormAction } from "@/components/form-kit";
import {
  recordDonation,
  recordExpense,
  requestDonation,
  sendCommitmentReminders,
  sendStakeholderAlert,
} from "@/app/(app)/finance/actions";
import { donationSchema, EXPENSE_CATEGORIES, expenseSchema, fieldErrors, formValues } from "@/lib/validation";

export interface ProjectDonorOption {
  id: string;
  name: string;
  outstanding?: number;
}

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

function Submit({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <div className="flex justify-end pt-2 sm:col-span-2">
      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        {children}
      </Button>
    </div>
  );
}

function DonationForm({ projectId, donors, close }: { projectId: string; donors: ProjectDonorOption[]; close: () => void }) {
  const keys = ["projectId", "donorId", "amount_inr", "received_on", "reference", "note"] as const;
  const { pending, onSubmit, errors } = useFormAction(recordDonation, {
    validate: (fd) => {
      const r = donationSchema.safeParse(formValues(fd, keys));
      return r.success ? null : fieldErrors(r.error);
    },
    onOk: close,
  });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="projectId" value={projectId} />
      <SelectField
        name="donorId"
        label="From donor"
        required
        defaultValue={donors.length === 1 ? donors[0].id : ""}
        placeholder="Pick the donor"
        error={errors.donorId}
        className="sm:col-span-2"
        options={donors.map((d) => ({ value: d.id, label: d.outstanding ? `${d.name} (₹${d.outstanding.toLocaleString("en-IN")} still due)` : d.name }))}
      />
      <TextField name="amount_inr" label="Amount (₹)" required inputMode="decimal" error={errors.amount_inr} placeholder="500000" />
      <TextField name="received_on" label="Date received" type="date" required defaultValue={today()} max={today()} error={errors.received_on} />
      <TextField name="reference" label="Reference" error={errors.reference} hint="UTR, cheque or receipt number" className="sm:col-span-2" />
      <TextAreaField name="note" label="Note" rows={2} error={errors.note} className="sm:col-span-2" />
      <p className="text-xs text-muted-foreground sm:col-span-2">
        Saving sends the donor an in-app thank-you and alerts this project&apos;s Partnerships and Operations team.
      </p>
      <Submit pending={pending}>Record donation</Submit>
    </form>
  );
}

export function RecordDonationDialog({ projectId, donors }: { projectId: string; donors: ProjectDonorOption[] }) {
  return (
    <FormDialog
      variant="default"
      size="sm"
      trigger={
        <>
          <HandCoins aria-hidden /> Record donation
        </>
      }
      title="Record money received"
      description="Only record money that has actually arrived in Nirmaan's account."
    >
      {(close) => <DonationForm projectId={projectId} donors={donors} close={close} />}
    </FormDialog>
  );
}

function ExpenseForm({ projectId, donors, close }: { projectId: string; donors: ProjectDonorOption[]; close: () => void }) {
  const keys = ["projectId", "category", "amount_inr", "spent_on", "description", "donorId"] as const;
  const { pending, onSubmit, errors } = useFormAction(recordExpense, {
    validate: (fd) => {
      const r = expenseSchema.safeParse(formValues(fd, keys));
      return r.success ? null : fieldErrors(r.error);
    },
    onOk: close,
  });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="projectId" value={projectId} />
      <SelectField
        name="category"
        label="Category"
        required
        defaultValue=""
        placeholder="Pick a category"
        error={errors.category}
        options={Object.entries(EXPENSE_CATEGORIES).map(([value, label]) => ({ value, label }))}
      />
      <TextField name="amount_inr" label="Amount (₹)" required inputMode="decimal" error={errors.amount_inr} placeholder="25000" />
      <TextField name="spent_on" label="Date" type="date" required defaultValue={today()} max={today()} error={errors.spent_on} />
      <SelectField
        name="donorId"
        label="Paid from (optional)"
        defaultValue=""
        placeholder="General project funds"
        error={errors.donorId}
        hint="Pick a donor when this was paid from their funds (required for FCRA funds)."
        options={donors.map((d) => ({ value: d.id, label: d.name }))}
      />
      <TextAreaField name="description" label="What was it for?" rows={2} error={errors.description} className="sm:col-span-2" placeholder="e.g. Trainer fees, batch 3 (20 youth)" />
      <Submit pending={pending}>Record spending</Submit>
    </form>
  );
}

export function RecordExpenseDialog({ projectId, donors }: { projectId: string; donors: ProjectDonorOption[] }) {
  return (
    <FormDialog
      size="sm"
      trigger={
        <>
          <Receipt aria-hidden /> Record spending
        </>
      }
      title="Record spending"
      description="Spending is counted against the project budget and shown in the spending split."
    >
      {(close) => <ExpenseForm projectId={projectId} donors={donors} close={close} />}
    </FormDialog>
  );
}

function RequestForm({ projectId, donors, close }: { projectId: string; donors: ProjectDonorOption[]; close: () => void }) {
  const { pending, onSubmit, errors } = useFormAction(requestDonation, { onOk: close });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="projectId" value={projectId} />
      <SelectField
        name="donorId"
        label="Donor"
        required
        defaultValue={donors.length === 1 ? donors[0].id : ""}
        placeholder="Pick a donor"
        error={errors.donorId}
        options={donors.map((d) => ({ value: d.id, label: d.name }))}
      />
      <TextField name="amount" label="Amount requested (₹)" inputMode="decimal" error={errors.amount} hint="Optional" />
      <TextAreaField
        name="message"
        label="Message"
        rows={3}
        error={errors.message}
        className="sm:col-span-2"
        placeholder="e.g. The next training batch starts on 15 January; your second instalment will fund it."
      />
      <Submit pending={pending}>
        <Send aria-hidden /> Send request
      </Submit>
    </form>
  );
}

export function RequestDonationDialog({ projectId, donors }: { projectId: string; donors: ProjectDonorOption[] }) {
  return (
    <FormDialog
      size="sm"
      trigger={
        <>
          <BellRing aria-hidden /> Request donation
        </>
      }
      title="Ask a donor to contribute"
      description="The donor's accounts get an in-app request with Nirmaan's contact details."
    >
      {(close) => <RequestForm projectId={projectId} donors={donors} close={close} />}
    </FormDialog>
  );
}

function AlertForm({ projectId, close }: { projectId: string; close: () => void }) {
  const { pending, onSubmit, errors } = useFormAction(sendStakeholderAlert, { onOk: close });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="projectId" value={projectId} />
      <SelectField
        name="audience"
        label="Send to"
        required
        defaultValue="everyone"
        error={errors.audience}
        className="sm:col-span-2"
        options={[
          { value: "everyone", label: "Everyone: project team, admins and the project's donors" },
          { value: "team", label: "Project team and admins only" },
          { value: "donors", label: "The project's donors only" },
        ]}
      />
      <TextField name="title" label="Subject" required error={errors.title} className="sm:col-span-2" placeholder="e.g. Site visit moved to 20 December" />
      <TextAreaField name="body" label="Message" rows={4} error={errors.body} className="sm:col-span-2" />
      <Submit pending={pending}>
        <Megaphone aria-hidden /> Send alert
      </Submit>
    </form>
  );
}

export function AlertStakeholdersDialog({ projectId }: { projectId: string }) {
  return (
    <FormDialog
      size="sm"
      trigger={
        <>
          <Megaphone aria-hidden /> Alert stakeholders
        </>
      }
      title="Alert this project's stakeholders"
      description="Everyone you pick sees it in their notifications."
    >
      {(close) => <AlertForm projectId={projectId} close={close} />}
    </FormDialog>
  );
}

export function SendRemindersButton() {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await sendCommitmentReminders();
          if (r.ok) toast.success(r.message);
          else toast.error(r.message);
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <BellRing aria-hidden />}
      Send due reminders
    </Button>
  );
}

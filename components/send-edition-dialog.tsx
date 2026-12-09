"use client";

import { Mail, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialog } from "@/components/form-dialog";
import { TextAreaField, useFormAction } from "@/components/form-kit";
import { sendEdition } from "@/app/(app)/reports/actions";

export function SendEditionDialog({
  reportId,
  donorName,
  accounts,
  contactEmail,
  mailtoHref,
}: {
  reportId: string;
  donorName: string;
  accounts: number;
  contactEmail: string | null;
  mailtoHref: string | null;
}) {
  return (
    <FormDialog
      trigger={
        <>
          <Send aria-hidden /> Send to donor
        </>
      }
      title={`Send this edition to ${donorName}`}
      description="The edition itself never changes; sending only tells the donor it's ready and records that you sent it."
      variant="default"
      size="sm"
    >
      {(close) => <SendForm {...{ reportId, accounts, contactEmail, mailtoHref, close }} />}
    </FormDialog>
  );
}

function SendForm({
  reportId,
  accounts,
  contactEmail,
  mailtoHref,
  close,
}: {
  reportId: string;
  accounts: number;
  contactEmail: string | null;
  mailtoHref: string | null;
  close: () => void;
}) {
  const { pending, onSubmit, errors } = useFormAction(sendEdition, { onOk: close });
  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="reportId" value={reportId} />
      <ul className="space-y-1 rounded-md bg-muted p-3 text-sm">
        <li>
          <span className="font-medium">In the app: </span>
          {accounts
            ? `${accounts} donor account${accounts === 1 ? "" : "s"} will get a notification with a link to this edition.`
            : "This donor has no account yet, so nobody is notified in the app. Use the email draft below, or print to PDF."}
        </li>
        <li>
          <span className="font-medium">By email: </span>
          {contactEmail ? `opens a ready-to-send draft to ${contactEmail} in your own mail app.` : "no contact email on file for this donor."}
        </li>
      </ul>
      <TextAreaField
        name="message"
        label="Short message (optional)"
        rows={3}
        maxLength={1000}
        placeholder="e.g. Batch 2 finished a week early. Thank you for your support!"
        error={errors.message}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {mailtoHref ? (
          <Button asChild variant="outline" size="sm">
            <a href={mailtoHref}>
              <Mail aria-hidden /> Open email draft
            </a>
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" disabled={pending}>
          <Send aria-hidden /> {pending ? "Sending…" : accounts ? "Send in the app" : "Mark as sent"}
        </Button>
      </div>
    </form>
  );
}

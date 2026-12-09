"use client";

import { useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField, useFormAction } from "@/components/form-kit";
import { reviewSignup } from "@/app/(app)/donors/actions";

export function SignupReview({
  signupId,
  organisation,
  donors,
  suggestedDonorId,
}: {
  signupId: string;
  organisation: string;
  donors: { id: string; name: string }[];
  /** An existing donor with the same or a similar name, if any. */
  suggestedDonorId: string | null;
}) {
  const [decision, setDecision] = useState<"approve" | "reject">("approve");
  const [link, setLink] = useState(suggestedDonorId ?? "");
  const { pending, onSubmit, errors } = useFormAction(reviewSignup);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3 rounded-lg border bg-muted/30 p-3">
      <input type="hidden" name="signupId" value={signupId} />
      <input type="hidden" name="decision" value={decision} />
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Decision">
        <Button type="button" size="sm" variant={decision === "approve" ? "default" : "outline"} role="radio" aria-checked={decision === "approve"} onClick={() => setDecision("approve")}>
          <Check aria-hidden /> Approve
        </Button>
        <Button type="button" size="sm" variant={decision === "reject" ? "destructive" : "outline"} role="radio" aria-checked={decision === "reject"} onClick={() => setDecision("reject")}>
          <X aria-hidden /> Decline
        </Button>
      </div>
      {decision === "approve" ? (
        <SelectField
          name="existingDonorId"
          label="Donor organisation"
          value={link}
          onChange={(e) => setLink(e.target.value)}
          error={errors.existingDonorId}
          hint={
            link
              ? "The account joins this existing donor and immediately sees every project it funds. Only do this after confirming they work there."
              : `Creates “${organisation}” in the donor directory with the contact details they gave.`
          }
          options={[{ value: "", label: `Create new donor: ${organisation}` }, ...donors.map((d) => ({ value: d.id, label: `Link to existing: ${d.name}` }))]}
        />
      ) : null}
      <TextAreaField
        name="note"
        label={decision === "reject" ? "Reason (the donor will see this)" : "Note (optional)"}
        rows={2}
        error={errors.note}
        placeholder={decision === "reject" ? "e.g. We couldn't confirm this organisation. Please email contact@nirmaan.org with your CSR registration." : "e.g. Verified by phone with their CSR head"}
      />
      <div className="flex justify-end">
        <Button type="submit" size="sm" disabled={pending} variant={decision === "reject" ? "destructive" : "default"}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {decision === "approve" ? (link ? "Approve and link" : "Approve and create donor") : "Decline sign-up"}
        </Button>
      </div>
    </form>
  );
}

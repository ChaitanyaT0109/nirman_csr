"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField, TextField, useFormAction } from "@/components/form-kit";
import { saveDonor } from "@/app/(app)/donors/actions";
import { donorSchema, fieldErrors, formatPhone, formValues, FUNDING_TYPES, normalisePhone } from "@/lib/validation";

export interface DonorFormValues {
  id?: string;
  name: string;
  funding_type: "domestic" | "foreign_fcra";
  contact_person: string | null;
  contact_email: string | null;
  phone: string | null;
  address: string | null;
}

const KEYS = ["name", "funding_type", "contact_person", "contact_email", "phone", "address"] as const;

export function DonorForm({ initial, onSaved }: { initial?: DonorFormValues; onSaved?: () => void }) {
  const [phone, setPhone] = useState(initial?.phone ? formatPhone(initial.phone) : "");
  const { pending, onSubmit, errors } = useFormAction(saveDonor, {
    validate: (fd) => {
      const r = donorSchema.safeParse(formValues(fd, KEYS));
      return r.success ? null : fieldErrors(r.error);
    },
    onOk: onSaved,
  });
  const normalised = phone.trim() ? normalisePhone(phone) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <TextField
        name="name"
        label="Organisation name"
        required
        defaultValue={initial?.name}
        error={errors.name}
        placeholder="e.g. Northwind Bank CSR"
        className="sm:col-span-2"
        autoComplete="organization"
      />
      <SelectField
        name="funding_type"
        label="Type of funds"
        required
        defaultValue={initial?.funding_type ?? "domestic"}
        error={errors.funding_type}
        hint="Foreign contributions must be received and spent under FCRA, never pooled with domestic funds."
        options={Object.entries(FUNDING_TYPES).map(([value, label]) => ({ value, label }))}
      />
      <TextField
        name="contact_person"
        label="Contact person"
        defaultValue={initial?.contact_person ?? ""}
        error={errors.contact_person}
        placeholder="e.g. Priya Sharma, CSR Lead"
        autoComplete="name"
      />
      <TextField
        name="contact_email"
        label="Email"
        type="email"
        inputMode="email"
        defaultValue={initial?.contact_email ?? ""}
        error={errors.contact_email}
        hint="Email or phone is required."
        placeholder="csr@company.com"
        autoComplete="email"
      />
      <TextField
        name="phone"
        label="Phone"
        type="tel"
        inputMode="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        error={errors.phone}
        hint={
          normalised
            ? `Will be saved as ${formatPhone(normalised)}`
            : "10-digit Indian mobile, or include the country code (+1 …)"
        }
        placeholder="98765 43210"
        autoComplete="tel"
      />
      <TextAreaField
        name="address"
        label="Address"
        rows={2}
        defaultValue={initial?.address ?? ""}
        error={errors.address}
        className="sm:col-span-2"
        autoComplete="street-address"
      />
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {initial?.id ? "Save donor" : "Register donor"}
        </Button>
      </div>
    </form>
  );
}

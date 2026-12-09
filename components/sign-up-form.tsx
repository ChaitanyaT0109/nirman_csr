"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SelectField, TextAreaField, TextField, useFormAction } from "@/components/form-kit";
import { signUpDonor } from "@/app/auth/sign-up/actions";
import { signUpSchema, SIGNUP_KEYS } from "@/lib/signup";
import { fieldErrors, formatPhone, formValues, FUNDING_TYPES, normalisePhone } from "@/lib/validation";

export function SignUpForm() {
  const [phone, setPhone] = useState("");
  const { pending, onSubmit, errors } = useFormAction(signUpDonor, {
    validate: (fd) => {
      const r = signUpSchema.safeParse(formValues(fd, SIGNUP_KEYS));
      return r.success ? null : fieldErrors(r.error);
    },
  });
  const normalised = phone.trim() ? normalisePhone(phone) : null;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      {/* Honeypot: hidden from people, filled by bots */}
      <div className="absolute -left-[9999px]" aria-hidden>
        <label htmlFor="website">Website</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" />
      </div>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-sm font-semibold">About you</legend>
        <TextField name="contact_person" label="Your full name" required error={errors.contact_person} autoComplete="name" className="sm:col-span-2" />
        <TextField name="email" label="Work email" type="email" inputMode="email" required error={errors.email} autoComplete="email" placeholder="you@company.com" />
        <TextField
          name="phone"
          label="Mobile"
          type="tel"
          inputMode="tel"
          required
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={errors.phone}
          hint={normalised ? `We'll save it as ${formatPhone(normalised)}` : "10-digit Indian mobile, or with country code"}
          autoComplete="tel"
          placeholder="98765 43210"
        />
        <TextField name="password" label="Password" type="password" required error={errors.password} hint="At least 10 characters, with a number" autoComplete="new-password" />
        <TextField name="confirm" label="Confirm password" type="password" required error={errors.confirm} autoComplete="new-password" />
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-sm font-semibold">Your organisation</legend>
        <TextField name="organisation_name" label="Organisation name" required error={errors.organisation_name} autoComplete="organization" className="sm:col-span-2" placeholder="e.g. Acme Corp CSR Foundation" />
        <SelectField
          name="funding_type"
          label="Type of funds"
          required
          defaultValue="domestic"
          error={errors.funding_type}
          hint="Foreign contributions are received under FCRA."
          options={Object.entries(FUNDING_TYPES).map(([value, label]) => ({ value, label }))}
        />
        <TextField name="address" label="Address" error={errors.address} autoComplete="street-address" />
        <TextAreaField
          name="message"
          label="What would you like to support? (optional)"
          rows={2}
          error={errors.message}
          className="sm:col-span-2"
          placeholder="e.g. Youth employment in Hyderabad, around ₹25 lakh this financial year"
        />
      </fieldset>

      <div className="space-y-1.5">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="consent" className="mt-0.5 size-4 accent-primary" aria-invalid={Boolean(errors.consent) || undefined} />
          <span>
            Nirmaan may use these details to verify my organisation and contact me about my donation. They are not shared with other donors.
          </span>
        </label>
        {errors.consent && (
          <p className="text-xs text-destructive" role="alert">
            {errors.consent}
          </p>
        )}
      </div>

      <Button type="submit" className="h-11 w-full text-base" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden />}
        Create donor account
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/auth/login" className="font-medium text-primary hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}

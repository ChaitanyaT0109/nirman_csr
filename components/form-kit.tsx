"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { ActionResult } from "@/lib/validation";

export type { ActionResult };

/**
 * Submits a form to a server action without React's automatic form reset, so a person never
 * loses what they typed when something needs fixing. Optional client-side validation runs the
 * same zod rules as the server first, for instant feedback.
 */
export function useFormAction(
  action: (formData: FormData) => Promise<ActionResult>,
  opts: {
    validate?: (formData: FormData) => Record<string, string> | null;
    resetOnOk?: boolean;
    onOk?: (result: ActionResult) => void;
  } = {},
) {
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const formData = new FormData(form);
    const errors = opts.validate?.(formData);
    if (errors && Object.keys(errors).length) {
      setState({ ok: false, message: "Check the highlighted fields.", fieldErrors: errors });
      const first = form.querySelector<HTMLElement>(`[name="${Object.keys(errors)[0]}"]`);
      first?.focus();
      return;
    }
    startTransition(async () => {
      let result: ActionResult;
      try {
        result = await action(formData);
      } catch {
        result = { ok: false, message: "Couldn't reach the server. Check your connection and try again." };
      }
      setState(result);
      if (result.ok) {
        toast.success(result.message);
        if (opts.resetOnOk) form.reset();
        opts.onOk?.(result);
        if (result.redirectTo) router.push(result.redirectTo);
        else router.refresh();
      } else {
        toast.error(result.message);
        const key = Object.keys(result.fieldErrors ?? {})[0];
        if (key) form.querySelector<HTMLElement>(`[name="${key}"]`)?.focus();
      }
    });
  }

  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  return { state, pending, onSubmit, errors };
}

export const selectCls =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive disabled:opacity-60";

export function Field({
  name,
  label,
  error,
  hint,
  required,
  className,
  children,
}: {
  name: string;
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={name}>
        {label}
        {required && (
          <span className="text-destructive" aria-hidden>
            {" "}
            *
          </span>
        )}
      </Label>
      {children}
      {error ? (
        <p id={`${name}-error`} className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${name}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

function describedBy(name: string, error?: string, hint?: string) {
  return error ? `${name}-error` : hint ? `${name}-hint` : undefined;
}

export function TextField({
  name,
  label,
  error,
  hint,
  required,
  className,
  ...input
}: { name: string; label: string; error?: string; hint?: string; className?: string } & Omit<
  React.ComponentProps<"input">,
  "name"
>) {
  return (
    <Field name={name} label={label} error={error} hint={hint} required={required} className={className}>
      <Input
        id={name}
        name={name}
        required={required}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy(name, error, hint)}
        className="h-10"
        {...input}
      />
    </Field>
  );
}

export function TextAreaField({
  name,
  label,
  error,
  hint,
  required,
  className,
  ...input
}: { name: string; label: string; error?: string; hint?: string; className?: string } & Omit<
  React.ComponentProps<"textarea">,
  "name"
>) {
  return (
    <Field name={name} label={label} error={error} hint={hint} required={required} className={className}>
      <Textarea
        id={name}
        name={name}
        required={required}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy(name, error, hint)}
        {...input}
      />
    </Field>
  );
}

export function SelectField({
  name,
  label,
  error,
  hint,
  required,
  className,
  options,
  placeholder,
  ...select
}: {
  name: string;
  label: string;
  error?: string;
  hint?: string;
  className?: string;
  options: { value: string; label: string }[];
  placeholder?: string;
} & Omit<React.ComponentProps<"select">, "name">) {
  return (
    <Field name={name} label={label} error={error} hint={hint} required={required} className={className}>
      <select
        id={name}
        name={name}
        required={required}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy(name, error, hint)}
        className={selectCls}
        {...select}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

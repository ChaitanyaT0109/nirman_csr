"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, Plus, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField, TextAreaField, TextField, selectCls, useFormAction } from "@/components/form-kit";
import { saveProject } from "@/app/(app)/projects/actions";
import { formatINR } from "@/lib/format";
import { parseProjectForm, PROGRAMS, PROJECT_STATUS, type DonorRowInput } from "@/lib/validation";
import { VERTICALS } from "@/lib/verticals";
import { cn } from "@/lib/utils";

export interface ProjectFormValues {
  id?: string;
  title: string;
  program: string;
  location: string | null;
  budget_inr: number | null;
  start_date: string | null;
  end_date: string | null;
  status: keyof typeof PROJECT_STATUS;
  notes: string | null;
  vertical?: string | null;
  district?: string | null;
  state?: string | null;
  beneficiaries?: number | null;
  seeking_funding?: boolean;
  donors: DonorRowInput[];
}

export interface DonorOption {
  id: string;
  name: string;
  funding_type: string;
}

export interface PersonOption {
  id: string;
  name: string;
}

const emptyRow = (): DonorRowInput => ({ donorId: "", committed: "", endsOn: "" });

export function ProjectForm({
  initial,
  donors,
  people,
  budgetLocked = false,
}: {
  initial?: ProjectFormValues;
  donors: DonorOption[];
  /** Running project, non-admin: the budget changes only through a donor-approved budget change. */
  budgetLocked?: boolean;
  /** Staff who can be given access when registering a project (register only). */
  people?: PersonOption[];
}) {
  const editing = Boolean(initial?.id);
  const [rows, setRows] = useState<DonorRowInput[]>(initial?.donors.length ? initial.donors : [emptyRow()]);
  const [budget, setBudget] = useState(initial?.budget_inr ? String(initial.budget_inr) : "");
  const { pending, onSubmit, errors } = useFormAction(saveProject, {
    validate: (fd) => {
      const r = parseProjectForm(fd);
      return r.ok ? null : r.errors;
    },
  });

  const committed = rows.reduce((n, r) => n + (Number(r.committed.replace(/[₹,\s]/g, "")) || 0), 0);
  const budgetNum = Number(budget.replace(/[₹,\s]/g, "")) || 0;
  const update = (i: number, patch: Partial<DonorRowInput>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const makeLead = (i: number) => setRows((rs) => [rs[i], ...rs.filter((_, j) => j !== i)]);
  const fcra = (id: string) => donors.find((d) => d.id === id)?.funding_type === "foreign_fcra";

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}
      <input type="hidden" name="donors" value={JSON.stringify(rows)} />

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-3 text-base font-semibold">Project details</legend>
        <TextField name="title" label="Project name" required defaultValue={initial?.title} error={errors.title} className="sm:col-span-2" placeholder="e.g. Youth Skilling & Placement — Gachibowli" />
        <SelectField
          name="program"
          label="Programme"
          required
          defaultValue={initial?.program ?? ""}
          error={errors.program}
          placeholder="Pick a programme"
          options={Array.from(new Set([...PROGRAMS, ...(initial?.program ? [initial.program] : [])])).map((p) => ({ value: p, label: p }))}
        />
        <SelectField
          name="vertical"
          label="Vertical"
          defaultValue={initial?.vertical ?? ""}
          error={errors.vertical}
          placeholder="Pick a vertical"
          options={Object.entries(VERTICALS).map(([value, v]) => ({ value, label: v.label }))}
        />
        <TextField name="location" label="School or village" defaultValue={initial?.location ?? ""} error={errors.location} placeholder="e.g. ZPHS Gachibowli" />
        <TextField name="district" label="District" defaultValue={initial?.district ?? ""} error={errors.district} placeholder="e.g. Ranga Reddy" />
        <TextField name="state" label="State" defaultValue={initial?.state ?? ""} error={errors.state} placeholder="e.g. Telangana" />
        <TextField
          name="beneficiaries"
          label="People reached"
          inputMode="numeric"
          defaultValue={initial?.beneficiaries != null ? String(initial.beneficiaries) : ""}
          error={errors.beneficiaries}
          placeholder="e.g. 400"
        />
        <label className="flex items-start gap-2 self-end pb-2 text-sm">
          <input type="checkbox" name="seeking_funding" defaultChecked={initial?.seeking_funding ?? false} className="mt-0.5 size-4 accent-primary" />
          <span>
            Open to co-funders
            <span className="block text-xs text-muted-foreground">Listed on donors&apos; Funding page (project facts and the gap only).</span>
          </span>
        </label>
        <SelectField
          name="status"
          label="Status"
          required
          defaultValue={initial?.status ?? "active"}
          error={errors.status}
          hint={editing ? "Changing the status notifies the project team." : undefined}
          options={Object.entries(PROJECT_STATUS).map(([value, label]) => ({ value, label }))}
        />
        <TextAreaField name="notes" label="Notes" rows={2} defaultValue={initial?.notes ?? ""} error={errors.notes} className="sm:col-span-2" />
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-3 text-base font-semibold">Cost and time</legend>
        <TextField
          name="budget_inr"
          label="Budget (₹)"
          required
          inputMode="decimal"
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
          readOnly={budgetLocked}
          error={errors.budget_inr}
          hint={
            budgetLocked
              ? "Running project: change it from Money → Budget, with the donor's approval."
              : budgetNum > 0
                ? formatINR(budgetNum)
                : "Total approved budget in rupees"
          }
          placeholder="4000000"
        />
        <TextField name="start_date" label="Start date" type="date" required defaultValue={initial?.start_date ?? ""} error={errors.start_date} />
        <TextField name="end_date" label="End date" type="date" required defaultValue={initial?.end_date ?? ""} error={errors.end_date} />
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="mb-1 text-base font-semibold">Donors</legend>
        <p className="text-sm text-muted-foreground">
          A project can have several donors. The first is the lead donor. Each donor&apos;s commitment and its end date drive
          collection alerts and expiry reminders.{" "}
          <Link href="/donors/new" target="_blank" className="font-medium text-primary hover:underline">
            Donor not listed? Register them
          </Link>
        </p>
        <div className="space-y-2" role="group" aria-describedby={errors.donors ? "donors-error" : undefined}>
          <div className="hidden grid-cols-[1fr_10rem_10rem_5.5rem] gap-2 px-1 text-xs font-medium text-muted-foreground sm:grid">
            <span>Donor</span>
            <span>Committed (₹)</span>
            <span>Commitment ends</span>
            <span />
          </div>
          {rows.map((row, i) => (
            <div key={i} className={cn("grid gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_10rem_10rem_5.5rem] sm:items-center", i === 0 && "border-primary/40 bg-primary/5")}>
              <div>
                <label className="sr-only" htmlFor={`donor-${i}`}>
                  {i === 0 ? "Lead donor" : `Co-funder ${i}`}
                </label>
                <select
                  id={`donor-${i}`}
                  className={selectCls}
                  value={row.donorId}
                  onChange={(e) => update(i, { donorId: e.target.value })}
                  aria-invalid={Boolean(errors.donors && !row.donorId) || undefined}
                >
                  <option value="">{i === 0 ? "Pick the lead donor" : "Pick a co-funder"}</option>
                  {donors
                    .filter((d) => d.id === row.donorId || !rows.some((r) => r.donorId === d.id))
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                        {d.funding_type === "foreign_fcra" ? " (FCRA)" : ""}
                      </option>
                    ))}
                </select>
                <span className="mt-1 block px-1 text-xs text-muted-foreground">
                  {i === 0 ? "Lead donor" : "Co-funder"}
                  {fcra(row.donorId) ? " · foreign funds: keep spending separate" : ""}
                </span>
              </div>
              <div>
                <label className="sr-only" htmlFor={`committed-${i}`}>Committed amount in rupees</label>
                <Input id={`committed-${i}`} className="h-10" inputMode="decimal" placeholder="Amount" value={row.committed} onChange={(e) => update(i, { committed: e.target.value })} />
              </div>
              <div>
                <label className="sr-only" htmlFor={`ends-${i}`}>Commitment ends on</label>
                <Input id={`ends-${i}`} className="h-10" type="date" value={row.endsOn} onChange={(e) => update(i, { endsOn: e.target.value })} />
              </div>
              <div className="flex justify-end gap-1">
                {i > 0 && (
                  <Button type="button" variant="ghost" size="icon" onClick={() => makeLead(i)} title="Make lead donor" aria-label="Make lead donor">
                    <Star aria-hidden />
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={rows.length === 1}
                  onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  title="Remove donor"
                  aria-label="Remove donor"
                >
                  <Trash2 aria-hidden />
                </Button>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setRows((rs) => [...rs, emptyRow()])} disabled={rows.length >= donors.length}>
            <Plus aria-hidden /> Add a co-funder
          </Button>
          <p className={cn("text-sm tabular-nums", budgetNum && committed > budgetNum ? "font-medium text-destructive" : "text-muted-foreground")}>
            Committed {formatINR(committed)}
            {budgetNum > 0 && ` of ${formatINR(budgetNum)} budget (${Math.round((committed / budgetNum) * 100)}%)`}
          </p>
        </div>
        {errors.donors && (
          <p id="donors-error" className="text-sm text-destructive" role="alert">
            {errors.donors}
          </p>
        )}
      </fieldset>

      {!editing && people && (
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-1 text-base font-semibold">Team (optional)</legend>
          <SelectField name="opsUserId" label="Operations manager" defaultValue="" placeholder="Assign later" options={people.map((p) => ({ value: p.id, label: p.name }))} hint="Logs progress updates from the field." />
          <SelectField name="partnershipsUserId" label="Partnerships lead" defaultValue="" placeholder="Assign later" options={people.map((p) => ({ value: p.id, label: p.name }))} hint="Reviews updates and talks to donors." />
        </fieldset>
      )}

      <div className="flex justify-end gap-2 border-t pt-4">
        <Button asChild variant="outline" type="button">
          <Link href={initial?.id ? `/projects/${initial.id}` : "/projects"}>Cancel</Link>
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden />}
          {editing ? "Save project" : "Register project"}
        </Button>
      </div>
    </form>
  );
}

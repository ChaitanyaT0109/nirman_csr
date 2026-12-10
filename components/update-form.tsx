"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import imageCompression from "browser-image-compression";
import { z } from "zod";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { STATUS_ICONS } from "@/components/status-badge";
import { QuickUpdateAssist } from "@/components/ai-tools";
import { createClient } from "@/lib/supabase/client";
import { hasPersonalData } from "@/lib/personal-data";
import { statusMeta, type MilestoneStatus } from "@/lib/status";
import { cn } from "@/lib/utils";

export interface MilestoneOption {
  id: string;
  title: string;
  unit: string;
  kind: "number" | "deliverable";
  summary: string;
}

export type ReportedStatus = "on_track" | "at_risk" | "delayed" | "completed";

const STATUSES: { value: ReportedStatus; status: MilestoneStatus }[] = [
  { value: "on_track", status: "on_track" },
  { value: "at_risk", status: "at_risk" },
  { value: "delayed", status: "delayed" },
  { value: "completed", status: "complete" },
];

const ALLOWED = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const; // also the file picker's accept list
const MAX_BYTES = 5 * 1024 * 1024;
type Allowed = (typeof ALLOWED)[number];

/** Identifies the file from its magic bytes. Returns null for anything that isn't an allowed type. */
async function sniffType(file: File): Promise<Allowed | null> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && ascii(1, 4) === "PNG" && b[4] === 0x0d && b[5] === 0x0a) return "image/png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(0, 5) === "%PDF-") return "application/pdf";
  return null;
}

/** This month and the two before it (India time), as first-of-month dates. */
function recentMonths() {
  const [y, m] = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).split("-").map(Number);
  return [0, 1, 2].map((back) => {
    const d = new Date(Date.UTC(y, m - 1 - back, 1));
    const value = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
    return { value, label: back === 0 ? `${label} (this month)` : label };
  });
}

const schema = z
  .object({
    milestoneId: z.string().uuid("Pick a line item"),
    status: z.enum(["", "on_track", "at_risk", "delayed", "completed"]),
    value: z
      .string()
      .trim()
      .refine((v) => v === "" || (!Number.isNaN(Number(v)) && Number(v) >= 0), "Enter a number (0 or more)")
      .refine((v) => v === "" || Number(v) <= 10_000_000, "That looks too large"),
    note: z
      .string()
      .trim()
      .max(2000, "Keep the note under 2,000 characters")
      .refine((v) => !hasPersonalData(v), "Remove phone numbers, ID numbers and email addresses from the note"),
  })
  .refine((d) => d.status || d.value || d.note, { message: "Pick a status, enter a figure or write a note", path: ["status"] });

export function UpdateForm({
  projectId,
  milestones,
  defaultMilestoneId,
  defaultValue = "",
  defaultNote = "",
  defaultStatus = "",
  ai = false,
}: {
  projectId: string;
  milestones: MilestoneOption[];
  defaultMilestoneId?: string;
  defaultValue?: string;
  defaultNote?: string;
  defaultStatus?: ReportedStatus | "";
  /** Show the AI quick-update helper (only when the server has an AI key). */
  ai?: boolean;
}) {
  const router = useRouter();
  const months = recentMonths();
  const [milestoneId, setMilestoneId] = useState(defaultMilestoneId ?? milestones[0]?.id ?? "");
  const [status, setStatus] = useState<ReportedStatus | "">(defaultStatus);
  const [month, setMonth] = useState(months[0].value);
  const [value, setValue] = useState(defaultValue);
  const [note, setNote] = useState(defaultNote);
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = milestones.find((m) => m.id === milestoneId);
  const isNumber = selected?.kind === "number";

  const fill = (v: { milestoneId?: string; status?: ReportedStatus | ""; value?: string; note?: string }) => {
    if (v.milestoneId && milestones.some((m) => m.id === v.milestoneId)) setMilestoneId(v.milestoneId);
    if (v.status !== undefined) setStatus(v.status);
    if (v.value !== undefined) setValue(v.value);
    if (v.note !== undefined) setNote(v.note);
  };

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = schema.safeParse({ milestoneId, status, value: isNumber ? value : "", note });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the form");
      return;
    }
    if (file && file.size > MAX_BYTES * 3) {
      setError("File is too large (max 5 MB after compression).");
      return;
    }
    // Trust the file's first bytes, not its name or the browser's guess: a renamed .exe stays out.
    const kind = file ? await sniffType(file) : null;
    if (file && !kind) {
      setError("Evidence must be a real JPG, PNG or WebP photo, or a PDF.");
      return;
    }

    setBusy(true);
    const supabase = createClient();
    let uploadedPath: string | null = null;
    try {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Your session expired. Please sign in again.");

      // 1. Upload the evidence FIRST, so an update never reaches a reviewer missing the file it promised.
      if (file && kind) {
        // Re-encoding photos in the browser strips EXIF metadata (incl. GPS location).
        let upload: File | Blob = file;
        if (kind !== "application/pdf") {
          upload = await imageCompression(file, { maxSizeMB: 1, maxWidthOrHeight: 1920, useWebWorker: true, preserveExif: false, fileType: kind });
        }
        if (upload.size > MAX_BYTES) throw new Error("File is still over 5 MB after compression.");
        const ext = kind === "application/pdf" ? "pdf" : kind.split("/")[1].replace("jpeg", "jpg");
        const path = `${projectId}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage.from("evidence").upload(path, upload, { contentType: kind, upsert: false });
        if (upErr) throw new Error("The file didn't upload. Check your connection and try again; nothing was submitted.");
        uploadedPath = path;
      }

      // 2. Then the update itself: a figure when there is one, otherwise a status/note update
      const hasFigure = isNumber && parsed.data.value !== "";
      const { data: update, error: insErr } = await supabase
        .from("progress_updates")
        .insert({
          milestone_id: parsed.data.milestoneId,
          value_form: hasFigure ? "exact" : "status",
          metric_value: hasFigure ? Number(parsed.data.value) : null,
          reported_status: parsed.data.status || null,
          period_month: month,
          note: parsed.data.note || null,
          submitted_by: auth.user.id,
        })
        .select("id")
        .single();
      if (insErr) throw insErr;

      // 3. Link the file to it
      if (uploadedPath && kind) {
        const { error: evErr } = await supabase.from("evidence").insert({
          update_id: update.id,
          storage_path: uploadedPath,
          mime_type: kind,
          has_consent: consent,
          uploaded_by: auth.user.id,
        });
        if (evErr) throw new Error("The update was submitted, but the file couldn't be attached. Tell your Partnerships contact.");
        uploadedPath = null;
      }

      toast.success("Update submitted for approval");
      router.push("/my-work");
      router.refresh();
    } catch (err) {
      // Best effort: don't leave an orphaned file behind if the update itself failed
      if (uploadedPath) await supabase.storage.from("evidence").remove([uploadedPath]).catch(() => undefined);
      const msg = err instanceof Error ? err.message : "Something went wrong";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  }

  if (milestones.length === 0) {
    return <p className="text-sm text-muted-foreground">This project has no agreed line items yet.</p>;
  }

  return (
    <div className="space-y-4">
      {ai && <QuickUpdateAssist projectId={projectId} onFill={fill} />}
      <Card>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="milestone">Line item</Label>
              <select
                id="milestone"
                className="h-11 w-full rounded-md border bg-background px-3 text-sm"
                value={milestoneId}
                onChange={(e) => setMilestoneId(e.target.value)}
              >
                {milestones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
              {selected?.summary && <p className="text-xs text-muted-foreground">{selected.summary}</p>}
            </div>

            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-medium">Status this month</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {STATUSES.map((s) => {
                  const Icon = STATUS_ICONS[s.status];
                  const meta = statusMeta(s.status);
                  const on = status === s.value;
                  return (
                    <label
                      key={s.value}
                      className={cn(
                        "flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2 text-sm font-medium transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
                        on ? meta.className : "hover:bg-accent",
                      )}
                    >
                      <input
                        type="radio"
                        name="status"
                        value={s.value}
                        checked={on}
                        onChange={() => setStatus(s.value)}
                        onClick={() => on && setStatus("")}
                        className="sr-only"
                      />
                      <Icon className="size-4" aria-hidden />
                      {meta.label}
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="month">Month</Label>
                <select
                  id="month"
                  className="h-11 w-full rounded-md border bg-background px-3 text-sm"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                >
                  {months.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              {isNumber && (
                <div className="space-y-2">
                  <Label htmlFor="value">New {selected?.unit ?? "units"} since last update (optional)</Label>
                  <Input
                    id="value"
                    inputMode="decimal"
                    type="number"
                    min={0}
                    step="any"
                    className="h-11 text-base"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder="e.g. 45"
                  />
                </div>
              )}
            </div>
            {isNumber && <p className="-mt-3 text-xs text-muted-foreground">Enter only what is new. Approved figures add up toward the target.</p>}

            <div className="space-y-2">
              <Label htmlFor="note">What happened?</Label>
              <Textarea
                id="note"
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. UPS installed in 2 of 3 labs; desktops arrive next week."
              />
              <p className="text-xs text-muted-foreground">Don&apos;t include beneficiaries&apos; names, phone numbers or ID numbers.</p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="file">Evidence (optional): photo or PDF, max 5 MB</Label>
              <label
                htmlFor="file"
                className="flex h-11 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground hover:bg-accent"
              >
                <Upload className="size-4" aria-hidden />
                {file ? file.name : "Take a photo or choose a file"}
              </label>
              <input
                id="file"
                type="file"
                accept={ALLOWED.join(",")}
                capture="environment"
                className="sr-only"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              {file?.type.startsWith("image/") && (
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox checked={consent} onCheckedChange={(v) => setConsent(v === true)} className="mt-0.5" />
                  <span>People shown in this photo (or their guardians) agreed to it being shared with donors.</span>
                </label>
              )}
            </div>

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}

            <Button type="submit" disabled={busy} className="h-11 w-full text-base">
              {busy ? "Submitting…" : "Submit for approval"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

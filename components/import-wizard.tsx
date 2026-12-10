"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, ShieldAlert, Upload, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { parseCSV, toRecords } from "@/lib/csv";
import { FORMAT_LABEL, mapRecords, type ImportMode } from "@/lib/import";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { importSpreadsheet, type ImportResult } from "@/app/(app)/admin/import/actions";

interface Person {
  id: string;
  name: string;
}

const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function ImportWizard({ people }: { people: Person[] }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<{ headers: string[]; records: Record<string, string>[] } | null>(null);
  const [mode, setMode] = useState<ImportMode>("active");
  const [pship, setPship] = useState("");
  const [ops, setOps] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const mapped = useMemo(() => (parsed ? mapRecords(parsed.headers, parsed.records, mode) : null), [parsed, mode]);
  const errors = mapped?.issues.filter((i) => i.level === "error") ?? [];
  const warnings = mapped?.issues.filter((i) => i.level === "warning") ?? [];
  const issuesByLine = useMemo(() => {
    const m = new Map<number, { level: string; message: string }[]>();
    for (const i of mapped?.issues ?? []) m.set(i.line, [...(m.get(i.line) ?? []), i]);
    return m;
  }, [mapped]);

  function load(text: string, name: string) {
    const { headers, records } = toRecords(parseCSV(text));
    if (!headers.length) {
      toast.error("That file looks empty.");
      return;
    }
    setFileName(name);
    setParsed({ headers, records });
    setResult(null);
    setMode(mapRecords(headers, records.slice(0, 50), "active").suggestedMode);
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) {
      toast.error("Excel files: save a copy as CSV first (File, then Save As), then upload the .csv.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      toast.error("File is over 2 MB. Split it into smaller files.");
      return;
    }
    load(await file.text(), file.name);
  }

  async function loadSample(path: string, name: string) {
    const res = await fetch(path);
    load(await res.text(), name);
  }

  function runImport() {
    if (!parsed) return;
    startTransition(async () => {
      const res = await importSpreadsheet({
        headers: parsed.headers,
        records: parsed.records,
        mode,
        partnershipsUserId: pship || null,
        opsUserId: ops || null,
      });
      setResult(res);
      if (res.ok) toast.success(res.message);
      else toast.error(res.message);
    });
  }

  const projectsInFile = mapped ? new Set(mapped.rows.map((r) => `${r.donor}|${r.project}`)).size : 0;
  const donorsInFile = mapped ? new Set(mapped.rows.map((r) => r.donor)).size : 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>1. Choose a file</CardTitle>
          <CardDescription>
            Your existing Excel tracker saved as CSV, our template, or a published-figures dataset. Columns are matched by name
            (e.g. Project, Donor, Milestone, Target, Actual, Due date, Source URL).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <label
            htmlFor="csv"
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-sm text-muted-foreground hover:bg-accent"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              onFile(e.dataTransfer.files?.[0]);
            }}
          >
            <Upload className="size-6" aria-hidden />
            {fileName ? (
              <span className="font-medium text-foreground">{fileName}</span>
            ) : (
              <span>Drop a .csv here or click to choose</span>
            )}
          </label>
          <input id="csv" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href="/import-template.csv" download>
                <Download aria-hidden /> Download template
              </a>
            </Button>
            <Button variant="outline" size="sm" onClick={() => loadSample("/samples/excel-tracker-sample.csv", "excel-tracker-sample.csv")}>
              <FileSpreadsheet aria-hidden /> Try: sample Excel tracker
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => loadSample("/samples/nirmaan-published-figures.csv", "nirmaan-published-figures.csv")}
            >
              <FileSpreadsheet aria-hidden /> Try: published Nirmaan figures
            </Button>
          </div>
        </CardContent>
      </Card>

      {mapped && (
        <Card>
          <CardHeader>
            <CardTitle>2. Check the preview</CardTitle>
            <CardDescription>
              Detected: {FORMAT_LABEL[mapped.format]} · {mapped.totalRecords} rows · {donorsInFile} donors · {projectsInFile} projects
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-medium">Import as</legend>
              {(
                [
                  ["active", "Active projects", "Ops keep logging progress here; the Actual column becomes the opening balance."],
                  ["reference", "Published reference", "Read-only figures with their source links, kept apart from live totals."],
                ] as const
              ).map(([value, title, desc]) => (
                <label
                  key={value}
                  className={cn(
                    "flex cursor-pointer gap-2 rounded-lg border p-3 text-sm",
                    mode === value && "border-primary bg-primary/5",
                  )}
                >
                  <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1" />
                  <span>
                    <span className="font-medium">{title}</span>
                    {mapped.suggestedMode === value && <span className="ml-1 text-xs text-muted-foreground">(suggested)</span>}
                    <span className="block text-xs text-muted-foreground">{desc}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="pship">Partnerships lead for new projects (optional)</Label>
                <select id="pship" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={pship} onChange={(e) => setPship(e.target.value)}>
                  <option value="">Admins only for now</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              {mode === "active" && (
                <div className="space-y-1.5">
                  <Label htmlFor="ops">Operations Manager for new projects (optional)</Label>
                  <select id="ops" className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={ops} onChange={(e) => setOps(e.target.value)}>
                    <option value="">Assign later</option>
                    {people.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 text-sm">
              <span className="inline-flex items-center gap-1 rounded-full border border-status-on-track/40 bg-status-on-track/10 px-2.5 py-0.5 text-status-on-track">
                <CheckCircle2 className="size-3.5" aria-hidden /> {mapped.rows.length} ready
              </span>
              {errors.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-status-delayed/40 bg-status-delayed/10 px-2.5 py-0.5 text-status-delayed">
                  <XCircle className="size-3.5" aria-hidden /> {new Set(errors.map((e) => e.line)).size} rows need fixing
                </span>
              )}
              {warnings.length > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-status-at-risk/40 bg-status-at-risk/10 px-2.5 py-0.5 text-status-at-risk">
                  <AlertTriangle className="size-3.5" aria-hidden /> {warnings.length} warnings
                </span>
              )}
            </div>

            {mapped.personalDataColumns.length > 0 && (
              <p className="flex items-start gap-2 rounded-md border border-status-delayed/30 bg-status-delayed/5 p-3 text-sm">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-status-delayed" aria-hidden />
                <span>
                  Not imported (looks like personal data): <strong>{mapped.personalDataColumns.join(", ")}</strong>. The tracker
                  stores counts, not people.
                </span>
              </p>
            )}
            {mapped.ignoredColumns.length > 0 && (
              <p className="text-xs text-muted-foreground">Columns not used: {mapped.ignoredColumns.join(", ")}</p>
            )}

            <div className="max-h-[28rem] overflow-auto rounded-md border">
              <Table>
                <TableHeader className="sticky top-0 bg-background">
                  <TableRow>
                    <TableHead className="w-12">Row</TableHead>
                    <TableHead>Project / donor</TableHead>
                    <TableHead>Milestone</TableHead>
                    <TableHead>Target</TableHead>
                    <TableHead>Actual</TableHead>
                    <TableHead>Due / period</TableHead>
                    <TableHead>Check</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parsed!.records.map((rec, i) => {
                    const line = i + 2;
                    const row = mapped.rows.find((r) => r.line === line);
                    const rowIssues = issuesByLine.get(line) ?? [];
                    const bad = rowIssues.some((x) => x.level === "error");
                    return (
                      <TableRow key={line} className={cn(bad && "bg-status-delayed/5")}>
                        <TableCell className="align-top text-xs text-muted-foreground">{line}</TableCell>
                        <TableCell className="align-top whitespace-normal">
                          <span className="font-medium">{row?.project ?? rec.project ?? rec.project_name ?? "-"}</span>
                          <span className="block text-xs text-muted-foreground">{row?.donor ?? rec.donor ?? rec.partners ?? ""}</span>
                        </TableCell>
                        <TableCell className="align-top whitespace-normal">{row?.milestone ?? rec.milestone ?? rec.metric ?? rec.indicator ?? "-"}</TableCell>
                        <TableCell className="align-top tabular-nums">
                          {row ? (row.target_value !== null ? formatNumber(row.target_value) : row.target_text ?? "-") : rec.target || "-"}
                        </TableCell>
                        <TableCell className="align-top tabular-nums">
                          {row ? (row.actual_value !== null ? formatNumber(row.actual_value) : row.actual_text ?? "-") : rec.actual || "-"}
                        </TableCell>
                        <TableCell className="align-top text-xs">{row?.due_date ?? row?.period ?? "-"}</TableCell>
                        <TableCell className="align-top text-xs whitespace-normal">
                          {rowIssues.length === 0 ? (
                            <span className="text-status-on-track">OK{row?.source ? " · has source" : ""}</span>
                          ) : (
                            <ul className="space-y-0.5">
                              {rowIssues.map((x, k) => (
                                <li key={k} className={x.level === "error" ? "text-status-delayed" : "text-status-at-risk"}>
                                  {x.message}
                                </li>
                              ))}
                            </ul>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {mapped && (
        <Card>
          <CardHeader>
            <CardTitle>3. Import</CardTitle>
            <CardDescription>
              Rows that need fixing are left out; fix them in the sheet and import again. Re-importing never duplicates a
              milestone that already exists.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button onClick={runImport} disabled={isPending || mapped.rows.length === 0}>
              <Upload aria-hidden />
              {isPending ? "Importing…" : `Import ${mapped.rows.length} row${mapped.rows.length === 1 ? "" : "s"}`}
            </Button>
            {result && (
              <div
                className={cn(
                  "space-y-1 rounded-md border p-3 text-sm",
                  result.ok ? "border-status-on-track/40 bg-status-on-track/5" : "border-status-delayed/40 bg-status-delayed/5",
                )}
              >
                <p className="font-medium">{result.message}</p>
                {result.created && (
                  <p className="text-muted-foreground">
                    New: {result.created.donors} donors · {result.created.projects} projects · {result.created.milestones} milestones ·{" "}
                    {result.created.figures} figures
                    {result.skippedExisting ? ` · ${result.skippedExisting} already existed (skipped)` : ""}
                  </p>
                )}
                {result.failed?.map((f) => (
                  <p key={f.line} className="text-status-delayed">
                    Row {f.line}: {f.message}
                  </p>
                ))}
                <Link href="/dashboard" className="inline-block font-medium text-primary hover:underline">
                  Open the dashboard
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

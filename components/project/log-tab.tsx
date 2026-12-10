import Link from "next/link";
import {
  Activity,
  CalendarCheck,
  CheckCheck,
  ClipboardCheck,
  FilePen,
  FileText,
  Flag,
  IndianRupee,
  ListChecks,
  Mail,
  MailCheck,
  MailOpen,
  Paperclip,
  Phone,
  Scale,
  Send,
  StickyNote,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import type { Supabase } from "@/components/project/types";
import { namesFor } from "@/lib/queries";
import { formatDate, plainText } from "@/lib/format";
import { cn } from "@/lib/utils";

export const LOG_KINDS: Record<string, { label: string; icon: LucideIcon; manual?: boolean }> = {
  email_out: { label: "Email sent", icon: Send, manual: true },
  email_in: { label: "Email received", icon: MailOpen, manual: true },
  donor_ack: { label: "Donor acknowledged", icon: MailCheck, manual: true },
  call: { label: "Call", icon: Phone, manual: true },
  meeting: { label: "Meeting", icon: Users, manual: true },
  note: { label: "Note", icon: StickyNote, manual: true },
  update_reviewed: { label: "Update reviewed", icon: ClipboardCheck },
  edition_issued: { label: "Report issued", icon: FileText },
  edition_sent: { label: "Report sent", icon: Mail },
  change_requested: { label: "Change asked", icon: FilePen },
  change_decided: { label: "Change decided", icon: Scale },
  rag_changed: { label: "Status changed", icon: Activity },
  status_changed: { label: "Project stage changed", icon: Flag },
  budget_changed: { label: "Budget changed", icon: IndianRupee },
  review_requested: { label: "Sent to Ops", icon: ListChecks },
  line_items_agreed: { label: "Line items agreed", icon: CheckCheck },
};

interface LogRow {
  id: string;
  source: "manual" | "system";
  kind: string;
  summary: string;
  body: string | null;
  occurred_on: string;
  report_id: string | null;
  attachment_path: string | null;
  attachment_mime: string | null;
  created_by: string | null;
  created_at: string;
}

const monthHeading = (d: string) =>
  new Date(`${d}T00:00:00+05:30`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/** One timeline of everything said and done on the project: emails, calls, approvals, reports. */
export async function LogTab({
  supabase,
  projectId,
  show,
  actions,
}: {
  supabase: Supabase;
  projectId: string;
  show: "all" | "messages";
  actions?: React.ReactNode;
}) {
  let query = supabase
    .from("project_log")
    .select("id, source, kind, summary, body, occurred_on, report_id, attachment_path, attachment_mime, created_by, created_at")
    .eq("project_id", projectId)
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(300);
  if (show === "messages") query = query.eq("source", "manual");
  const { data } = await query;
  const rows = (data ?? []) as LogRow[];

  const names = await namesFor(supabase, rows.map((r) => r.created_by));
  const paths = rows.map((r) => r.attachment_path).filter(Boolean) as string[];
  const signed = new Map<string, string>();
  if (paths.length) {
    const { data: urls } = await supabase.storage.from("evidence").createSignedUrls(paths, 600);
    for (const u of urls ?? []) if (u.path && u.signedUrl) signed.set(u.path, u.signedUrl);
  }

  const groups: { month: string; rows: LogRow[] }[] = [];
  for (const r of rows) {
    const m = r.occurred_on.slice(0, 7);
    if (groups.at(-1)?.month !== m) groups.push({ month: m, rows: [] });
    groups.at(-1)!.rows.push(r);
  }

  const filter = (key: "all" | "messages", label: string) => (
    <Link
      href={`/projects/${projectId}?tab=log${key === "messages" ? "&show=messages" : ""}`}
      scroll={false}
      aria-current={show === key ? "page" : undefined}
      className={cn(
        "rounded-md px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground",
        show === key && "bg-card text-foreground shadow-xs",
      )}
    >
      {label}
    </Link>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm" role="group" aria-label="Show">
          {filter("all", "Everything")}
          {filter("messages", "Emails & calls")}
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>

      {rows.length === 0 ? (
        <Card className="items-center px-6 py-10 text-center text-sm text-muted-foreground">Nothing logged yet.</Card>
      ) : (
        groups.map((g) => (
          <section key={g.month} className="space-y-2">
            <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{monthHeading(`${g.month}-01`)}</h2>
            <Card className="gap-0 py-0">
              <ol className="divide-y">
                {g.rows.map((r) => {
                  const k = LOG_KINDS[r.kind] ?? { label: r.kind, icon: CalendarCheck };
                  return (
                    <li key={r.id} className="flex gap-3 px-4 py-3 sm:px-5">
                      <span
                        className={cn(
                          "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full",
                          r.source === "manual" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground",
                        )}
                      >
                        <k.icon className="size-4" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                          <span className="font-medium">{plainText(r.summary)}</span>
                          <span className="text-xs whitespace-nowrap text-muted-foreground">{formatDate(r.occurred_on)}</span>
                        </p>
                        {r.body && <p className="text-sm whitespace-pre-line text-muted-foreground">{plainText(r.body)}</p>}
                        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <span>
                            {k.label}
                            {r.source === "manual" ? ` · logged by ${names.get(r.created_by ?? "") ?? "team"}` : names.get(r.created_by ?? "") ? ` · ${names.get(r.created_by ?? "")}` : ""}
                          </span>
                          {r.report_id && (
                            <Link href={`/reports/${r.report_id}`} className="font-medium text-primary hover:underline">
                              Open report
                            </Link>
                          )}
                          {r.attachment_path && signed.get(r.attachment_path) && (
                            <a
                              href={signed.get(r.attachment_path)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 hover:bg-accent"
                            >
                              <Paperclip className="size-3" aria-hidden />
                              {r.attachment_mime === "application/pdf" ? "PDF" : "Image"}
                            </a>
                          )}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Card>
          </section>
        ))
      )}
    </div>
  );
}

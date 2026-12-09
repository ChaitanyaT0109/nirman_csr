"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  BellRing,
  CheckCheck,
  CircleCheck,
  CircleX,
  ClipboardCheck,
  FileCheck2,
  HandCoins,
  Heart,
  Loader2,
  Megaphone,
  RefreshCw,
  UserPlus,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { markNotificationsRead } from "@/app/(app)/notifications/actions";
import { cn } from "@/lib/utils";

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
  project_title: string | null;
}

const KIND: Record<string, { label: string; Icon: typeof BellRing; cls: string }> = {
  thank_you: { label: "Thank you", Icon: Heart, cls: "bg-pink-500/10 text-pink-600" },
  donation_received: { label: "Collection", Icon: HandCoins, cls: "bg-status-on-track/10 text-status-on-track" },
  collection_alert: { label: "Collection due", Icon: Wallet, cls: "bg-status-at-risk/10 text-status-at-risk" },
  commitment_reminder: { label: "Reminder", Icon: BellRing, cls: "bg-status-at-risk/10 text-status-at-risk" },
  donation_request: { label: "Request", Icon: HandCoins, cls: "bg-primary/10 text-primary" },
  stakeholder_alert: { label: "Alert", Icon: Megaphone, cls: "bg-primary/10 text-primary" },
  update_submitted: { label: "To review", Icon: ClipboardCheck, cls: "bg-status-complete/10 text-status-complete" },
  update_reviewed: { label: "Reviewed", Icon: CircleCheck, cls: "bg-status-on-track/10 text-status-on-track" },
  access_granted: { label: "Access", Icon: UserPlus, cls: "bg-muted text-muted-foreground" },
  project_status: { label: "Status", Icon: RefreshCw, cls: "bg-muted text-muted-foreground" },
  donor_signup: { label: "Sign-up", Icon: UserPlus, cls: "bg-primary/10 text-primary" },
  account_update: { label: "Account", Icon: UserPlus, cls: "bg-status-on-track/10 text-status-on-track" },
  edition_sent: { label: "Edition", Icon: FileCheck2, cls: "bg-primary/10 text-primary" },
};

function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

export function NotificationList({ items }: { items: NotificationItem[] }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const unread = items.filter((n) => !n.read_at);

  const mark = (ids: string[] | null, then?: () => void) =>
    start(async () => {
      const r = await markNotificationsRead(ids);
      if (!r.ok) toast.error(r.message);
      else if (!ids) toast.success(r.message);
      if (then) then();
      else router.refresh();
    });

  if (!items.length) {
    return (
      <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        <BellRing className="mx-auto mb-2 size-6" aria-hidden />
        Nothing yet. Donations, reminders, reviews and alerts for your projects will appear here.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{unread.length ? `${unread.length} unread` : "All caught up"}</p>
        <Button variant="outline" size="sm" disabled={pending || !unread.length} onClick={() => mark(null)}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCheck aria-hidden />}
          Mark all as read
        </Button>
      </div>
      <ul className="divide-y rounded-xl border bg-card">
        {items.map((n) => {
          const k = KIND[n.kind] ?? { label: "Update", Icon: BellRing, cls: "bg-muted text-muted-foreground" };
          const Icon = n.kind === "update_reviewed" && n.title.startsWith("Returned") ? CircleX : k.Icon;
          return (
            <li key={n.id} className={cn("flex gap-3 p-4", !n.read_at && "bg-primary/[0.03]")}>
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", k.cls)}>
                <Icon className="size-4" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className={cn("text-sm", !n.read_at && "font-semibold")}>
                    {!n.read_at && <span className="sr-only">Unread: </span>}
                    {n.title}
                  </p>
                  <span className="text-xs whitespace-nowrap text-muted-foreground">{timeAgo(n.created_at)}</span>
                </div>
                {n.body && <p className="text-sm whitespace-pre-line text-muted-foreground">{n.body}</p>}
                <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs">
                  <span className="text-muted-foreground">
                    {k.label}
                    {n.project_title ? ` · ${n.project_title}` : ""}
                  </span>
                  {n.link && (
                    <Link
                      href={n.link}
                      className="font-medium text-primary hover:underline"
                      onClick={() => {
                        if (!n.read_at) void markNotificationsRead([n.id]);
                      }}
                    >
                      Open
                    </Link>
                  )}
                  {!n.read_at && (
                    <button type="button" className="text-muted-foreground hover:text-foreground hover:underline" disabled={pending} onClick={() => mark([n.id])}>
                      Mark as read
                    </button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

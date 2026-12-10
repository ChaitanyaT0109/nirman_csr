import { BadgeCheck, CircleAlert, CircleCheck, CircleDashed, CircleMinus, CircleX, FileText, Hourglass, OctagonAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { statusMeta, type MilestoneStatus } from "@/lib/status";
import { PROJECT_STATUS, type ProjectStatus } from "@/lib/validation";

/** One icon per meaning, used everywhere (with colour and a word — never colour alone). */
export const STATUS_ICONS: Record<MilestoneStatus, typeof CircleCheck> = {
  delayed: OctagonAlert,
  at_risk: CircleAlert,
  no_data: CircleMinus,
  draft: CircleDashed,
  on_track: CircleCheck,
  complete: BadgeCheck,
  reference: FileText,
};

/** Status is always shown as icon + text, never colour alone. */
export function StatusBadge({ status, className }: { status: MilestoneStatus; className?: string }) {
  const meta = statusMeta(status);
  const Icon = STATUS_ICONS[status] ?? CircleMinus;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        meta.className,
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {meta.label}
    </span>
  );
}

export function UpdateStateBadge({ status }: { status: "pending" | "approved" | "rejected" }) {
  const map = {
    pending: { label: "Awaiting approval", Icon: CircleAlert, cls: "text-status-at-risk border-status-at-risk/40 bg-status-at-risk/10" },
    approved: { label: "Approved", Icon: CircleCheck, cls: "text-status-on-track border-status-on-track/40 bg-status-on-track/10" },
    rejected: { label: "Returned", Icon: CircleX, cls: "text-status-delayed border-status-delayed/40 bg-status-delayed/10" },
  }[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", map.cls)}>
      <map.Icon className="size-3.5" aria-hidden />
      {map.label}
    </span>
  );
}

export type ChangeState = "pending" | "approved" | "declined" | "withdrawn";

/** A change request's state. `waiting` says who it waits for (e.g. "Waiting for donor"). */
export function ChangeStateBadge({ status, waiting = "Waiting" }: { status: ChangeState; waiting?: string }) {
  const map = {
    pending: { label: waiting, Icon: Hourglass, cls: "text-status-at-risk border-status-at-risk/40 bg-status-at-risk/10" },
    approved: { label: "Approved", Icon: CircleCheck, cls: "text-status-on-track border-status-on-track/40 bg-status-on-track/10" },
    declined: { label: "Declined", Icon: CircleX, cls: "text-status-delayed border-status-delayed/40 bg-status-delayed/10" },
    withdrawn: { label: "Withdrawn", Icon: CircleMinus, cls: "text-status-draft border-border bg-muted" },
  }[status] ?? { label: status, Icon: CircleMinus, cls: "text-status-draft border-border bg-muted" };
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", map.cls)}>
      <map.Icon className="size-3.5" aria-hidden />
      {map.label}
    </span>
  );
}

export function ReferenceBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-reference/40 bg-reference/10 px-2 py-0.5 text-xs font-medium text-reference">
      <FileText className="size-3.5" aria-hidden />
      Published reference
    </span>
  );
}

const PROJECT_STATUS_STYLE: Record<ProjectStatus, { cls: string; Icon: typeof CircleCheck }> = {
  planning: { cls: "text-muted-foreground border-border bg-muted", Icon: CircleDashed },
  active: { cls: "text-status-on-track border-status-on-track/40 bg-status-on-track/10", Icon: CircleCheck },
  on_hold: { cls: "text-status-at-risk border-status-at-risk/40 bg-status-at-risk/10", Icon: CircleAlert },
  completed: { cls: "text-status-complete border-status-complete/40 bg-status-complete/10", Icon: BadgeCheck },
  cancelled: { cls: "text-status-delayed border-status-delayed/40 bg-status-delayed/10", Icon: CircleX },
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const s = PROJECT_STATUS_STYLE[status] ?? PROJECT_STATUS_STYLE.active;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", s.cls)}>
      <s.Icon className="size-3.5" aria-hidden />
      {PROJECT_STATUS[status] ?? status}
    </span>
  );
}

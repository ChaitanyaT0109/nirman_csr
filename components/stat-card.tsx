import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type StatTone = "warn" | "bad";

const TILE: Record<"base" | StatTone, string> = {
  base: "bg-primary/10 text-primary",
  warn: "bg-status-at-risk/10 text-status-at-risk",
  bad: "bg-status-delayed/10 text-status-delayed",
};

/** Inside of a summary card: icon tile and label, one big figure, one short hint. The tile and hint
 *  turn amber or red with the tone, alongside the words, so colour is never the only signal. */
export function StatCardBody({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  clickable = false,
  truncate = false,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  tone?: StatTone;
  clickable?: boolean;
  truncate?: boolean;
}) {
  return (
    <>
      <span className="flex items-center justify-between gap-2 text-sm font-medium text-muted-foreground">
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", TILE[tone ?? "base"])}>
            <Icon className="size-4" aria-hidden />
          </span>
          <span className="truncate">{label}</span>
        </span>
        {clickable && (
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-primary"
            aria-hidden
          />
        )}
      </span>
      <span
        className={cn(
          "mt-3 block text-xl font-semibold tracking-tight tabular-nums sm:text-2xl",
          truncate ? "truncate" : "[overflow-wrap:anywhere]",
        )}
      >
        {value}
      </span>
      {hint && (
        <span
          className={cn(
            "mt-0.5 block text-xs text-muted-foreground",
            truncate && "truncate",
            tone === "bad" && "text-status-delayed",
            tone === "warn" && "text-status-at-risk",
          )}
        >
          {hint}
        </span>
      )}
    </>
  );
}

/** Card frame; clickable cards lift slightly on hover. */
export const statCardClass = (clickable: boolean) =>
  cn(
    "group block min-w-0 rounded-xl border bg-card p-4 text-left shadow-xs",
    clickable &&
      "cursor-pointer transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:border-ring focus-visible:outline-none",
  );

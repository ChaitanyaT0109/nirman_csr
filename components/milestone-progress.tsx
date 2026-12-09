import { cn } from "@/lib/utils";
import { formatNumber, formatPct } from "@/lib/format";
import { achievement, unavailableReason, type MilestoneRow } from "@/lib/status";

/**
 * Target vs actual. The bar ends at whichever is larger, target or actual: a marker shows the
 * target, anything past it is hatched (overshoot is shown, never clipped), and a tick shows
 * where progress should be by today. When the figures aren't comparable, it says why.
 */
export function MilestoneProgress({ row, className }: { row: MilestoneRow; className?: string }) {
  const pct = achievement(row);
  const unit = row.metric_unit;

  if (pct === null) {
    return (
      <div className={cn("text-sm", className)}>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span>
            <span className="text-muted-foreground">Target </span>
            {row.target_value != null ? `${formatNumber(row.target_value)} ${unit}` : row.target_text ?? "not published"}
          </span>
          <span>
            <span className="text-muted-foreground">Actual </span>
            {row.approved_actual != null ? `${formatNumber(row.approved_actual)} ${unit}` : row.approved_text ?? "not yet reported"}
          </span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">No percentage: {unavailableReason(row)}</p>
      </div>
    );
  }

  const scale = Math.max(pct, 1);
  const fill = (pct / scale) * 100;
  const targetAt = (1 / scale) * 100;
  const expectedAt = !row.is_reference && row.expected != null && pct < 1 ? Math.min(row.expected, 1) * 100 : null;
  const behind = expectedAt !== null && pct < (row.expected ?? 0);

  return (
    <div className={cn("space-y-1", className)}>
      <div className="flex items-baseline justify-between text-sm">
        <span>
          <span className="font-semibold tabular-nums">{formatNumber(row.approved_actual)}</span>
          <span className="text-muted-foreground"> / {formatNumber(row.target_value)} {unit}</span>
        </span>
        <span className="font-medium tabular-nums">{formatPct(pct)}</span>
      </div>
      <div
        className="relative h-2.5 w-full rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={Math.round(scale * 100)}
        aria-valuenow={Math.round(pct * 100)}
        aria-label={`${row.title}: ${formatPct(pct)} of target${expectedAt !== null ? `, ${formatPct(row.expected)} expected by today` : ""}`}
      >
        <div className={cn("absolute inset-y-0 left-0 rounded-full", pct >= 1 ? "bg-status-complete" : "bg-primary")} style={{ width: `${fill}%` }} />
        {pct > 1 && (
          <div
            className="absolute inset-y-0 rounded-r-full"
            style={{
              left: `${targetAt}%`,
              width: `${fill - targetAt}%`,
              backgroundImage: "repeating-linear-gradient(135deg, transparent 0 3px, rgb(255 255 255 / 0.6) 3px 6px)",
            }}
            aria-hidden
          />
        )}
        {pct > 1 && <div className="absolute -inset-y-1 w-0.5 rounded bg-foreground/70" style={{ left: `calc(${targetAt}% - 1px)` }} title="Target" aria-hidden />}
        {expectedAt !== null && (
          <div className="absolute -inset-y-1 w-0.5 rounded bg-foreground/50" style={{ left: `calc(${expectedAt}% - 1px)` }} title="Expected by today" aria-hidden />
        )}
      </div>
      {pct > 1 ? (
        <p className="text-xs text-muted-foreground">
          {formatNumber((row.approved_actual ?? 0) - (row.target_value ?? 0))} {unit} above target (hatched part)
        </p>
      ) : expectedAt !== null ? (
        <p className={cn("text-xs", behind ? "text-status-at-risk" : "text-muted-foreground")}>
          Tick = {formatPct(row.expected)} expected by today{behind ? `; ${formatPct((row.expected ?? 0) - pct)} behind` : ""}
        </p>
      ) : null}
    </div>
  );
}

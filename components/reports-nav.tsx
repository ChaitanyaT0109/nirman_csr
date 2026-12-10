import Link from "next/link";
import { cn } from "@/lib/utils";

/** Reports header: editions issued from the app, and the month-by-month status grid. */
export function ReportsNav({ active, showStatus }: { active: "editions" | "status"; showStatus: boolean }) {
  const tabs = [
    { key: "editions", href: "/reports", label: "Editions" },
    ...(showStatus ? [{ key: "status", href: "/reports/status", label: "Status" }] : []),
  ] as const;
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Reports</h1>
      {tabs.length > 1 && (
        <nav aria-label="Reports" className="inline-flex rounded-lg border bg-muted/40 p-0.5 text-sm">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={t.href}
              aria-current={active === t.key ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground",
                active === t.key && "bg-card text-foreground shadow-xs",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

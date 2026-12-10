import Link from "next/link";
import { cn } from "@/lib/utils";

export type ProjectTab = "overview" | "items" | "money" | "log" | "history";

export const TAB_LABEL: Record<ProjectTab, string> = {
  overview: "Overview",
  items: "Line items",
  money: "Money",
  log: "Log",
  history: "History",
};

export function tabHref(projectId: string, tab: ProjectTab, extra?: Record<string, string>) {
  const qs = new URLSearchParams(tab === "overview" ? extra : { tab, ...extra }).toString();
  return `/projects/${projectId}${qs ? `?${qs}` : ""}`;
}

/** Section tabs as links, so every tab has its own URL (shareable, back button works). */
export function ProjectTabNav({
  projectId,
  tabs,
  active,
  counts = {},
}: {
  projectId: string;
  tabs: ProjectTab[];
  active: ProjectTab;
  counts?: Partial<Record<ProjectTab, number>>;
}) {
  return (
    <nav aria-label="Project sections" className="-mx-1 flex gap-1 overflow-x-auto border-b px-1 [scrollbar-width:none]">
      {tabs.map((t) => {
        const on = t === active;
        return (
          <Link
            key={t}
            href={tabHref(projectId, t)}
            aria-current={on ? "page" : undefined}
            scroll={false}
            className={cn(
              "relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-t-md px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:bg-accent focus-visible:outline-none",
              on && "text-foreground after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary dark:after:bg-brand-yellow",
            )}
          >
            {TAB_LABEL[t]}
            {counts[t] ? (
              <span className="rounded-full bg-muted px-1.5 text-[11px] font-semibold tabular-nums text-muted-foreground">{counts[t]}</span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

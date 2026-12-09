"use client";

import { Label, Pie, PieChart } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";

const config = {
  count: { label: "Milestones" },
  delayed: { label: "Delayed", color: "var(--status-delayed)" },
  at_risk: { label: "At risk", color: "var(--status-at-risk)" },
  on_track: { label: "On track", color: "var(--status-on-track)" },
  complete: { label: "Complete", color: "var(--status-complete)" },
  no_data: { label: "No data yet", color: "var(--chart-5)" },
} satisfies ChartConfig;

type Key = Exclude<keyof typeof config, "count">;

/** Portfolio health donut. The legend repeats every number as text (never colour alone). */
export function StatusDonut({ counts }: { counts: Record<Key, number> }) {
  const keys = Object.keys(counts) as Key[];
  const data = keys.filter((k) => counts[k] > 0).map((k) => ({ status: k, count: counts[k], fill: `var(--color-${k})` }));
  const total = keys.reduce((n, k) => n + counts[k], 0);
  const healthy = counts.on_track + counts.complete;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row lg:flex-col xl:flex-row">
      <ChartContainer config={config} className="aspect-square h-44 shrink-0">
        <PieChart>
          <ChartTooltip cursor={false} content={<ChartTooltipContent nameKey="status" hideLabel />} />
          <Pie data={data} dataKey="count" nameKey="status" innerRadius={52} outerRadius={78} strokeWidth={3} paddingAngle={2}>
            <Label
              content={({ viewBox }) =>
                viewBox && "cx" in viewBox && "cy" in viewBox ? (
                  <text x={viewBox.cx} y={viewBox.cy} textAnchor="middle" dominantBaseline="middle">
                    <tspan x={viewBox.cx} y={viewBox.cy} className="fill-foreground text-3xl font-semibold">
                      {total ? Math.round((healthy / total) * 100) : 0}%
                    </tspan>
                    <tspan x={viewBox.cx} y={(viewBox.cy ?? 0) + 22} className="fill-muted-foreground text-xs">
                      healthy
                    </tspan>
                  </text>
                ) : null
              }
            />
          </Pie>
        </PieChart>
      </ChartContainer>
      <ul className="w-full space-y-2 text-sm">
        {keys.map((k) => (
          <li key={k} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ background: config[k].color }} aria-hidden />
              {config[k].label}
            </span>
            <span className="font-medium tabular-nums">{counts[k]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

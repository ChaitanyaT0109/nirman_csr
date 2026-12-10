import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarRange, MapPin, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getSession } from "@/lib/session";
import { formatDate, formatINR, formatNumber } from "@/lib/format";
import { VERTICALS, isVertical } from "@/lib/verticals";

interface Opportunity {
  project_id: string;
  title: string;
  vertical: string | null;
  program: string;
  location: string | null;
  district: string | null;
  state: string | null;
  beneficiaries: number | null;
  start_date: string | null;
  end_date: string | null;
  budget_inr: string;
  gap_inr: string;
  funded_pct: string;
  you_fund: boolean;
}

/** Live projects open to co-funding. Shows the project and the gap only — never who funds it or how much. */
export default async function FundingPage() {
  const { supabase, ctx } = await getSession();
  if (ctx.signupStatus) redirect("/welcome");
  const { data, error } = await supabase.rpc("projects_seeking_funding");
  const rows = (data ?? []) as Opportunity[];

  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Funding opportunities</h1>
      </header>

      {error && <p className="text-sm text-destructive">Could not load opportunities: {error.message}</p>}
      {!error && rows.length === 0 && (
        <Card className="py-10">
          <CardContent className="text-center text-sm text-muted-foreground">No projects are looking for funding right now.</CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((r) => {
          const V = isVertical(r.vertical) ? VERTICALS[r.vertical] : null;
          const pct = Math.max(0, Math.min(100, Number(r.funded_pct)));
          const place = [r.district ?? r.location, r.state].filter(Boolean).join(", ");
          return (
            <Card key={r.project_id} className="gap-4">
              <CardHeader className="space-y-1.5">
                {V && (
                  <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground">
                    <V.icon className="size-3.5" aria-hidden />
                    {V.short}
                  </span>
                )}
                <CardTitle className="text-base leading-snug">
                  {ctx.isDonorOnly && !r.you_fund ? r.title : <Link href={`/projects/${r.project_id}`} className="hover:underline">{r.title}</Link>}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {place && (
                    <li className="flex items-center gap-2">
                      <MapPin className="size-4" aria-hidden /> {place}
                    </li>
                  )}
                  {r.beneficiaries != null && (
                    <li className="flex items-center gap-2">
                      <Users className="size-4" aria-hidden /> {formatNumber(r.beneficiaries)} people
                    </li>
                  )}
                  {(r.start_date || r.end_date) && (
                    <li className="flex items-center gap-2">
                      <CalendarRange className="size-4" aria-hidden /> {formatDate(r.start_date)} – {formatDate(r.end_date)}
                    </li>
                  )}
                </ul>
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between text-sm">
                    <span>
                      <span className="text-lg font-semibold tabular-nums">{formatINR(r.gap_inr)}</span>{" "}
                      <span className="text-muted-foreground">still needed</span>
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">{pct}% funded</span>
                  </div>
                  <div
                    className="h-2 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label={`${pct}% funded`}
                  >
                    <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                  </div>
                  <p className="text-xs text-muted-foreground">Budget {formatINR(r.budget_inr)}</p>
                </div>
                {r.you_fund ? (
                  <p className="text-xs font-medium text-status-on-track">You already fund this project.</p>
                ) : (
                  ctx.isDonorOnly && (
                    <Button asChild variant="outline" size="sm" className="w-full">
                      <Link href="/contact">Talk to Nirmaan</Link>
                    </Button>
                  )
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, FileText, HandHeart } from "lucide-react";
import { DownloadButton } from "@/components/download-button";
import { PortfolioView } from "@/components/portfolio-view";
import { aiEnabled } from "@/lib/ai";
import { FundCard, WaitingPanel } from "@/components/dashboard-side";
import { Card, CardContent } from "@/components/ui/card";
import { getSession } from "@/lib/session";
import { loadPortfolio, parsePortfolioParams } from "@/lib/portfolio";

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ctx } = await getSession();
  if (ctx.signupStatus) redirect("/welcome");
  if (ctx.isDonorOnly && Object.keys(ctx.roles).length === 0) redirect("/contributions");

  let data;
  try {
    data = await loadPortfolio(supabase, parsePortfolioParams(sp));
  } catch (e) {
    return <p className="text-sm text-destructive">Could not load projects: {e instanceof Error ? e.message : "unknown error"}</p>;
  }

  const hour = Number(new Date().toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = ctx.fullName.split(/[\s(]/)[0];

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            {greeting}, {firstName}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">{ctx.isDonorOnly ? "Your projects" : "Dashboard"}</h1>
        </div>
        {!ctx.isDonorOnly && <DownloadButton href="/export?type=portfolio" label="Excel" />}
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <PortfolioView data={data} base="/dashboard" ai={aiEnabled() && !ctx.isDonorOnly} />
        <aside className="flex flex-col gap-4">
          {ctx.isDonorOnly ? (
            <DonorAside />
          ) : (
            <>
              <WaitingPanel supabase={supabase} ctx={ctx} projects={data.all} />
              <FundCard supabase={supabase} projects={data.all} />
              <p className="px-1 text-xs text-muted-foreground">
                Nirmaan Ops tracker data (FY 2025-26) is shown one year later, as FY 2026-27.
              </p>
            </>
          )}
        </aside>
      </div>
    </>
  );
}

function DonorAside() {
  const links = [
    { href: "/funding", icon: HandHeart, title: "Funding opportunities", text: "Live projects looking for co-funders" },
    { href: "/reports", icon: FileText, title: "Reports", text: "Monthly and quarterly reports" },
  ];
  return (
    <>
      {links.map((l) => (
        <Link key={l.href} href={l.href} className="group block">
          <Card className="py-4 transition-shadow group-hover:shadow-md">
            <CardContent className="flex items-center gap-3 px-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-secondary text-secondary-foreground">
                <l.icon className="size-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{l.title}</span>
                <span className="block text-xs text-muted-foreground">{l.text}</span>
              </span>
              <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
            </CardContent>
          </Card>
        </Link>
      ))}
    </>
  );
}

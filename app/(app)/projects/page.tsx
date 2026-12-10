import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DownloadButton } from "@/components/download-button";
import { PortfolioView } from "@/components/portfolio-view";
import { aiEnabled } from "@/lib/ai";
import { getSession } from "@/lib/session";
import { loadPortfolio, parsePortfolioParams } from "@/lib/portfolio";

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ctx } = await getSession();
  if (ctx.isDonorOnly) redirect("/dashboard");

  let data;
  try {
    data = await loadPortfolio(supabase, parsePortfolioParams(sp));
  } catch (e) {
    return <p className="text-sm text-destructive">Could not load projects: {e instanceof Error ? e.message : "unknown error"}</p>;
  }

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
        <div className="flex flex-wrap items-center gap-2">
          <DownloadButton href="/export?type=portfolio" label="Excel" />
          {ctx.isAdmin && (
            <Button asChild>
              <Link href="/projects/new">
                <Plus aria-hidden /> New project
              </Link>
            </Button>
          )}
        </div>
      </header>
      <PortfolioView data={data} base="/projects" ai={aiEnabled() && !ctx.isDonorOnly} />
    </>
  );
}

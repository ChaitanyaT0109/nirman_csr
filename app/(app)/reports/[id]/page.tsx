import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EditionView } from "@/components/edition-view";
import { PrintButton } from "@/components/print-button";
import { getSession } from "@/lib/session";
import type { EditionPayload } from "@/lib/edition";

export default async function EditionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await getSession();

  const { data } = await supabase
    .from("donor_reports")
    .select("id, project_id, revision, issued_at, frozen_payload")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link href={`/projects/${data.project_id}`}>
            <ArrowLeft aria-hidden /> Back to project
          </Link>
        </Button>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Frozen edition: read-only</span>
          <PrintButton />
        </div>
      </div>
      <EditionView payload={data.frozen_payload as EditionPayload} revision={data.revision} issuedAt={data.issued_at} />
    </div>
  );
}

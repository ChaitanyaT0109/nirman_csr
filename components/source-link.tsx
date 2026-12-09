import { ExternalLink } from "lucide-react";

export interface SourceInfo {
  publisher: string;
  title: string;
  url: string | null;
}

/** "Follow this figure": every number links to the document and page it came from. */
export function SourceLink({ source, locator }: { source: SourceInfo | null; locator?: string | null }) {
  if (!source) return null;
  const label = `${source.publisher} — ${source.title}${locator ? ` · ${locator}` : ""}`;
  if (!source.url) return <span className="text-xs text-muted-foreground">{label}</span>;
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 rounded-md bg-reference/10 px-2 py-0.5 text-xs text-reference underline-offset-2 hover:underline"
      title="Follow this figure to its source"
    >
      <ExternalLink className="size-3" aria-hidden />
      <span className="max-w-[28rem] truncate">{label}</span>
    </a>
  );
}

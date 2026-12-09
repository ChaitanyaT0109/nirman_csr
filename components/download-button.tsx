import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";

/** A plain link to an .xlsx download; works without JavaScript. */
export function DownloadButton({ href, label = "Download Excel" }: { href: string; label?: string }) {
  return (
    <Button asChild variant="outline" size="sm">
      <a href={href} download>
        <FileSpreadsheet aria-hidden /> {label}
      </a>
    </Button>
  );
}

import { Sprout } from "lucide-react";
import { cn } from "@/lib/utils";

/** "Nirmaan CSR" wordmark with a small yellow mark (not Nirmaan's logo). */
export function BrandMark({ className, tone = "auto" }: { className?: string; tone?: "auto" | "dark" }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <span className="flex size-9 items-center justify-center rounded-xl bg-brand-yellow text-brand-navy shadow-sm">
        <Sprout className="size-5" aria-hidden />
      </span>
      <span className={cn("text-lg font-semibold tracking-tight", tone === "dark" && "text-white")}>Nirmaan CSR</span>
    </span>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { askTracker, draftEditionIntro, suggestQuickUpdate, type QuickUpdate } from "@/app/(app)/ai-actions";

const MAX = 500;

/** Dashboard: ask in plain English; the answer becomes the portfolio's normal filters. */
export function AskTracker({ base }: { base: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const ask = () =>
    start(async () => {
      const r = await askTracker(text, base).catch(() => ({ ok: false as const, message: "Couldn't reach the server." }));
      if (!r.ok) return void toast.error(r.message);
      toast.success(r.data.summary);
      setOpen(false);
      router.push(r.data.href);
    });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className="h-11 shrink-0 rounded-xl" aria-label="Ask the tracker in plain English">
          <Sparkles aria-hidden /> <span className="hidden sm:inline">Ask</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] space-y-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask();
          }}
          className="space-y-2"
        >
          <label htmlFor="ask-tracker" className="text-sm font-medium">
            Ask the tracker
          </label>
          <textarea
            id="ask-tracker"
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, MAX))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask();
              }
            }}
            rows={2}
            placeholder="e.g. delayed education projects in Hyderabad"
            className="w-full resize-none rounded-md border bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Turns your question into filters. AI can be wrong; check the chips.</span>
            <Button type="submit" size="sm" disabled={pending || text.trim().length < 3}>
              {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />} Go
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** New edition: drafts the message to the donor from approved facts; numbers not in those facts are flagged. */
export function DraftIntroButton({
  projectId,
  donorId,
  period,
  onDraft,
}: {
  projectId: string;
  donorId: string;
  period: () => string;
  onDraft: (text: string, unchecked: string[]) => void;
}) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await draftEditionIntro(projectId, donorId, period()).catch(() => ({ ok: false as const, message: "Couldn't reach the server." }));
          if (!r.ok) return void toast.error(r.message);
          onDraft(r.data.text, r.data.unchecked);
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />} Draft with AI
    </Button>
  );
}

export function UncheckedNumbers({ numbers }: { numbers: string[] }) {
  if (!numbers.length) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-xs text-status-at-risk">
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      Check these numbers before issuing; they aren&apos;t in the approved figures: {numbers.join(", ")}
    </p>
  );
}

/** Log update: one line of plain text becomes a suggested line item, status, figure and note. */
export function QuickUpdateAssist({ projectId, onFill }: { projectId: string; onFill: (u: QuickUpdate) => void }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const r = await suggestQuickUpdate(projectId, text).catch(() => ({ ok: false as const, message: "Couldn't reach the server." }));
      if (!r.ok) return void toast.error(r.message);
      onFill(r.data);
      toast.success("Filled in below. Check it, then submit.");
    });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run();
      }}
      className="space-y-2 rounded-xl border border-dashed bg-card p-4"
    >
      <label htmlFor="quick-update" className="flex items-center gap-1.5 text-sm font-medium">
        <Sparkles className="size-4 text-primary dark:text-brand-yellow" aria-hidden /> Quick update
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="quick-update"
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX))}
          placeholder="e.g. UPS installed in 2 of 3 labs, desktops pending"
          className="h-11 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
        />
        <Button type="submit" disabled={pending || text.trim().length < 5} className="h-11">
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />} Fill in
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">AI suggests the line item, status and note. Nothing is submitted until you press Submit.</p>
    </form>
  );
}

"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { Check, CornerDownLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { reviewUpdate, type ReviewState } from "@/app/(app)/approvals/actions";

export function ReviewForm({ updateId }: { updateId: string }) {
  const [state, action, pending] = useActionState<ReviewState | null, FormData>(reviewUpdate, null);
  const [showNote, setShowNote] = useState(false);

  useEffect(() => {
    if (!state) return;
    if (state.ok) toast.success(state.message);
    else toast.error(state.message);
  }, [state]);

  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="updateId" value={updateId} />
      {showNote && (
        <Textarea
          name="note"
          rows={2}
          autoFocus
          placeholder="What should the Ops Manager fix? e.g. Attach the attendance sheet."
          aria-label="Reason for returning"
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="decision" value="approve" size="sm" disabled={pending}>
          <Check aria-hidden /> Approve
        </Button>
        {showNote ? (
          <Button type="submit" name="decision" value="reject" size="sm" variant="destructive" disabled={pending}>
            <CornerDownLeft aria-hidden /> Return with note
          </Button>
        ) : (
          <Button type="button" size="sm" variant="outline" onClick={() => setShowNote(true)}>
            <CornerDownLeft aria-hidden /> Return…
          </Button>
        )}
      </div>
    </form>
  );
}

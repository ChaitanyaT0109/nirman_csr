"use client";

import { useActionState, useRef, useState } from "react";
import { FileCheck2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { issueEdition, type IssueState } from "@/app/(app)/reports/actions";
import { DraftIntroButton, UncheckedNumbers } from "@/components/ai-tools";

export function IssueEditionForm({
  projectId,
  donorId,
  donorName,
  defaultPeriod,
  ai = false,
}: {
  projectId: string;
  donorId: string;
  donorName: string;
  defaultPeriod: string;
  ai?: boolean;
}) {
  const [state, action, pending] = useActionState<IssueState | null, FormData>(issueEdition, null);
  const [intro, setIntro] = useState("");
  const [unchecked, setUnchecked] = useState<string[]>([]);
  const periodRef = useRef<HTMLInputElement>(null);
  return (
    <Card className="no-print">
      <CardHeader>
        <CardTitle>Issue this edition</CardTitle>
        <CardDescription>
          Freezes the approved figures below into a numbered edition for {donorName}. You can issue a new edition later; this one
          never changes.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-4">
          <input type="hidden" name="projectId" value={projectId} />
          <input type="hidden" name="donorId" value={donorId} />
          <div className="space-y-2">
            <Label htmlFor="period">Reporting period</Label>
            <Input ref={periodRef} id="period" name="period" defaultValue={defaultPeriod} required maxLength={60} />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="intro">Message to the donor (optional)</Label>
              {ai && (
                <DraftIntroButton
                  projectId={projectId}
                  donorId={donorId}
                  period={() => periodRef.current?.value ?? defaultPeriod}
                  onDraft={(text, nums) => {
                    setIntro(text);
                    setUnchecked(nums);
                  }}
                />
              )}
            </div>
            <Textarea
              id="intro"
              name="intro"
              rows={ai ? 6 : 3}
              maxLength={1500}
              value={intro}
              onChange={(e) => {
                setIntro(e.target.value);
                setUnchecked([]);
              }}
              placeholder="e.g. Thank you for your continued support. Batch 2 finished ahead of schedule…"
            />
            <UncheckedNumbers numbers={unchecked} />
          </div>
          {state && !state.ok && (
            <p role="alert" className="text-sm text-destructive">
              {state.message}
            </p>
          )}
          <Button type="submit" disabled={pending}>
            <FileCheck2 aria-hidden /> {pending ? "Issuing…" : "Issue edition"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

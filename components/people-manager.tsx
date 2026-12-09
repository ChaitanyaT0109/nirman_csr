"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Copy, KeyRound, Loader2, Power, PowerOff, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SelectField, TextField } from "@/components/form-kit";
import {
  addPerson,
  deactivatePerson,
  newSignInLink,
  reactivatePerson,
  type PeopleResult,
} from "@/app/(app)/admin/people/actions";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface PersonRow {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  donorName: string | null;
  signup: "pending" | "approved" | "rejected" | null;
  partnerships: number;
  operations: number;
  donorProjects: number;
  deactivated: boolean;
  lastSignIn: string | null;
  isMe: boolean;
}

function LinkBox({ link, name }: { link: string; name?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
      <p className="text-sm font-medium">One-time sign-in link{name ? ` for ${name}` : ""}</p>
      <p className="text-xs text-muted-foreground">
        Send it privately (WhatsApp or email). It works once and expires in about an hour; they&apos;ll set their own password. Anyone
        with the link can sign in as them, so don&apos;t post it in a group.
      </p>
      <div className="flex gap-2">
        <input readOnly value={link} className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-label="Sign-in link" />
        <Button
          type="button"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(link);
            setCopied(true);
            toast.success("Link copied");
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

function AddPersonCard({ donors }: { donors: { id: string; name: string }[] }) {
  const [kind, setKind] = useState<"staff" | "donor">("staff");
  const [result, setResult] = useState<PeopleResult | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const errors = result && !result.ok ? (result.fieldErrors ?? {}) : {};

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserPlus className="size-5" aria-hidden /> Add a person
        </CardTitle>
        <CardDescription>Staff get roles per project on Project access. Donor contacts automatically see their organisation&apos;s projects.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          noValidate
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const fd = new FormData(form);
            start(async () => {
              const r = await addPerson(fd);
              setResult(r);
              if (r.ok) {
                toast.success(r.message);
                form.reset();
                setKind("staff");
                router.refresh();
              } else toast.error(r.message);
            });
          }}
        >
          <TextField name="full_name" label="Full name" required error={errors.full_name} autoComplete="off" />
          <TextField name="email" label="Email" type="email" required error={errors.email} autoComplete="off" />
          <SelectField
            name="kind"
            label="Type of account"
            value={kind}
            onChange={(e) => setKind(e.target.value as "staff" | "donor")}
            error={errors.kind}
            options={[
              { value: "staff", label: "Nirmaan staff (Partnerships / Operations)" },
              { value: "donor", label: "Donor contact (read-only)" },
            ]}
          />
          {kind === "donor" ? (
            <SelectField
              name="donorId"
              label="Donor organisation"
              required
              defaultValue=""
              placeholder="Pick the organisation"
              error={errors.donorId}
              options={donors.map((d) => ({ value: d.id, label: d.name }))}
            />
          ) : (
            <div className="flex items-end pb-2">
              <input type="hidden" name="donorId" value="" />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isAdmin" className="size-4 accent-primary" />
                Make this person an admin (sees and manages everything)
              </label>
            </div>
          )}
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} Add person
            </Button>
          </div>
        </form>
        {result?.ok && result.link && <LinkBox link={result.link} />}
      </CardContent>
    </Card>
  );
}

function RowActions({ person }: { person: PersonRow }) {
  const [pending, start] = useTransition();
  const [link, setLink] = useState<string | null>(null);
  const router = useRouter();

  const run = (fn: () => Promise<PeopleResult>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        toast.success(r.message);
        if (r.link) setLink(r.link);
        router.refresh();
      } else toast.error(r.message);
    });

  if (person.isMe) return <span className="text-xs text-muted-foreground">You</span>;

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap justify-end gap-1.5">
        {!person.deactivated && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => newSignInLink(person.id))}>
            <KeyRound aria-hidden /> Sign-in link
          </Button>
        )}
        {person.deactivated ? (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => reactivatePerson(person.id))}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Power aria-hidden />} Reactivate
          </Button>
        ) : (
          <Dialog>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={pending}>
                <PowerOff aria-hidden /> Deactivate
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Deactivate {person.name}?</DialogTitle>
                <DialogDescription>
                  They won&apos;t be able to sign in, and they lose every project role
                  {person.partnerships + person.operations + person.donorProjects > 0
                    ? ` (${person.partnerships + person.operations + person.donorProjects} project${person.partnerships + person.operations + person.donorProjects === 1 ? "" : "s"})`
                    : ""}
                  {person.isAdmin ? " and admin rights" : ""}. Updates, approvals and money they recorded stay in the history. You can
                  reactivate them later.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline">Cancel</Button>
                </DialogClose>
                <DialogClose asChild>
                  <Button variant="destructive" onClick={() => run(() => deactivatePerson(person.id))}>
                    Deactivate
                  </Button>
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        )}
      </div>
      {link && (
        <div className="w-full max-w-md text-left">
          <LinkBox link={link} name={person.name} />
        </div>
      )}
    </div>
  );
}

export function PeopleManager({ people, donors }: { people: PersonRow[]; donors: { id: string; name: string }[] }) {
  return (
    <div className="space-y-6">
      <AddPersonCard donors={donors} />
      <Card>
        <CardHeader>
          <CardTitle>Everyone with an account</CardTitle>
          <CardDescription>{people.filter((p) => !p.deactivated).length} active · {people.filter((p) => p.deactivated).length} deactivated</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="pl-6">Person</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead className="pr-6 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {people.map((p) => (
                <TableRow key={p.id} className={cn(p.deactivated && "opacity-60")}>
                  <TableCell className="pl-6 align-top whitespace-normal">
                    <span className="font-medium">{p.name}</span>
                    <span className="block text-xs text-muted-foreground">{p.email}</span>
                  </TableCell>
                  <TableCell className="align-top text-sm whitespace-normal">
                    {p.deactivated ? (
                      <span className="font-medium text-status-delayed">Deactivated</span>
                    ) : p.isAdmin ? (
                      "Admin"
                    ) : p.donorName ? (
                      <>Donor · {p.donorName}</>
                    ) : p.signup === "pending" ? (
                      <Link href="/donors/signups" className="font-medium text-status-at-risk hover:underline">
                        Donor sign-up · awaiting review
                      </Link>
                    ) : p.signup === "rejected" ? (
                      "Donor sign-up · declined"
                    ) : (
                      "Staff"
                    )}
                  </TableCell>
                  <TableCell className="align-top text-xs whitespace-normal text-muted-foreground">
                    {p.isAdmin && !p.deactivated
                      ? "All projects"
                      : [
                          p.partnerships && `Partnerships on ${p.partnerships}`,
                          p.operations && `Operations on ${p.operations}`,
                          p.donorProjects && `Reads ${p.donorProjects} project${p.donorProjects === 1 ? "" : "s"}`,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "No project access"}
                  </TableCell>
                  <TableCell className="align-top text-xs text-muted-foreground">{p.lastSignIn ? formatDateTime(p.lastSignIn) : "Never"}</TableCell>
                  <TableCell className="pr-6 align-top">
                    <RowActions person={p} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

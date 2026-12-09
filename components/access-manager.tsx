"use client";

import { useActionState, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ShieldCheck, UserMinus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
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
import { grantAccess, revokeAccess, type AccessState } from "@/app/(app)/admin/access/actions";
import type { ProjectRole } from "@/lib/session";

export interface AccessPerson {
  id: string;
  name: string;
  isAdmin: boolean;
  donorId: string | null;
  donorName: string | null;
}
export interface AccessProject {
  id: string;
  title: string;
  donorId: string;
  donorName: string;
  isReference: boolean;
}
export interface AccessGrant {
  userId: string;
  projectId: string;
  role: ProjectRole;
}

const ROLE_NAME: Record<ProjectRole, string> = {
  operations: "Operations",
  partnerships: "Partnerships",
  donor_reader: "Donor (read-only)",
};
const ROLE_CAN: Record<ProjectRole, string> = {
  operations: "see this project and log progress updates for approval",
  partnerships: "see this project, approve or return its updates and issue donor editions",
  donor_reader: "read this project's approved figures and issued editions",
};
const ROLE_LOSES: Record<ProjectRole, string> = {
  operations: "see this project or log updates for it",
  partnerships: "see this project, review its updates or issue editions",
  donor_reader: "see this project or its issued editions",
};

const selectCls = "h-11 w-full rounded-md border bg-background px-3 text-sm disabled:opacity-60";

function useResultToast(state: AccessState | null, onOk?: () => void) {
  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success(state.message);
      onOk?.();
    } else toast.error(state.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
}

export function AccessManager({
  people,
  projects,
  grants,
}: {
  people: AccessPerson[];
  projects: AccessProject[];
  grants: AccessGrant[];
}) {
  return (
    <div className="grid gap-4 xl:grid-cols-[24rem_1fr]">
      <GrantForm people={people} projects={projects} grants={grants} />
      <PeopleList people={people} projects={projects} grants={grants} />
    </div>
  );
}

function GrantForm({ people, projects, grants }: { people: AccessPerson[]; projects: AccessProject[]; grants: AccessGrant[] }) {
  const [state, action, pending] = useActionState<AccessState | null, FormData>(grantAccess, null);
  const [userId, setUserId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [role, setRole] = useState<ProjectRole | "">("");
  const [confirming, setConfirming] = useState(false);

  useResultToast(state, () => {
    setConfirming(false);
    setProjectId("");
    setRole("");
  });

  const person = people.find((p) => p.id === userId);
  const project = projects.find((p) => p.id === projectId);
  const existing = grants.find((g) => g.userId === userId && g.projectId === projectId);

  // Donor accounts: read-only access to their own donor's projects. Staff: Operations or Partnerships.
  const roleOptions: ProjectRole[] = person?.donorId ? ["donor_reader"] : ["operations", "partnerships"];
  const projectOptions = useMemo(
    () => (person?.donorId ? projects.filter((p) => p.donorId === person.donorId) : projects),
    [person, projects],
  );

  const ready = Boolean(person && project && role);
  const blocked =
    ready && role === "operations" && project?.isReference
      ? "Published reference projects are read-only, so nobody logs progress on them."
      : ready && existing?.role === role
        ? `${person?.name} already has this access.`
        : null;

  return (
    <Card className="self-start">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-5 text-primary" aria-hidden /> Grant project access
        </CardTitle>
        <CardDescription>
          Roles are per project: someone can be Operations on one project and Partnerships on another.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={action} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="access-person">Person</Label>
            <select
              id="access-person"
              name="userId"
              className={selectCls}
              value={userId}
              disabled={confirming}
              onChange={(e) => {
                setUserId(e.target.value);
                setProjectId("");
                setRole("");
              }}
            >
              <option value="">Choose a person…</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.donorName ? ` · donor: ${p.donorName}` : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="access-project">Project</Label>
            <select
              id="access-project"
              name="projectId"
              className={selectCls}
              value={projectId}
              disabled={!person || confirming}
              onChange={(e) => setProjectId(e.target.value)}
            >
              <option value="">Choose a project…</option>
              {projectOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} · {p.donorName}
                  {p.isReference ? " (published reference)" : ""}
                </option>
              ))}
            </select>
            {person?.donorId && (
              <p className="text-xs text-muted-foreground">Showing only {person.donorName}&apos;s projects.</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="access-role">Role on this project</Label>
            <select
              id="access-role"
              name="role"
              className={selectCls}
              value={role}
              disabled={!project || confirming}
              onChange={(e) => setRole(e.target.value as ProjectRole)}
            >
              <option value="">Choose a role…</option>
              {roleOptions.map((r) => (
                <option key={r} value={r}>
                  {ROLE_NAME[r]}
                </option>
              ))}
            </select>
            {existing && (
              <p className="text-xs text-muted-foreground">Currently: {ROLE_NAME[existing.role]} on this project.</p>
            )}
          </div>

          {blocked && (
            <p role="alert" className="text-sm text-destructive">
              {blocked}
            </p>
          )}

          {!confirming ? (
            <Button type="button" className="h-11 w-full" disabled={!ready || Boolean(blocked)} onClick={() => setConfirming(true)}>
              Review access change
            </Button>
          ) : (
            <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <p className="text-sm">
                {existing ? (
                  <>
                    Change <strong>{person?.name}</strong> from <strong>{ROLE_NAME[existing.role]}</strong> to{" "}
                    <strong>{ROLE_NAME[role as ProjectRole]}</strong> on <strong>{project?.title}</strong>?
                  </>
                ) : (
                  <>
                    Give <strong>{person?.name}</strong> <strong>{ROLE_NAME[role as ProjectRole]}</strong> access to{" "}
                    <strong>{project?.title}</strong> ({project?.donorName})?
                  </>
                )}{" "}
                They will be able to {ROLE_CAN[role as ProjectRole]}.
              </p>
              <div className="flex gap-2">
                <Button type="submit" disabled={pending}>
                  {pending ? "Saving…" : "Confirm"}
                </Button>
                <Button type="button" variant="outline" disabled={pending} onClick={() => setConfirming(false)}>
                  Back
                </Button>
              </div>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}

function PeopleList({ people, projects, grants }: { people: AccessPerson[]; projects: AccessProject[]; grants: AccessGrant[] }) {
  const projectById = new Map(projects.map((p) => [p.id, p]));
  return (
    <Card>
      <CardHeader>
        <CardTitle>People and their project access</CardTitle>
        <CardDescription>
          Accounts are created by the seed script or an operator (no public sign-up). Admins see every project.
        </CardDescription>
      </CardHeader>
      <CardContent className="divide-y px-0">
        {people.map((person) => {
          const mine = grants
            .filter((g) => g.userId === person.id)
            .map((g) => ({ ...g, project: projectById.get(g.projectId) }))
            .filter((g) => g.project)
            .sort((a, b) => a.project!.title.localeCompare(b.project!.title));
          return (
            <div key={person.id} className="space-y-2 px-6 py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-medium">{person.name}</p>
                <p className="text-xs text-muted-foreground">
                  {person.isAdmin ? "Admin" : person.donorName ? `Donor account · ${person.donorName}` : "Staff"} ·{" "}
                  {mine.length} project{mine.length === 1 ? "" : "s"}
                </p>
              </div>
              {mine.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {person.isAdmin ? "No project roles (admin access covers every project)." : "No project access yet."}
                </p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {mine.map((g) => (
                    <li key={g.projectId} className="inline-flex items-center gap-1 rounded-full border bg-card py-0.5 pr-0.5 pl-3 text-xs">
                      <span className="max-w-[16rem] truncate">{g.project!.title}</span>
                      <span className="text-muted-foreground">· {ROLE_NAME[g.role]}</span>
                      <RevokeButton person={person} project={g.project!} role={g.role} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function RevokeButton({ person, project, role }: { person: AccessPerson; project: AccessProject; role: ProjectRole }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<AccessState | null, FormData>(revokeAccess, null);
  useResultToast(state, () => setOpen(false));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="inline-flex size-6 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          aria-label={`Remove ${person.name}'s ${ROLE_NAME[role]} access to ${project.title}`}
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove access?</DialogTitle>
          <DialogDescription>
            {person.name} will lose <strong>{ROLE_NAME[role]}</strong> access to <strong>{project.title}</strong> and will
            no longer be able to {ROLE_LOSES[role]}. Their past updates and decisions stay in the record.
          </DialogDescription>
        </DialogHeader>
        <form action={action}>
          <input type="hidden" name="userId" value={person.id} />
          <input type="hidden" name="projectId" value={project.id} />
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                Keep access
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              <UserMinus aria-hidden /> {pending ? "Removing…" : "Remove access"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

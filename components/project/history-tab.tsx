import { Card } from "@/components/ui/card";
import type { Supabase } from "@/components/project/types";
import { formatDateTime, plainText } from "@/lib/format";
import { ENTITY, ENTITY_PLURAL, fieldsOf, VERB, type HistoryRow } from "@/lib/history";


/** Who changed what and when, from the audit log. Runs of the same bulk action are folded together. */
export async function HistoryTab({ supabase, projectId }: { supabase: Supabase; projectId: string }) {
  const { data, error } = await supabase.rpc("project_history", { p_project: projectId, p_limit: 400 });
  if (error) return <p className="text-sm text-destructive">Could not load history: {error.message}</p>;
  const rows = (data ?? []) as HistoryRow[];

  // Fold consecutive rows with the same person, action and table within the same minute
  const runs: HistoryRow[][] = [];
  for (const r of rows) {
    const last = runs.at(-1)?.[0];
    if (last && last.actor === r.actor && last.action === r.action && last.entity === r.entity && last.changed_at.slice(0, 16) === r.changed_at.slice(0, 16)) {
      runs.at(-1)!.push(r);
    } else runs.push([r]);
  }

  if (!rows.length) return <Card className="items-center px-6 py-10 text-center text-sm text-muted-foreground">No changes recorded yet.</Card>;

  return (
    <Card className="gap-0 py-0">
      <ol className="divide-y">
        {runs.map((run) => {
          const r = run[0];
          const key = `${r.changed_at}-${r.entity}-${r.entity_label}`;
          if (run.length > 3) {
            return (
              <li key={key} className="px-4 py-3 text-sm sm:px-5">
                <details>
                  <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                    <Line actor={r.actor} at={r.changed_at}>
                      {VERB[r.action]} {run.length} {ENTITY_PLURAL[r.entity] ?? r.entity}{" "}
                      <span className="text-xs font-medium text-primary underline-offset-4 hover:underline">Show</span>
                    </Line>
                  </summary>
                  <ul className="mt-2 space-y-1 border-l pl-4 text-xs text-muted-foreground">
                    {run.map((x, i) => (
                      <li key={i}>{x.entity_label ? plainText(x.entity_label) : "-"}</li>
                    ))}
                  </ul>
                </details>
              </li>
            );
          }
          return run.map((x, i) => {
            const fields = fieldsOf(x);
            return (
              <li key={`${key}-${i}`} className="space-y-1.5 px-4 py-3 text-sm sm:px-5">
                <Line actor={x.actor} at={x.changed_at}>
                  {VERB[x.action]} {ENTITY[x.entity] ?? x.entity}
                  {x.entity_label ? <span className="font-medium"> “{plainText(x.entity_label)}”</span> : null}
                </Line>
                {fields.length > 0 && (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                    {fields.map((f) => (
                      <div key={f.key} className="contents">
                        <dt className="text-muted-foreground">{f.label}</dt>
                        <dd className="min-w-0 break-words">
                          <FieldChange from={f.from} to={f.to} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            );
          });
        })}
      </ol>
    </Card>
  );
}

function Line({ actor, at, children }: { actor: string; at: string; children: React.ReactNode }) {
  return (
    <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <span>
        <span className="font-medium">{actor}</span> {children}
      </span>
      <time dateTime={at} className="text-xs whitespace-nowrap text-muted-foreground">
        {formatDateTime(at)}
      </time>
    </p>
  );
}

/** One changed field: the old value struck through, then the new one. Shown in plain punctuation;
 *  the exact recorded values stay in the audit log and the Excel audit trail. */
function FieldChange({ from, to }: { from?: string; to: string }) {
  const after = plainText(to);
  if (from === undefined || from === "-") return <span className="font-medium">{after}</span>;
  const before = plainText(from);
  if (before === after) return <span className="text-muted-foreground">Punctuation tidied: {after}</span>;
  return (
    <>
      <span className="text-muted-foreground line-through decoration-muted-foreground/50">{before}</span>{" "}
      <span className="text-muted-foreground">to</span> <span className="font-medium">{after}</span>
    </>
  );
}

import { StatusBadge } from "@/components/status-badge";
import { formatDate, formatINR, formatNumber, formatPct } from "@/lib/format";
import type { EditionPayload } from "@/lib/edition";

function Cite({ n }: { n: number | null }) {
  if (!n) return null;
  return (
    <a href={`#src-${n}`} className="ml-0.5 align-super text-[10px] text-reference no-underline hover:underline">
      [{n}]
    </a>
  );
}

/** Renders a donor edition from its payload only (never from live tables). */
export function EditionView({
  payload,
  revision,
  issuedAt,
  draft = false,
  photoUrls = {},
}: {
  payload: EditionPayload;
  revision: number | null;
  issuedAt: string | null;
  draft?: boolean;
  photoUrls?: Record<string, string>;
}) {
  const p = payload;
  const tiles = p.project.is_reference
    ? [{ label: "Published figures", value: p.summary.total }]
    : [
        { label: "Complete", value: p.summary.complete },
        { label: "On track", value: p.summary.on_track },
        { label: "At risk", value: p.summary.at_risk },
        { label: "Delayed", value: p.summary.delayed },
      ];

  return (
    <article className="mx-auto w-full max-w-4xl space-y-6 rounded-xl border bg-card p-6 text-card-foreground shadow-sm print:max-w-none print:border-0 print:p-0 print:shadow-none md:p-10">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div className="space-y-1">
          <p className="text-xs font-semibold tracking-widest text-primary uppercase">Nirmaan Organization · Donor progress edition</p>
          <h1 className="text-2xl font-semibold tracking-tight">{p.project.title}</h1>
          {p.donor.logo_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.donor.logo_url} alt={`${p.donor.name} logo`} className="mb-1 h-10 w-auto max-w-[180px] object-contain" />
          )}
          <p className="text-sm text-muted-foreground">
            Prepared for <span className="font-medium text-foreground">{p.donor.name}</span>
            {p.donor.funding_type === "foreign_fcra" ? " · Foreign contribution (FCRA)" : " · Domestic CSR"} · {p.project.program}
            {p.project.location ? ` · ${p.project.location}` : ""}
          </p>
        </div>
        <div
          className={
            draft
              ? "rounded-lg border border-dashed px-4 py-2 text-right text-sm"
              : "rounded-lg border-2 border-primary/70 px-4 py-2 text-right text-sm"
          }
          aria-label={draft ? "Preview, not issued" : `Edition ${revision ?? 1}, frozen`}
        >
          <p className="text-[10px] font-semibold tracking-widest text-primary uppercase">
            {draft ? "Preview · not issued" : "Frozen edition"}
          </p>
          <p className="font-semibold">
            {p.period_label}
            {!draft && ` · Edition ${String(revision ?? 1).padStart(2, "0")}`}
          </p>
          <p className="text-xs text-muted-foreground">
            {draft ? "Generated" : "Issued"} {formatDate(issuedAt ?? p.generated_at)} by {p.issued_by_name}
          </p>
          {!draft && p.supersedes && (
            <p className="text-xs text-muted-foreground">
              Replaces Edition {String(p.supersedes.revision).padStart(2, "0")} of {formatDate(p.supersedes.issued_at)}
            </p>
          )}
        </div>
      </header>

      {p.intro && <p className="text-sm leading-relaxed whitespace-pre-line">{p.intro}</p>}

      {!p.project.is_reference && (p.project.budget_inr || p.project.start_date) && (
        <p className="text-sm text-muted-foreground">
          {p.project.budget_inr ? `Project budget ${formatINR(p.project.budget_inr)} · ` : ""}
          {p.donor.committed_inr ? `${p.donor.name}'s commitment ${formatINR(p.donor.committed_inr)} · ` : ""}
          Project period {formatDate(p.project.start_date)} to {formatDate(p.project.end_date)}
        </p>
      )}

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Milestone summary">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">{t.label}</p>
            <p className="text-2xl font-semibold tabular-nums">{t.value}</p>
          </div>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold">{p.project.is_reference ? "Published figures" : "Milestones"}</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Milestone</th>
                <th className="py-2 pr-3 font-medium">Target</th>
                <th className="py-2 pr-3 font-medium">Achieved (approved)</th>
                <th className="py-2 pr-3 font-medium">%</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {p.milestones.map((m, i) => (
                <tr key={i} className="border-b align-top last:border-0">
                  <td className="py-2 pr-3">
                    <span className="font-medium">{m.title}</span>
                    <span className="block text-xs text-muted-foreground">
                      {[m.period_label, m.scope_label, m.due_date ? `due ${formatDate(m.due_date)}` : null].filter(Boolean).join(" · ")}
                    </span>
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    {m.target_value != null ? `${formatNumber(m.target_value)} ${m.unit}` : m.target_text ?? "-"}
                    <Cite n={m.target_source_n} />
                  </td>
                  <td className="py-2 pr-3 tabular-nums">
                    {m.approved_actual != null ? `${formatNumber(m.approved_actual)} ${m.unit}` : m.approved_text ?? "-"}
                  </td>
                  <td className="py-2 pr-3 tabular-nums">{m.progress != null ? formatPct(m.progress) : "-"}</td>
                  <td className="py-2">
                    <StatusBadge status={m.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">
          A percentage is shown only when both target and achievement are exact figures for the same metric and scope.
        </p>
      </section>

      {p.highlights.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold">{p.project.is_reference ? "Reported figures" : "Recent progress"}</h2>
          <ul className="space-y-2">
            {p.highlights.map((h, i) => (
              <li key={i} className="rounded-lg border p-3 text-sm">
                <span className="font-semibold tabular-nums">{h.value_label}</span>
                <span className="text-muted-foreground"> · {h.milestone_title} · {formatDate(h.date)}</span>
                <Cite n={h.source_n} />
                {h.note && <p className="mt-1 text-muted-foreground">{h.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(p.photos ?? []).length > 0 && (
        <section className="space-y-2 break-inside-avoid">
          <h2 className="text-base font-semibold">From the field</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {(p.photos ?? []).map((ph) => (
              <figure key={ph.path} className="overflow-hidden rounded-lg border">
                {photoUrls[ph.path] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photoUrls[ph.path]} alt={ph.caption} className="aspect-[4/3] w-full object-cover" loading="lazy" />
                ) : (
                  <div className="flex aspect-[4/3] items-center justify-center bg-muted p-2 text-center text-xs text-muted-foreground">
                    Photo no longer available
                  </div>
                )}
                <figcaption className="p-2 text-xs text-muted-foreground">
                  {ph.caption} · {formatDate(ph.date)}
                </figcaption>
              </figure>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Shown only where consent was recorded when the photo was taken.</p>
        </section>
      )}

      {p.sources.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-semibold">Sources: follow every figure</h2>
          <ol className="space-y-1 text-xs">
            {p.sources.map((s) => (
              <li key={s.n} id={`src-${s.n}`} className="flex gap-2">
                <span className="text-muted-foreground">[{s.n}]</span>
                <span>
                  {s.publisher}, {s.title}
                  {s.locator ? `, ${s.locator}` : ""}.{" "}
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="break-all text-reference underline">
                      {s.url}
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <footer className="border-t pt-4 text-xs text-muted-foreground">
        Figures are approved by Nirmaan&apos;s Partnerships team before publication. This edition is a frozen snapshot: later
        changes appear in a new edition, never by editing this one. Figures are aggregate counts; no names or personal
        details of beneficiaries are included, and photos appear only with recorded consent.
      </footer>
    </article>
  );
}

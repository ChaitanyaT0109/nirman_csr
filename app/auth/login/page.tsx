import { BadgeCheck, FileCheck2, Smartphone, Sprout } from "lucide-react";
import { LoginForm } from "@/components/login-form";
import { hasEnvVars } from "@/lib/utils";

const FEATURES = [
  { icon: Smartphone, title: "Field updates from any phone", text: "Ops Managers log progress with photo evidence in under a minute." },
  { icon: BadgeCheck, title: "One approval queue", text: "Partnerships checks every figure before it counts." },
  { icon: FileCheck2, title: "Donor-ready in one click", text: "Frozen editions with a source behind every number." },
];

const STATS = [
  { value: "6M+", label: "lives reached" },
  { value: "250+", label: "corporate partners" },
  { value: "26", label: "states & UTs" },
];

export default function Page() {
  return (
    <div className="grid min-h-svh lg:grid-cols-[1.1fr_1fr]">
      <aside className="bg-brand-gradient relative hidden overflow-hidden text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="bg-grid-faint pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur">
            <Sprout className="size-5 text-[oklch(0.82_0.12_178)]" aria-hidden />
          </span>
          <span className="leading-tight">
            <span className="block font-semibold">Nirmaan CSR Tracker</span>
            <span className="block text-sm text-white/60">Partnerships × Operations</span>
          </span>
        </div>

        <div className="relative max-w-lg space-y-8">
          <h2 className="text-4xl leading-tight font-semibold tracking-tight xl:text-5xl">
            Every donor project.
            <br />
            Every milestone.
            <br />
            <span className="text-[oklch(0.82_0.12_178)]">One live view.</span>
          </h2>
          <ul className="space-y-5">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/15">
                  <f.icon className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block font-medium">{f.title}</span>
                  <span className="block text-sm text-white/65">{f.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative space-y-3">
          <div className="grid max-w-lg grid-cols-3 gap-3">
            {STATS.map((s) => (
              <div key={s.label} className="rounded-xl bg-white/[0.06] p-4 ring-1 ring-white/10">
                <p className="text-2xl font-semibold tabular-nums">{s.value}</p>
                <p className="text-xs text-white/60">{s.label}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-white/45">Nirmaan figures from its public reports · Lloyds Hackathon 2026</p>
        </div>
      </aside>

      <main className="flex items-center justify-center p-6 md:p-12">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex items-center gap-2 lg:hidden">
            <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Sprout className="size-5" aria-hidden />
            </span>
            <span className="font-semibold">Nirmaan CSR Tracker</span>
          </div>
          {!hasEnvVars && (
            <div role="alert" className="rounded-lg border border-status-at-risk/40 bg-status-at-risk/10 p-3 text-sm">
              <p className="font-medium">Setup needed: Supabase keys are missing.</p>
              <p className="mt-1 text-muted-foreground">
                Add <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> to <code>.env.local</code> (Supabase → Project Settings →
                API Keys), then reload.
              </p>
            </div>
          )}
          <LoginForm />
        </div>
      </main>
    </div>
  );
}

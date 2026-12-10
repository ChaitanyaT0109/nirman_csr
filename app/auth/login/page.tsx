import { LoginForm } from "@/components/login-form";
import { BrandMark } from "@/components/brand-mark";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { hasEnvVars } from "@/lib/utils";

const STATS = [
  { value: "6M+", label: "lives reached" },
  { value: "250+", label: "corporate partners" },
  { value: "26", label: "states & UTs" },
];

export default function Page() {
  // Demo accounts are offered only where explicitly switched on (never on a public deploy by default)
  const showDemo = process.env.DEMO_LOGIN === "on";
  return (
    <div className="grid min-h-svh lg:grid-cols-[1.1fr_1fr]">
      <aside className="bg-brand-gradient relative hidden overflow-hidden text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="bg-grid-faint pointer-events-none absolute inset-0" aria-hidden />
        <BrandMark className="relative" tone="dark" />

        <h2 className="relative max-w-lg text-4xl leading-tight font-semibold tracking-tight xl:text-5xl">
          Every project.
          <br />
          Every line item.
          <br />
          <span className="text-brand-yellow">One place.</span>
        </h2>

        <dl className="relative grid max-w-lg grid-cols-3 gap-3">
          {STATS.map((s) => (
            <div key={s.label} className="rounded-xl bg-white/[0.06] p-4 ring-1 ring-white/10">
              <dt className="sr-only">{s.label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{s.value}</dd>
              <dd className="text-xs text-white/65">{s.label}</dd>
            </div>
          ))}
        </dl>
      </aside>

      <main className="relative flex items-center justify-center p-6 md:p-12">
        <ThemeSwitcher className="absolute top-4 right-4" />
        <div className="w-full max-w-sm space-y-6">
          <BrandMark className="lg:hidden" />
          {!hasEnvVars && (
            <div role="alert" className="rounded-lg border border-status-at-risk/40 bg-status-at-risk/10 p-3 text-sm">
              <p className="font-medium">Setup needed: Supabase keys are missing.</p>
              <p className="mt-1 text-muted-foreground">
                Add <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> to <code>.env.local</code>, then reload.
              </p>
            </div>
          )}
          <LoginForm showDemo={showDemo} />
        </div>
      </main>
    </div>
  );
}

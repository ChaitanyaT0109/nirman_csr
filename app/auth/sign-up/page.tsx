import { HeartHandshake, ShieldCheck, Sprout } from "lucide-react";
import { SignUpForm } from "@/components/sign-up-form";

export const metadata = { title: "Create a donor account · Nirmaan CSR Tracker" };

export default function SignUpPage() {
  return (
    <div className="flex min-h-svh justify-center p-6 md:p-12">
      <div className="w-full max-w-2xl space-y-8">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Sprout className="size-5" aria-hidden />
          </span>
          <span className="font-semibold">Nirmaan CSR Tracker</span>
        </div>
        <div className="space-y-2">
          <h1 className="text-3xl font-semibold tracking-tight">Become a Nirmaan donor</h1>
          <p className="text-muted-foreground">
            Create your account and tell us about your organisation. Our Partnerships team verifies every new donor before
            project details are shared.
          </p>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          <li className="flex gap-3 rounded-lg border bg-card p-3 text-sm">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
            <span>We check your organisation first, usually within two working days.</span>
          </li>
          <li className="flex gap-3 rounded-lg border bg-card p-3 text-sm">
            <HeartHandshake className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
            <span>Then you&apos;ll see each project you fund, approved progress and your contributions.</span>
          </li>
        </ul>
        <SignUpForm />
      </div>
    </div>
  );
}

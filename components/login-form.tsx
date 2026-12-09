"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Briefcase, Building, HardHat, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const DEMO_ROLES = [
  { key: "ops1", label: "Ops Manager", icon: HardHat },
  { key: "pship1", label: "Partnerships", icon: Briefcase },
  { key: "donor", label: "Donor", icon: Building },
  { key: "admin", label: "Admin", icon: ShieldCheck },
] as const;

export function LoginForm({ className, ...props }: React.ComponentPropsWithoutRef<"div">) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const supabase = createClient();
    setIsLoading(true);
    setError(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      router.push("/");
      router.refresh();
    } catch (error: unknown) {
      setError(error instanceof Error ? error.message : "Something went wrong");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className={cn("flex flex-col gap-8", className)} {...props}>
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">Welcome back</h1>
        <p className="text-muted-foreground">Sign in to your Nirmaan account.</p>
      </div>

      <form onSubmit={handleLogin} className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email">Work email</Label>
          <Input
            id="email"
            type="email"
            autoComplete="username"
            placeholder="you@demo.nirmaan.test"
            required
            className="h-11 bg-card"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <div className="flex items-center">
            <Label htmlFor="password">Password</Label>
            <Link
              href="/auth/forgot-password"
              className="ml-auto text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            className="h-11 bg-card"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" className="h-11 w-full text-base shadow-sm" disabled={isLoading}>
          {isLoading ? "Signing in…" : "Sign in"}
          {!isLoading && <ArrowRight aria-hidden />}
        </Button>
      </form>

      <div className="space-y-3">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          Demo: pick a role to fill the email
          <span className="h-px flex-1 bg-border" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {DEMO_ROLES.map((r) => {
            const value = `${r.key}@demo.nirmaan.test`;
            const active = email === value;
            return (
              <button
                key={r.key}
                type="button"
                onClick={() => setEmail(value)}
                className={cn(
                  "flex items-center gap-2 rounded-lg border bg-card px-3 py-2.5 text-left text-sm transition-colors hover:border-primary/50 hover:bg-accent",
                  active && "border-primary bg-accent text-accent-foreground ring-1 ring-primary/30",
                )}
              >
                <span className="flex size-7 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
                  <r.icon className="size-4" aria-hidden />
                </span>
                <span className="font-medium">{r.label}</span>
              </button>
            );
          })}
        </div>
        <p className="text-center text-sm">
          New donor?{" "}
          <Link href="/auth/sign-up" className="font-medium text-primary underline-offset-4 hover:underline">
            Create a donor account
          </Link>
        </p>
        <p className="text-center text-xs text-muted-foreground">
          Staff accounts are created by an admin. Synthetic demo data only.
        </p>
      </div>
    </div>
  );
}

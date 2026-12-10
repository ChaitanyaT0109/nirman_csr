import Link from "next/link";
import { Bell } from "lucide-react";
import { AppSidebar } from "@/components/app-sidebar";
import { AutoRefresh } from "@/components/auto-refresh";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { getSession } from "@/lib/session";
import { openReturnedUpdates } from "@/lib/queries";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { ctx, supabase } = await getSession();

  const staffProjects = Object.entries(ctx.roles).filter(([, r]) => r === "partnerships").map(([id]) => id);
  const opsProjects = Object.entries(ctx.roles).filter(([, r]) => r === "operations").map(([id]) => id);

  // Pending approvals on projects where I'm Partnerships (admin: all); my returned updates as Ops.
  // Filtered here rather than with .in(): a list of hundreds of project ids would overflow the URL.
  const staffSet = new Set(staffProjects);
  const pendingQuery = supabase
    .from("progress_updates")
    .select("id, milestones!inner(project_id)")
    .eq("status", "pending")
    .limit(1000)
    .then(({ data }) => ({
      count: ((data ?? []) as unknown as { milestones: { project_id: string } }[]).filter(
        (u) => ctx.isAdmin || staffSet.has(u.milestones.project_id),
      ).length,
    }));

  const [pending, returned, unread, signups] = await Promise.all([
    staffProjects.length || ctx.isAdmin ? pendingQuery : Promise.resolve({ count: 0 }),
    opsProjects.length
      ? openReturnedUpdates(supabase, ctx.userId).then((r) => ({ count: r.length }))
      : Promise.resolve({ count: 0 }),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("user_id", ctx.userId)
      .is("read_at", null),
    ctx.isAdmin || ctx.isPartnerships
      ? supabase.from("donor_signups").select("id", { count: "exact", head: true }).eq("status", "pending")
      : Promise.resolve({ count: 0 }),
  ]);
  const unreadCount = unread.count ?? 0;

  const subtitle = ctx.signupStatus
    ? "Donor · verification pending"
    : ctx.isAdmin
    ? "Admin"
    : ctx.isDonorOnly
      ? "Donor (read-only)"
      : [ctx.isPartnerships && "Partnerships", ctx.isOps && "Operations"].filter(Boolean).join(" · ") || "No project access";

  return (
    <SidebarProvider>
      <AppSidebar
        user={{ name: ctx.fullName, subtitle }}
        flags={{
          isAdmin: ctx.isAdmin,
          isOps: ctx.isOps,
          isPartnerships: ctx.isPartnerships,
          isDonorOnly: ctx.isDonorOnly,
          isPending: Boolean(ctx.signupStatus),
          pendingSignups: signups.count ?? 0,
          isInternal: ctx.isAdmin || ctx.isPartnerships || ctx.isOps,
          pendingApprovals: pending.count ?? 0,
          returnedCount: returned.count ?? 0,
        }}
      />
      <SidebarInset className="min-w-0">
        <header className="no-print flex h-14 shrink-0 items-center gap-2 border-b px-4 md:px-6">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mx-1 h-4" />
          <span className="truncate text-sm font-medium">Nirmaan CSR</span>
          <div className="ml-auto flex items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full p-2 text-[11px] font-medium whitespace-nowrap text-status-on-track lg:px-2.5 lg:py-1"
              title="Live: refreshes every 30 seconds"
            >
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-status-on-track opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-status-on-track" />
              </span>
              <span className="sr-only lg:not-sr-only">Live</span>
            </span>
            <ThemeSwitcher />
            <Link
              href="/notifications"
              className="relative inline-flex size-9 items-center justify-center rounded-full border bg-card transition-colors hover:bg-accent"
              aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : "Notifications"}
            >
              <Bell className="size-4" aria-hidden />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-white tabular-nums">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </Link>
          </div>
        </header>
        <div className="mx-auto flex w-full min-w-0 max-w-[1400px] flex-1 flex-col gap-6 p-4 md:p-8">{children}</div>
      </SidebarInset>
      <AutoRefresh intervalMs={30_000} />
    </SidebarProvider>
  );
}

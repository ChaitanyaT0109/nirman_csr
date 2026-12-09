"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ClipboardCheck,
  FileText,
  FolderKanban,
  HandCoins,
  HeartHandshake,
  Hourglass,
  LayoutDashboard,
  ListTodo,
  Sprout,
  Upload,
  UserCog,
  UserPlus,
  Users,
  Wallet,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { LogoutButton } from "@/components/logout-button";

export interface NavFlags {
  isAdmin: boolean;
  isOps: boolean;
  isPartnerships: boolean;
  isDonorOnly: boolean;
  isInternal: boolean;
  isPending: boolean;
  pendingSignups: number;
  pendingApprovals: number;
  returnedCount: number;
}

export function AppSidebar({ user, flags }: { user: { name: string; subtitle: string }; flags: NavFlags }) {
  const pathname = usePathname();
  const items = [
    { title: "Your sign-up", url: "/welcome", icon: Hourglass, show: flags.isPending, badge: 0 },
    { title: "Your contributions", url: "/contributions", icon: HeartHandshake, show: flags.isDonorOnly, badge: 0 },
    { title: "Dashboard", url: "/dashboard", icon: LayoutDashboard, show: !flags.isPending, badge: 0 },
    { title: "My work", url: "/my-work", icon: ListTodo, show: flags.isOps, badge: flags.returnedCount },
    { title: "Approvals", url: "/approvals", icon: ClipboardCheck, show: flags.isPartnerships, badge: flags.pendingApprovals },
    { title: "Projects", url: "/projects", icon: FolderKanban, show: flags.isInternal, badge: 0 },
    { title: "Donors", url: "/donors", icon: HandCoins, show: flags.isInternal, badge: 0 },
    { title: "Donor sign-ups", url: "/donors/signups", icon: UserPlus, show: flags.isPartnerships, badge: flags.pendingSignups },
    { title: "Finance", url: "/finance", icon: Wallet, show: flags.isInternal, badge: 0 },
    { title: "Donor editions", url: "/reports", icon: FileText, show: !flags.isPending, badge: 0 },
    { title: "Import data", url: "/admin/import", icon: Upload, show: flags.isAdmin, badge: 0 },
    { title: "People", url: "/admin/people", icon: Users, show: flags.isAdmin, badge: 0 },
    { title: "Project access", url: "/admin/access", icon: UserCog, show: flags.isAdmin, badge: 0 },
    { title: "Contact Nirmaan", url: "/contact", icon: Building2, show: true, badge: 0 },
  ].filter((i) => i.show);

  return (
    <Sidebar collapsible="offcanvas" variant="inset">
      <SidebarHeader>
        <Link href="/dashboard" className="flex items-center gap-2.5 px-2 py-2">
          <span className="flex size-9 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground shadow-sm">
            <Sprout className="size-5" aria-hidden />
          </span>
          <span className="leading-tight">
            <span className="block text-sm font-semibold text-sidebar-accent-foreground">Nirmaan CSR Tracker</span>
            <span className="block text-xs text-sidebar-foreground/60">Projects · milestones · donors</span>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton asChild isActive={pathname === item.url || (pathname.startsWith(`${item.url}/`) && !items.some((o) => o.url !== item.url && o.url.startsWith(item.url) && pathname.startsWith(o.url)))} tooltip={item.title}>
                    <Link href={item.url}>
                      <item.icon aria-hidden />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                  {item.badge > 0 && <SidebarMenuBadge>{item.badge}</SidebarMenuBadge>}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <div className="flex items-center gap-2.5 rounded-xl bg-sidebar-accent/60 p-2.5">
          <span
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sidebar-primary/20 text-sm font-semibold text-sidebar-primary"
            aria-hidden
          >
            {user.name
              .replace(/\(.*\)/, "")
              .trim()
              .split(/\s+/)
              .map((w) => w[0])
              .slice(0, 2)
              .join("")
              .toUpperCase()}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-sidebar-accent-foreground">{user.name.replace(/\s*\(.*\)/, "")}</p>
            <p className="truncate text-xs text-sidebar-foreground/60">{user.subtitle}</p>
          </div>
          <LogoutButton />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}

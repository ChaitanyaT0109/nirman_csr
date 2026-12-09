import { NotificationList, type NotificationItem } from "@/components/notification-list";
import { getSession } from "@/lib/session";

export default async function NotificationsPage() {
  const { supabase, ctx } = await getSession();
  const { data, error } = await supabase
    .from("notifications")
    .select("id, kind, title, body, link, read_at, created_at, projects(title)")
    .eq("user_id", ctx.userId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return <p className="text-sm text-destructive">Could not load notifications: {error.message}</p>;

  const items: NotificationItem[] = (data ?? []).map((n) => ({
    id: n.id,
    kind: n.kind,
    title: n.title,
    body: n.body,
    link: n.link,
    read_at: n.read_at,
    created_at: n.created_at,
    project_title: (n.projects as unknown as { title: string } | null)?.title ?? null,
  }));

  return (
    <>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
        <p className="text-sm text-muted-foreground">
          {ctx.isDonorOnly
            ? "Thank-you notes for your contributions, requests and reminders from Nirmaan."
            : "Collections, commitment reminders, updates to review, decisions on your updates and project alerts."}
        </p>
      </div>
      <NotificationList items={items} />
    </>
  );
}

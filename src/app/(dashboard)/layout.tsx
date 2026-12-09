import { AppShell } from "@/components/layout/sidebar";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const unreadCount = await prisma.notification
    .count({ where: { userId: user.id, readAt: null } })
    .catch(() => 0);

  return (
    <AppShell user={user} unreadCount={unreadCount}>
      {children}
    </AppShell>
  );
}

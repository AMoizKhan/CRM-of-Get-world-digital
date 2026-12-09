import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { syncDeadlineNotifications } from "@/lib/notifications";

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  const header = request.headers.get("authorization");
  if (!secret || header !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const users = await prisma.user.findMany({
    where: { status: "ACTIVE", deletedAt: null },
    select: { id: true },
  });
  for (const user of users) {
    await syncDeadlineNotifications(user.id);
  }
  return NextResponse.json({ ok: true, users: users.length });
}

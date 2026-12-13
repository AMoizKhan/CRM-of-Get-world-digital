import { NextResponse } from "next/server";
import { diagnoseServerError } from "@/lib/activity";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const sessionPepperOk = Boolean(process.env.SESSION_PEPPER && process.env.SESSION_PEPPER.length >= 16);

  try {
    await prisma.$queryRaw`SELECT 1`;
    const activeUsers = await prisma.user.count({ where: { deletedAt: null, status: "ACTIVE" } });

    let allowedModulesReady = true;
    try {
      await prisma.user.findFirst({ select: { id: true, allowedModules: true } });
    } catch {
      allowedModulesReady = false;
    }

    return NextResponse.json({
      ok: sessionPepperOk && activeUsers > 0,
      db: "connected",
      schemaReady: allowedModulesReady,
      hasActiveUsers: activeUsers > 0,
      sessionConfigured: sessionPepperOk,
      ...(!sessionPepperOk
        ? { hint: "Set SESSION_PEPPER (at least 16 characters) in Vercel Environment Variables." }
        : activeUsers === 0
          ? { hint: "Database is empty. Seed the initial admin user." }
          : !allowedModulesReady
            ? { hint: "Apply supabase/schema.sql so User.allowedModules exists on this Supabase database." }
            : {}),
    });
  } catch (error) {
    const diagnosed = diagnoseServerError(error);
    return NextResponse.json(
      {
        ok: false,
        db: "error",
        code: diagnosed?.code ?? "DB_ERROR",
        hint: diagnosed?.message ?? "Database connection failed. Check Vercel Environment Variables.",
        sessionConfigured: sessionPepperOk,
      },
      { status: 503 },
    );
  }
}

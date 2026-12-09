import "server-only";
import { prisma } from "@/lib/db";

const WINDOW_MS = 15 * 60 * 1000;

async function countRecent(key: string) {
  const since = new Date(Date.now() - WINDOW_MS);
  return prisma.rateLimitEvent.count({ where: { key, createdAt: { gte: since } } });
}

export async function assertLoginAllowed(email: string, ip: string | null) {
  const emailKey = `login:email:${email.toLowerCase()}`;
  const ipKey = ip ? `login:ip:${ip}` : null;
  const [emailCount, ipCount] = await Promise.all([
    countRecent(emailKey),
    ipKey ? countRecent(ipKey) : Promise.resolve(0),
  ]);
  if (emailCount >= 8 || ipCount >= 30) {
    return "Too many sign-in attempts. Wait 15 minutes and try again.";
  }
  return null;
}

export async function recordLoginAttempt(email: string, ip: string | null) {
  const data = [{ key: `login:email:${email.toLowerCase()}` }];
  if (ip) data.push({ key: `login:ip:${ip}` });
  await prisma.rateLimitEvent.createMany({ data });
  if (Math.random() < 0.05) {
    await prisma.rateLimitEvent.deleteMany({
      where: { createdAt: { lt: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
    });
  }
}

export function lockoutMessage(lockedUntil: Date | null) {
  if (!lockedUntil || lockedUntil.getTime() <= Date.now()) return null;
  const minutes = Math.max(1, Math.ceil((lockedUntil.getTime() - Date.now()) / 60000));
  return `This account is temporarily locked. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

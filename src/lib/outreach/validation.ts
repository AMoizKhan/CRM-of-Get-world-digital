const BLOCKED_EXACT_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
  "test.com",
  "test.org",
  "test.net",
  "fake.com",
  "fakeemail.com",
  "invalid.com",
  "localhost",
  "localhost.localdomain",
  "mailinator.com",
  "yopmail.com",
  "guerrillamail.com",
  "tempmail.com",
  "10minutemail.com",
  "trashmail.com",
  "sharklasers.com",
  "getworlddigital.test",
]);

const BLOCKED_TLDS = [".test", ".example", ".invalid", ".localhost", ".local"];

const BLOCKED_LOCAL_PREFIXES = [
  "noreply",
  "no-reply",
  "no_reply",
  "donotreply",
  "do-not-reply",
  "do_not_reply",
  "mailer-daemon",
  "postmaster",
  "bounce",
  "demo-sheet-",
  "test-dummy",
];

const EMAIL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export type EmailValidationResult =
  | { valid: true; normalized: string }
  | { valid: false; reason: string; isTestOrPlaceholder?: boolean };

export function validateOutreachEmail(
  rawEmail: string | null | undefined,
  options: { allowTestDomains?: boolean } = {},
): EmailValidationResult {
  const trimmed = (rawEmail ?? "").trim().toLowerCase();
  if (!trimmed) {
    return { valid: false, reason: "Missing email address" };
  }
  if (trimmed.length > 254 || trimmed.includes("..") || !EMAIL_REGEX.test(trimmed)) {
    return { valid: false, reason: "Invalid email format" };
  }

  const atIndex = trimmed.lastIndexOf("@");
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);

  if (!local || !domain || local.length > 64) {
    return { valid: false, reason: "Invalid email format" };
  }

  if (!options.allowTestDomains) {
    if (BLOCKED_EXACT_DOMAINS.has(domain) || BLOCKED_TLDS.some((tld) => domain.endsWith(tld))) {
      return {
        valid: false,
        reason: `Test or non-deliverable domain (${domain}) excluded`,
        isTestOrPlaceholder: true,
      };
    }

    if (BLOCKED_LOCAL_PREFIXES.some((prefix) => local === prefix || local.startsWith(`${prefix}+`) || local.startsWith(prefix))) {
      return {
        valid: false,
        reason: `Automated or demo mailbox (${local}@…) excluded`,
        isTestOrPlaceholder: true,
      };
    }
  }

  return { valid: true, normalized: trimmed };
}

function getZonedParts(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  let safeTz = timeZone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: safeTz }).format(date);
  } catch {
    safeTz = "UTC";
  }

  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = fmt.formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const rawHour = get("hour");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: get("minute"),
    second: get("second"),
  };
}

export function getLocalDateKey(date: Date, timeZone: string): string {
  const p = getZonedParts(date, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function getStartOfLocalDayUtc(date: Date, timeZone: string): Date {
  const p = getZonedParts(date, timeZone);
  // Compute timezone offset at this instant: utcMs - zonedWallAsUtcMs
  const zonedWallUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const offsetMs = zonedWallUtc - date.getTime();
  const localMidnightAsUtc = Date.UTC(p.year, p.month - 1, p.day, 0, 0, 0);
  return new Date(localMidnightAsUtc - offsetMs);
}

export function parseSendTime(sendTime: string): { hour: number; minute: number } {
  const match = sendTime.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return { hour: 9, minute: 0 };
  const hour = Math.max(0, Math.min(23, Number(match[1])));
  const minute = Math.max(0, Math.min(59, Number(match[2])));
  return { hour, minute };
}

export function isAtOrPastDailySendTime(sendTime: string, timeZone: string, now: Date = new Date()): boolean {
  const p = getZonedParts(now, timeZone);
  const target = parseSendTime(sendTime);
  const currentMinutes = p.hour * 60 + p.minute;
  const targetMinutes = target.hour * 60 + target.minute;
  return currentMinutes >= targetMinutes;
}

export function computeNextScheduledRun(
  sendTime: string,
  timeZone: string,
  options: { now?: Date; quotaExhaustedToday?: boolean } = {},
): Date {
  const now = options.now ?? new Date();
  const p = getZonedParts(now, timeZone);
  const target = parseSendTime(sendTime);

  const zonedWallUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const offsetMs = zonedWallUtc - now.getTime();

  const currentMinutes = p.hour * 60 + p.minute;
  const targetMinutes = target.hour * 60 + target.minute;

  const moveToTomorrow = Boolean(options.quotaExhaustedToday) || currentMinutes >= targetMinutes;
  const dayOffset = moveToTomorrow ? 1 : 0;
  const nextWallUtc = Date.UTC(p.year, p.month - 1, p.day + dayOffset, target.hour, target.minute, 0);
  return new Date(nextWallUtc - offsetMs);
}

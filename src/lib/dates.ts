import { endOfDay, endOfMonth, endOfYear, format, startOfDay, startOfMonth, startOfYear, subDays } from "date-fns";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function isoDate(value: Date | string | null | undefined) {
  if (!value) return "";
  const iso = typeof value === "string" ? value : value.toISOString();
  return iso.slice(0, 10);
}

export function formatDate(value: Date | string | null | undefined) {
  const iso = isoDate(value);
  if (!iso) return "—";
  const [year, month, day] = iso.split("-");
  return `${day} ${MONTHS[Number(month) - 1]} ${year}`;
}

export function formatDateTime(value: Date | string | null | undefined) {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  return format(date, "dd MMM yyyy, HH:mm");
}

export function todayIso(now = new Date()) {
  return isoDate(now);
}

export function resolveRange(range?: string, from?: string, to?: string, now = new Date()) {
  const end = endOfDay(now);
  if (range === "today") return { start: startOfDay(now), end, key: "today", label: "Today" };
  if (range === "7d") return { start: startOfDay(subDays(now, 6)), end, key: "7d", label: "Last 7 days" };
  if (range === "month") return { start: startOfMonth(now), end: endOfDay(endOfMonth(now)), key: "month", label: "This month" };
  if (range === "year") return { start: startOfYear(now), end: endOfDay(endOfYear(now)), key: "year", label: "This year" };
  if (range === "custom") {
    const start = from ? startOfDay(new Date(`${from}T00:00:00`)) : startOfDay(subDays(now, 29));
    const customEnd = to ? endOfDay(new Date(`${to}T00:00:00`)) : end;
    return { start, end: customEnd, key: "custom", label: "Custom range" };
  }
  return { start: startOfDay(subDays(now, 29)), end, key: "30d", label: "Last 30 days" };
}

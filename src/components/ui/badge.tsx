import { statusTone } from "@/lib/format";
import { cn } from "@/lib/utils";

const tones: Record<string, { pill: string; dot: string }> = {
  success: {
    pill: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/80",
    dot: "bg-emerald-500",
  },
  warning: {
    pill: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/80",
    dot: "bg-amber-500",
  },
  danger: {
    pill: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200/80",
    dot: "bg-rose-500",
  },
  info: {
    pill: "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200/80",
    dot: "bg-indigo-500",
  },
  neutral: {
    pill: "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200/80",
    dot: "bg-slate-400",
  },
};

export function StatusBadge({ status }: { status: string }) {
  const tone = tones[statusTone(status)] ?? tones.neutral;
  const label = status
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", tone.pill)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot)} />
      {label}
    </span>
  );
}

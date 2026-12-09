export function labelize(value: string | null | undefined) {
  if (!value) return "—";
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const TONE: Record<string, string> = {
  ACTIVE: "success",
  COMPLETED: "success",
  PAID: "success",
  WON: "success",
  RESOLVED: "success",
  CLOSED: "neutral",
  IN_PROGRESS: "info",
  SENT: "info",
  QUALIFIED: "info",
  CONTACTED: "info",
  PARTIALLY_PAID: "warning",
  PENDING: "warning",
  ON_HOLD: "warning",
  WAITING_FOR_RESPONSE: "warning",
  PROSPECT: "warning",
  NEGOTIATION: "warning",
  PROPOSAL_SENT: "warning",
  OVERDUE: "danger",
  FAILED: "danger",
  CANCELLED: "danger",
  LOST: "danger",
  URGENT: "danger",
  HIGH: "warning",
  INACTIVE: "neutral",
  ARCHIVED: "neutral",
  DRAFT: "neutral",
  REFUNDED: "neutral",
  SUSPENDED: "danger",
  NEW: "info",
  TODO: "neutral",
  IN_REVIEW: "info",
  PLANNING: "neutral",
  NOT_STARTED: "neutral",
  REVIEW: "info",
  OPEN: "info",
  LOW: "neutral",
  MEDIUM: "info",
};

export function statusTone(status: string) {
  return TONE[status] ?? "neutral";
}

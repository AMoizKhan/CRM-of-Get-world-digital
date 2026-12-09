import Decimal from "decimal.js";

Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_UP });

export { Decimal };

export function money(value: string | number | Decimal) {
  return new Decimal(value).toDecimalPlaces(2);
}

export function moneyString(value: Decimal) {
  return value.toFixed(2);
}

export type InvoiceLineInput = {
  description: string;
  quantity: string;
  unitPrice: string;
};

export type CalculatedLine = {
  description: string;
  quantity: Decimal;
  unitPrice: Decimal;
  amount: Decimal;
};

export function calculateInvoice(input: {
  lines: InvoiceLineInput[];
  discount: string;
  taxRate: string;
}) {
  if (input.lines.length === 0) {
    throw new Error("Add at least one line item.");
  }

  const lines: CalculatedLine[] = input.lines.map((line) => {
    const quantity = new Decimal(line.quantity);
    const unitPrice = new Decimal(line.unitPrice);
    if (quantity.lte(0)) throw new Error("Quantity must be greater than zero.");
    if (unitPrice.lt(0)) throw new Error("Unit price cannot be negative.");
    return {
      description: line.description.trim(),
      quantity,
      unitPrice,
      amount: quantity.mul(unitPrice).toDecimalPlaces(2),
    };
  });

  const subtotal = lines.reduce((sum, line) => sum.plus(line.amount), new Decimal(0));
  const discount = new Decimal(input.discount || "0").toDecimalPlaces(2);
  const taxRate = new Decimal(input.taxRate || "0").toDecimalPlaces(2);

  if (discount.lt(0)) throw new Error("Discount cannot be negative.");
  if (discount.gt(subtotal)) throw new Error("Discount cannot be greater than the subtotal.");
  if (taxRate.lt(0) || taxRate.gt(100)) throw new Error("Tax rate must be between 0 and 100.");

  const taxable = subtotal.minus(discount);
  const taxAmount = taxable.mul(taxRate).div(100).toDecimalPlaces(2);
  const total = taxable.plus(taxAmount).toDecimalPlaces(2);

  return { lines, subtotal, discount, taxRate, taxAmount, total };
}

export function sumMoney(values: Array<string | Decimal>) {
  return values.reduce<Decimal>((sum, value) => sum.plus(new Decimal(value)), new Decimal(0)).toDecimalPlaces(2);
}

export type InvoiceStatusName =
  | "DRAFT"
  | "SENT"
  | "PARTIALLY_PAID"
  | "PAID"
  | "OVERDUE"
  | "CANCELLED";

export function deriveInvoiceStatus(input: {
  current: InvoiceStatusName;
  total: Decimal;
  amountPaid: Decimal;
  dueDate: string;
  today: string;
}): InvoiceStatusName {
  if (input.current === "CANCELLED") return "CANCELLED";
  if (input.amountPaid.gte(input.total) && input.total.gt(0)) return "PAID";
  if (input.amountPaid.gt(0) && input.amountPaid.lt(input.total)) return "PARTIALLY_PAID";
  if (input.current === "DRAFT") return "DRAFT";
  if (input.dueDate < input.today) return "OVERDUE";
  return "SENT";
}

export function formatMoney(value: { toString(): string } | number | string, currency = "USD") {
  const numeric = Number(new Decimal(value.toString()).toFixed(2));
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(numeric);
}

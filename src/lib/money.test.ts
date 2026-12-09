import { describe, expect, it } from "vitest";
import { calculateInvoice, deriveInvoiceStatus, money, sumMoney } from "./money";

describe("invoice calculations", () => {
  it("calculates line amounts, discount, and tax in decimal cents", () => {
    const result = calculateInvoice({
      lines: [
        { description: "Website", quantity: "2", unitPrice: "1500.50" },
        { description: "Hosting", quantity: "1", unitPrice: "99.99" },
      ],
      discount: "100.99",
      taxRate: "10",
    });

    expect(result.lines[0].amount.toFixed(2)).toBe("3001.00");
    expect(result.lines[1].amount.toFixed(2)).toBe("99.99");
    expect(result.subtotal.toFixed(2)).toBe("3100.99");
    expect(result.taxAmount.toFixed(2)).toBe("300.00");
    expect(result.total.toFixed(2)).toBe("3300.00");
  });

  it("rejects a discount larger than the subtotal", () => {
    expect(() =>
      calculateInvoice({
        lines: [{ description: "Audit", quantity: "1", unitPrice: "50" }],
        discount: "50.01",
        taxRate: "0",
      }),
    ).toThrow(/discount/i);
  });

  it("sums partial payments without binary floating point drift", () => {
    const paid = sumMoney(["10.10", "20.20", "0.30"]);
    expect(paid.toFixed(2)).toBe("30.60");
    expect(money("0.1").plus(money("0.2")).toFixed(2)).toBe("0.30");
  });

  it("derives paid, partial, and overdue invoice statuses", () => {
    const total = money("100");
    expect(
      deriveInvoiceStatus({
        current: "SENT",
        total,
        amountPaid: money("40"),
        dueDate: "2026-01-01",
        today: "2026-02-01",
      }),
    ).toBe("PARTIALLY_PAID");
    expect(
      deriveInvoiceStatus({
        current: "SENT",
        total,
        amountPaid: money("100"),
        dueDate: "2026-01-01",
        today: "2026-02-01",
      }),
    ).toBe("PAID");
    expect(
      deriveInvoiceStatus({
        current: "SENT",
        total,
        amountPaid: money("0"),
        dueDate: "2026-01-01",
        today: "2026-02-01",
      }),
    ).toBe("OVERDUE");
    expect(
      deriveInvoiceStatus({
        current: "CANCELLED",
        total,
        amountPaid: money("0"),
        dueDate: "2026-01-01",
        today: "2026-02-01",
      }),
    ).toBe("CANCELLED");
  });
});

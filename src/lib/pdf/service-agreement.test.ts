import { describe, expect, it } from "vitest";
import { buildServiceAgreementDocument, renderServiceAgreementPdf } from "./service-agreement";

describe("Service Agreement PDF generator", () => {
  it("builds a complete service agreement document and renders a valid PDF", async () => {
    const doc = buildServiceAgreementDocument({
      company: {
        companyName: "GetWorld Digital",
        website: "https://getworld.digital",
        email: "hello@getworld.digital",
        currency: "USD",
        invoicePrefix: "GWD",
      },
      client: {
        id: "cli_123456",
        name: "Sarah Ahmed",
        companyName: "Horizon Commerce",
        email: "sarah@horizon.example",
        city: "Dubai",
        country: "UAE",
      },
      project: {
        code: "GW-0042",
        name: "E-Commerce Platform Redesign",
        description: "Full storefront redesign, checkout optimization, and analytics setup.",
        estimatedBudget: "8500",
        milestones: [{ title: "UI/UX Prototype Sign-Off" }, { title: "Production Launch" }],
      },
    });

    expect(doc.agreementNumber).toBe("SA-GWD-GW-0042");
    expect(doc.deliverables).toHaveLength(2);
    expect(doc.totalAmount).toContain("8,500.00");

    const bytes = await renderServiceAgreementPdf(doc);
    expect(bytes.byteLength).toBeGreaterThan(1500);
    const header = Buffer.from(bytes.slice(0, 5)).toString("ascii");
    expect(header).toBe("%PDF-");
  });
});

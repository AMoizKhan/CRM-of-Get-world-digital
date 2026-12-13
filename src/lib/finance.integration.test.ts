import "dotenv/config";
import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { buildPoolConfig, getDatabaseUrl } from "./db";
import { createPgDbClient } from "./db/engine";
import { createInvoice } from "./services/invoices";
import { createPayment } from "./services/payments";
import type { CurrentUser } from "@/types/auth";

const pool = new Pool(buildPoolConfig(getDatabaseUrl()));
const prisma = createPgDbClient(pool);

describe("payment recording", () => {
  const created: string[] = [];

  afterAll(async () => {
    await prisma.payment.deleteMany({ where: { client: { email: "finance-test@example.com" } } });
    await prisma.invoice.deleteMany({ where: { client: { email: "finance-test@example.com" } } });
    await prisma.client.deleteMany({ where: { email: "finance-test@example.com" } });
    await prisma.$disconnect();
  });

  it("applies a partial payment once and rejects an amount above the balance", async () => {
    const owner = await prisma.user.findUniqueOrThrow({
      where: { email: process.env.SEED_ADMIN_EMAIL || "owner@getworld.digital" },
      include: { role: { include: { permissions: { include: { permission: true } } } } },
    });
    const actor: CurrentUser = {
      id: owner.id,
      name: owner.name,
      email: owner.email,
      phone: null,
      designation: null,
      department: null,
      status: "ACTIVE",
      roleId: owner.roleId,
      role: owner.role.name,
      permissions: owner.role.permissions.map((item) => item.permission.key),
      timezone: "Asia/Karachi",
    };
    const client = await prisma.client.create({
      data: { name: "Finance Test", email: "finance-test@example.com", type: "COMPANY", status: "ACTIVE" },
    });
    created.push(client.id);
    const invoice = await createInvoice(actor, {
      clientId: client.id,
      projectId: "",
      issueDate: "2026-12-01",
      dueDate: "2026-12-20",
      discount: "0",
      taxRate: "10",
      notes: "",
      status: "SENT",
      items: [{ description: "Design", quantity: "2", unitPrice: "50.00" }],
    });
    const key = "11111111-1111-4111-8111-111111111111";
    const first = await createPayment(actor, {
      idempotencyKey: key,
      clientId: client.id,
      invoiceId: invoice.id,
      projectId: "",
      amount: "40.00",
      method: "BANK_TRANSFER",
      status: "COMPLETED",
      paidAt: "2026-12-02",
      notes: "",
    });
    const second = await createPayment(actor, {
      idempotencyKey: key,
      clientId: client.id,
      invoiceId: invoice.id,
      projectId: "",
      amount: "40.00",
      method: "BANK_TRANSFER",
      status: "COMPLETED",
      paidAt: "2026-12-02",
      notes: "",
    });
    expect(second.id).toBe(first.id);
    const stored = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(stored.total.toString()).toBe("110");
    expect(stored.amountPaid.toString()).toBe("40");
    expect(stored.balanceDue.toString()).toBe("70");
    expect(stored.status).toBe("PARTIALLY_PAID");
    await expect(
      createPayment(actor, {
        idempotencyKey: "22222222-2222-4222-8222-222222222222",
        clientId: client.id,
        invoiceId: invoice.id,
        projectId: "",
        amount: "70.01",
        method: "CASH",
        status: "COMPLETED",
        paidAt: "2026-12-03",
        notes: "",
      }),
    ).rejects.toThrow(/exceed|balance|total/i);
  });
});

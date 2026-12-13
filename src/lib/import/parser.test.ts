import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  IMPORT_MODULES,
  buildSampleExcelBuffer,
  cleanEmail,
  cleanMoneyValue,
  normalizeDate,
  normalizeEnum,
  parseCsvText,
  parseImportFile,
  pickField,
} from "./parser";

describe("CRM JSON / Excel / CSV import parser", () => {
  it("parses JSON arrays and wrapped data objects", async () => {
    const arrBuf = Buffer.from(JSON.stringify([{ name: "Acme", email: "a@acme.com" }]));
    const rows = await parseImportFile("clients.json", arrBuf);
    expect(rows).toHaveLength(1);
    expect(pickField(rows[0], ["clientName", "name"])).toBe("Acme");

    const wrapped = Buffer.from(JSON.stringify({ data: [{ "Client Name": "Nova", status: "active" }] }));
    const rows2 = await parseImportFile("clients.json", wrapped);
    expect(rows2).toHaveLength(1);
    expect(pickField(rows2[0], ["name", "clientName"])).toBe("Nova");
  });

  it("parses CSV with quoted commas and escaped quotes", () => {
    const csv = 'name,companyName,notes\n"Ali, Khan","GetWorld ""Digital""",VIP client\n';
    const rows = parseCsvText(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Ali, Khan");
    expect(rows[0].companyName).toBe('GetWorld "Digital"');
    expect(rows[0].notes).toBe("VIP client");
  });

  it("generates and round-trip parses Excel (.xlsx) workbooks for every CRM module", async () => {
    for (const mod of IMPORT_MODULES) {
      const xlsxBuf = await buildSampleExcelBuffer(mod);
      expect(xlsxBuf.length).toBeGreaterThan(500);
      const parsed = await parseImportFile(`${mod}-template.xlsx`, xlsxBuf);
      expect(parsed).toHaveLength(1);
    }
  });

  it("handles real-world Excel quirks: banner title row, mailto hyperlinks, currency, serial dates, and N/A placeholders", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Export");
    ws.addRow(["GetWorld Clients Export 2026"]);
    ws.addRow(["First Name", "Last Name", "Email", "Budget", "Follow Up", "Notes"]);
    ws.addRow([
      "Zain",
      "Raza",
      { text: "zain@example.com", hyperlink: "mailto:zain@example.com" },
      "$1,250.556",
      "13/12/2026",
      "N/A",
    ]);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const rows = await parseImportFile("messy-clients.xlsx", buf);
    expect(rows).toHaveLength(1);
    expect(pickField(rows[0], ["firstName"])).toBe("Zain");
    expect(cleanEmail(pickField(rows[0], ["email"]))).toBe("zain@example.com");
    expect(cleanMoneyValue(pickField(rows[0], ["budget"]))).toBe("1250.56");
    expect(normalizeDate(pickField(rows[0], ["followUp"]))).toBe("2026-12-13");
    expect(pickField(rows[0], ["notes"])).toBe("");
  });

  it("normalizes dates, money, and enums safely", () => {
    expect(normalizeDate("2026-12-13T10:00:00Z")).toBe("2026-12-13");
    expect(normalizeDate("13/12/2026")).toBe("2026-12-13");
    expect(normalizeDate("46000")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(normalizeDate("N/A")).toBe("");
    expect(cleanMoneyValue("$4,500.500")).toBe("4500.5");
    expect(normalizeEnum("in progress", ["TODO", "IN_PROGRESS", "COMPLETED"] as const, "TODO")).toBe("IN_PROGRESS");
    expect(normalizeEnum("unknown", ["TODO", "IN_PROGRESS", "COMPLETED"] as const, "TODO")).toBe("TODO");
  });
});

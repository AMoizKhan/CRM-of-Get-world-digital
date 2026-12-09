import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatDate } from "@/lib/dates";
import { labelize } from "@/lib/format";
import { formatMoney, money } from "@/lib/money";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const LEFT = 48;
const RIGHT = 547;
const NAVY = rgb(0.067, 0.094, 0.173);
const BLUE = rgb(0.31, 0.275, 0.898);
const GREEN = rgb(0.063, 0.725, 0.506);
const WHITE = rgb(1, 1, 1);
const BAND = rgb(0.957, 0.965, 0.984);
const RULE = rgb(0.898, 0.918, 0.957);

type MoneyLike = { toString(): string } | string | number;

export type InvoiceDocument = {
  brand: string;
  companyName: string;
  website: string;
  email: string;
  phone: string;
  address: string;
  invoiceNotes: string;
  number: string;
  status: string;
  currency: string;
  issueDate: string;
  dueDate: string;
  notes: string;
  clientName: string;
  clientCompany: string;
  clientEmail: string;
  clientPhone: string;
  clientAddress: string;
  items: { description: string; quantity: string; unitPrice: string; amount: string }[];
  subtotal: string;
  discount: string;
  taxRate: string;
  taxAmount: string;
  total: string;
  amountPaid: string;
  balanceDue: string;
};

function plain(value: MoneyLike) {
  return money(value.toString()).toFixed(2);
}

export function toInvoiceDocument(input: {
  company: {
    companyName: string;
    website?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    invoiceNotes?: string | null;
  };
  client: {
    name: string;
    companyName?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
  };
  invoice: {
    number: string;
    status: string;
    currency: string;
    issueDate: Date | string;
    dueDate: Date | string;
    notes?: string | null;
    subtotal: MoneyLike;
    discount: MoneyLike;
    taxRate: MoneyLike;
    taxAmount: MoneyLike;
    total: MoneyLike;
    amountPaid: MoneyLike;
    balanceDue: MoneyLike;
    items: { description: string; quantity: MoneyLike; unitPrice: MoneyLike; amount: MoneyLike }[];
  };
}): InvoiceDocument {
  const currency = input.invoice.currency || "USD";
  const location = [input.client.city, input.client.country].filter(Boolean).join(", ");
  return {
    brand: "GetWorld Digital",
    companyName: input.company.companyName?.trim() || "GetWorld Digital",
    website: input.company.website?.trim() || "",
    email: input.company.email?.trim() || "",
    phone: input.company.phone?.trim() || "",
    address: input.company.address?.trim() || "",
    invoiceNotes: input.company.invoiceNotes?.trim() || "",
    number: input.invoice.number,
    status: labelize(input.invoice.status),
    currency,
    issueDate: formatDate(input.invoice.issueDate),
    dueDate: formatDate(input.invoice.dueDate),
    notes: input.invoice.notes?.trim() || "",
    clientName: input.client.name,
    clientCompany: input.client.companyName?.trim() || "",
    clientEmail: input.client.email?.trim() || "",
    clientPhone: input.client.phone?.trim() || "",
    clientAddress: [input.client.address?.trim(), location].filter(Boolean).join(", "),
    items: input.invoice.items.map((item) => ({
      description: item.description,
      quantity: plain(item.quantity),
      unitPrice: formatMoney(item.unitPrice, currency),
      amount: formatMoney(item.amount, currency),
    })),
    subtotal: formatMoney(input.invoice.subtotal, currency),
    discount: formatMoney(input.invoice.discount, currency),
    taxRate: `${plain(input.invoice.taxRate)}%`,
    taxAmount: formatMoney(input.invoice.taxAmount, currency),
    total: formatMoney(input.invoice.total, currency),
    amountPaid: formatMoney(input.invoice.amountPaid, currency),
    balanceDue: formatMoney(input.invoice.balanceDue, currency),
  };
}

export function invoiceTextSummary(document: InvoiceDocument) {
  const companyLines = [
    document.brand,
    document.companyName !== document.brand ? document.companyName : "",
    document.address,
    [document.email, document.phone, document.website].filter(Boolean).join(" · "),
  ].filter(Boolean);
  const billTo = [document.clientName, document.clientCompany, document.clientAddress, document.clientEmail, document.clientPhone].filter(Boolean);
  const lines = [
    ...companyLines,
    "",
    `Invoice ${document.number}`,
    `Status: ${document.status}`,
    `Issue date: ${document.issueDate}`,
    `Due date: ${document.dueDate}`,
    `Currency: ${document.currency}`,
    "",
    "Bill to",
    ...billTo,
    "",
    "Description | Qty | Unit price | Amount",
    ...document.items.map((item) => `${item.description} | ${item.quantity} | ${item.unitPrice} | ${item.amount}`),
    "",
    `Subtotal: ${document.subtotal}`,
    `Discount: ${document.discount}`,
    `Tax (${document.taxRate}): ${document.taxAmount}`,
    `Total: ${document.total}`,
    `Amount paid: ${document.amountPaid}`,
    `Balance due: ${document.balanceDue}`,
  ];
  if (document.notes) lines.push("", "Notes", document.notes);
  if (document.invoiceNotes) lines.push("", document.invoiceNotes);
  return lines.join("\n");
}

function pdfSafe(value: string) {
  return value
    .replaceAll("\u2014", "-")
    .replaceAll("\u2013", "-")
    .replaceAll("\u2018", "'")
    .replaceAll("\u2019", "'")
    .replaceAll("\u201C", '"')
    .replaceAll("\u201D", '"')
    .replace(/[^\x20-\x7E]/g, "");
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number) {
  const clean = pdfSafe(text).replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const lines: string[] = [];
  let current = "";
  const pieces: string[] = [];
  for (const word of clean.split(" ")) {
    if (font.widthOfTextAtSize(word, size) <= maxWidth) {
      pieces.push(word);
      continue;
    }
    let chunk = "";
    for (const char of word) {
      const next = chunk + char;
      if (font.widthOfTextAtSize(next, size) <= maxWidth) chunk = next;
      else {
        if (chunk) pieces.push(chunk);
        chunk = char;
      }
    }
    if (chunk) pieces.push(chunk);
  }
  for (const piece of pieces) {
    const next = current ? `${current} ${piece}` : piece;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) current = next;
    else {
      if (current) lines.push(current);
      current = piece;
    }
  }
  if (current) lines.push(current);
  return lines;
}

type Canvas = { doc: PDFDocument; page: PDFPage; font: PDFFont; bold: PDFFont; y: number; number: string };

function backdrop(page: PDFPage) {
  page.drawRectangle({ x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT, color: WHITE });
  page.drawRectangle({ x: 0, y: PAGE_HEIGHT - 8, width: PAGE_WIDTH, height: 8, color: BLUE });
  page.drawRectangle({ x: 0, y: PAGE_HEIGHT - 12, width: PAGE_WIDTH, height: 4, color: GREEN });
}

function openPage(canvas: Canvas, continued: boolean) {
  canvas.page = canvas.doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  backdrop(canvas.page);
  canvas.y = PAGE_HEIGHT - 42;
  if (!continued) return;
  canvas.page.drawText(pdfSafe(`Invoice ${canvas.number} continued`), {
    x: LEFT,
    y: canvas.y,
    size: 11,
    font: canvas.bold,
    color: NAVY,
  });
  canvas.y -= 24;
}

function ensure(canvas: Canvas, needed: number) {
  if (canvas.y - needed >= 58) return;
  openPage(canvas, true);
}

function text(canvas: Canvas, value: string, x: number, size: number, font: PDFFont) {
  const clean = pdfSafe(value);
  if (!clean) return;
  canvas.page.drawText(clean, { x, y: canvas.y, size, font, color: NAVY });
}

function paragraph(canvas: Canvas, value: string, x: number, size: number, font: PDFFont, width: number) {
  const lines = wrap(value, font, size, width);
  for (const line of lines) {
    ensure(canvas, 16);
    text(canvas, line, x, size, font);
    canvas.y -= size + 4;
  }
}

export async function renderInvoicePdf(document: InvoiceDocument) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const canvas: Canvas = { doc, page: doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]), font, bold, y: PAGE_HEIGHT - 42, number: document.number };
  backdrop(canvas.page);

  text(canvas, document.companyName, LEFT, 22, bold);
  canvas.y -= 28;
  if (document.companyName !== document.brand) {
    text(canvas, document.brand, LEFT, 11, font);
    canvas.y -= 16;
  }
  const contact = [document.address, [document.email, document.phone].filter(Boolean).join(" · "), document.website].filter(Boolean);
  for (const line of contact) {
    text(canvas, line, LEFT, 10, font);
    canvas.y -= 14;
  }

  const metaTop = PAGE_HEIGHT - 42;
  const meta = [
    ["INVOICE", document.number],
    ["Status", document.status],
    ["Issued", document.issueDate],
    ["Due", document.dueDate],
    ["Currency", document.currency],
  ] as const;
  meta.forEach((row, index) => {
    const y = metaTop - index * 16;
    const labelWidth = bold.widthOfTextAtSize(row[0], 10);
    canvas.page.drawText(pdfSafe(row[0]), { x: 360, y, size: 10, font: index === 0 ? bold : font, color: NAVY });
    canvas.page.drawText(pdfSafe(row[1]), { x: 360 + labelWidth + 10, y, size: 10, font: index === 0 ? bold : font, color: NAVY });
  });
  canvas.y = Math.min(canvas.y, metaTop - meta.length * 16) - 16;

  ensure(canvas, 78);
  text(canvas, "Bill to", LEFT, 10, bold);
  canvas.y -= 16;
  for (const line of [document.clientName, document.clientCompany, document.clientAddress, document.clientEmail, document.clientPhone].filter(Boolean)) {
    text(canvas, line, LEFT, 10, font);
    canvas.y -= 14;
  }
  canvas.y -= 12;

  const columns = [
    { label: "Description", x: LEFT, width: 250 },
    { label: "Qty", x: 310, width: 50 },
    { label: "Unit price", x: 370, width: 80 },
    { label: "Amount", x: 460, width: 87 },
  ];
  const drawHeader = () => {
    ensure(canvas, 28);
    canvas.page.drawRectangle({ x: LEFT - 6, y: canvas.y - 6, width: RIGHT - LEFT + 12, height: 20, color: BAND });
    for (const column of columns) {
      canvas.page.drawText(column.label, { x: column.x, y: canvas.y, size: 9, font: bold, color: NAVY });
    }
    canvas.y -= 22;
  };
  drawHeader();

  for (const item of document.items) {
    const description = wrap(item.description, font, 10, columns[0].width);
    const rowLines = description.length ? description : ["Item"];
    const rowHeight = rowLines.length * 14 + 8;
    if (canvas.y - rowHeight < 58) {
      openPage(canvas, true);
      drawHeader();
    }
    rowLines.forEach((line, index) => {
      canvas.page.drawText(pdfSafe(line), { x: LEFT, y: canvas.y, size: 10, font, color: NAVY });
      if (index === 0) {
        canvas.page.drawText(pdfSafe(item.quantity), { x: 310, y: canvas.y, size: 10, font, color: NAVY });
        const priceWidth = font.widthOfTextAtSize(pdfSafe(item.unitPrice), 10);
        const amountWidth = font.widthOfTextAtSize(pdfSafe(item.amount), 10);
        canvas.page.drawText(pdfSafe(item.unitPrice), { x: 450 - priceWidth, y: canvas.y, size: 10, font, color: NAVY });
        canvas.page.drawText(pdfSafe(item.amount), { x: RIGHT - amountWidth, y: canvas.y, size: 10, font, color: NAVY });
      }
      canvas.y -= 14;
    });
    canvas.page.drawLine({ start: { x: LEFT, y: canvas.y + 6 }, end: { x: RIGHT, y: canvas.y + 6 }, thickness: 0.4, color: RULE });
    canvas.y -= 8;
  }

  const totals = [
    ["Subtotal", document.subtotal],
    ["Discount", document.discount],
    [`Tax (${document.taxRate})`, document.taxAmount],
    ["Total", document.total],
    ["Amount paid", document.amountPaid],
    ["Balance due", document.balanceDue],
  ];
  ensure(canvas, totals.length * 18 + 12);
  canvas.y -= 8;
  totals.forEach((row, index) => {
    const strong = index >= 3;
    const used = strong ? bold : font;
    canvas.page.drawText(pdfSafe(row[0]), { x: 360, y: canvas.y, size: 10, font: used, color: NAVY });
    const width = used.widthOfTextAtSize(pdfSafe(row[1]), 10);
    canvas.page.drawText(pdfSafe(row[1]), { x: RIGHT - width, y: canvas.y, size: 10, font: used, color: NAVY });
    canvas.y -= 16;
  });

  if (document.notes) {
    canvas.y -= 8;
    ensure(canvas, 32);
    text(canvas, "Notes", LEFT, 10, bold);
    canvas.y -= 16;
    paragraph(canvas, document.notes, LEFT, 10, font, RIGHT - LEFT);
  }
  if (document.invoiceNotes) {
    canvas.y -= 8;
    paragraph(canvas, document.invoiceNotes, LEFT, 9, font, RIGHT - LEFT);
  }

  const pages = doc.getPages();
  pages.forEach((page, index) => {
    page.drawText(pdfSafe(document.brand), { x: LEFT, y: 32, size: 9, font, color: NAVY });
    const label = `Page ${index + 1} of ${pages.length}`;
    const width = font.widthOfTextAtSize(label, 9);
    page.drawText(label, { x: RIGHT - width, y: 32, size: 9, font, color: NAVY });
  });

  return doc.save();
}

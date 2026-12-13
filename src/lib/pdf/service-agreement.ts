import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const LEFT = 48;
const RIGHT = 547;
const CONTENT_WIDTH = RIGHT - LEFT;

const NAVY = rgb(0.067, 0.094, 0.173);
const INDIGO = rgb(0.31, 0.275, 0.898);
const EMERALD = rgb(0.063, 0.725, 0.506);
const SLATE_DARK = rgb(0.118, 0.161, 0.231);
const SLATE_MUTED = rgb(0.392, 0.455, 0.545);
const LIGHT_BG = rgb(0.957, 0.965, 0.984);
const RULE = rgb(0.898, 0.918, 0.957);
const WHITE = rgb(1, 1, 1);

export interface ServiceAgreementDocument {
  agreementNumber: string;
  effectiveDate: string;
  companyName: string;
  companyWebsite: string;
  companyEmail: string;
  companyPhone: string;
  companyAddress: string;
  clientName: string;
  clientCompany: string;
  clientEmail: string;
  clientPhone: string;
  clientAddress: string;
  projectTitle: string;
  projectCode: string;
  projectDescription: string;
  startDate: string;
  deadline: string;
  currency: string;
  totalAmount: string;
  paymentTerms: string;
  deliverables: string[];
  notes: string;
}

function sanitizePdfText(value: string): string {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "-")
    .replace(/[^\x20-\x7E\n]/g, " ")
    .replace(/\s+\n/g, "\n")
    .trim();
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = sanitizePdfText(text);
  if (!clean) return [];
  const paragraphs = clean.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export function buildServiceAgreementDocument(input: {
  company: {
    companyName: string;
    website?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    currency?: string | null;
    invoicePrefix?: string | null;
    invoiceNotes?: string | null;
  };
  client: {
    id: string;
    name: string;
    companyName?: string | null;
    email?: string | null;
    phone?: string | null;
    address?: string | null;
    city?: string | null;
    country?: string | null;
  };
  project?: {
    code?: string | null;
    name: string;
    description?: string | null;
    startDate?: Date | string | null;
    deadline?: Date | string | null;
    estimatedBudget?: { toString(): string } | string | number | null;
    finalAmount?: { toString(): string } | string | number | null;
    milestones?: { title: string; dueDate?: Date | string | null }[];
  } | null;
  invoice?: {
    number: string;
    currency?: string | null;
    total?: { toString(): string } | string | number | null;
    issueDate?: Date | string | null;
    dueDate?: Date | string | null;
    notes?: string | null;
    items?: { description: string; quantity?: { toString(): string } | string | number; amount?: { toString(): string } | string | number }[];
  } | null;
}): ServiceAgreementDocument {
  const prefix = (input.company.invoicePrefix || "GWD").toUpperCase();
  const suffix = input.invoice?.number || input.project?.code || input.client.id.slice(-6).toUpperCase();
  const currency = input.invoice?.currency || input.company.currency || "USD";
  const rawTotal =
    input.invoice?.total ?? input.project?.finalAmount ?? input.project?.estimatedBudget ?? null;
  const totalAmount = rawTotal ? formatMoney(rawTotal.toString(), currency) : "As mutually agreed in writing";

  const deliverables: string[] = [];
  if (input.invoice?.items?.length) {
    for (const item of input.invoice.items) {
      deliverables.push(
        item.amount
          ? `${item.description} (${formatMoney(item.amount.toString(), currency)})`
          : item.description,
      );
    }
  }
  if (input.project?.milestones?.length) {
    for (const m of input.project.milestones) {
      deliverables.push(m.dueDate ? `Milestone: ${m.title} (Target: ${formatDate(m.dueDate)})` : `Milestone: ${m.title}`);
    }
  }
  if (deliverables.length === 0) {
    deliverables.push(
      input.project
        ? `End-to-end delivery of ${input.project.name} according to approved specifications.`
        : "Digital strategy, design, development, and consulting services as outlined in the project scope.",
    );
  }

  const clientAddress = [input.client.address, input.client.city, input.client.country].filter(Boolean).join(", ");
  const dueText = input.invoice?.dueDate
    ? `Payment due by ${formatDate(input.invoice.dueDate)}.`
    : "50% upfront upon signing and 50% upon final delivery/milestone approval.";

  return {
    agreementNumber: `SA-${prefix}-${suffix}`,
    effectiveDate: formatDate(input.invoice?.issueDate || input.project?.startDate || new Date()),
    companyName: input.company.companyName || "GetWorld Digital",
    companyWebsite: input.company.website || "",
    companyEmail: input.company.email || "",
    companyPhone: input.company.phone || "",
    companyAddress: input.company.address || "",
    clientName: input.client.name,
    clientCompany: input.client.companyName || "",
    clientEmail: input.client.email || "",
    clientPhone: input.client.phone || "",
    clientAddress,
    projectTitle: input.project?.name || (input.invoice ? `Services under Invoice ${input.invoice.number}` : "Professional Services Engagement"),
    projectCode: input.project?.code || input.invoice?.number || "",
    projectDescription:
      input.project?.description ||
      "The Service Provider agrees to perform the digital, software, and consulting services described below with professional diligence and industry-standard quality.",
    startDate: input.project?.startDate ? formatDate(input.project.startDate) : formatDate(new Date()),
    deadline: input.project?.deadline ? formatDate(input.project.deadline) : input.invoice?.dueDate ? formatDate(input.invoice.dueDate) : "Per agreed schedule",
    currency,
    totalAmount,
    paymentTerms: dueText,
    deliverables,
    notes: input.invoice?.notes || input.company.invoiceNotes || "",
  };
}

export async function renderServiceAgreementPdf(docData: ServiceAgreementDocument): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Service Agreement ${docData.agreementNumber}`);
  pdf.setAuthor(docData.companyName);

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pages: PDFPage[] = [];
  let page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  pages.push(page);
  let y = PAGE_HEIGHT;

  const ensureSpace = (needed: number) => {
    if (y - needed < 64) {
      page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      pages.push(page);
      y = PAGE_HEIGHT - 52;
    }
  };

  // Top dark navy header band
  const headerHeight = 96;
  page.drawRectangle({ x: 0, y: PAGE_HEIGHT - headerHeight, width: PAGE_WIDTH, height: headerHeight, color: NAVY });
  page.drawRectangle({ x: 0, y: PAGE_HEIGHT - headerHeight - 4, width: PAGE_WIDTH * 0.65, height: 4, color: INDIGO });
  page.drawRectangle({ x: PAGE_WIDTH * 0.65, y: PAGE_HEIGHT - headerHeight - 4, width: PAGE_WIDTH * 0.35, height: 4, color: EMERALD });

  page.drawText(sanitizePdfText(docData.companyName.toUpperCase()), {
    x: LEFT,
    y: PAGE_HEIGHT - 38,
    size: 15,
    font: bold,
    color: WHITE,
  });

  const providerLine = [docData.companyWebsite, docData.companyEmail, docData.companyPhone].filter(Boolean).join("  |  ");
  if (providerLine) {
    page.drawText(sanitizePdfText(providerLine), {
      x: LEFT,
      y: PAGE_HEIGHT - 56,
      size: 8.5,
      font: regular,
      color: rgb(0.78, 0.83, 0.91),
    });
  }
  if (docData.companyAddress) {
    page.drawText(sanitizePdfText(docData.companyAddress), {
      x: LEFT,
      y: PAGE_HEIGHT - 70,
      size: 8.5,
      font: regular,
      color: rgb(0.7, 0.76, 0.86),
    });
  }

  const titleText = "MASTER SERVICE AGREEMENT";
  const titleWidth = bold.widthOfTextAtSize(titleText, 13);
  page.drawText(titleText, {
    x: RIGHT - titleWidth,
    y: PAGE_HEIGHT - 38,
    size: 13,
    font: bold,
    color: WHITE,
  });

  const refText = `Ref: ${sanitizePdfText(docData.agreementNumber)}`;
  page.drawText(refText, {
    x: RIGHT - regular.widthOfTextAtSize(refText, 9),
    y: PAGE_HEIGHT - 56,
    size: 9,
    font: regular,
    color: rgb(0.82, 0.87, 0.95),
  });

  const dateText = `Effective Date: ${sanitizePdfText(docData.effectiveDate)}`;
  page.drawText(dateText, {
    x: RIGHT - regular.widthOfTextAtSize(dateText, 9),
    y: PAGE_HEIGHT - 70,
    size: 9,
    font: regular,
    color: rgb(0.82, 0.87, 0.95),
  });

  y = PAGE_HEIGHT - headerHeight - 28;

  // Parties two-column card
  const boxHeight = 96;
  const colGap = 16;
  const colW = (CONTENT_WIDTH - colGap) / 2;

  page.drawRectangle({ x: LEFT, y: y - boxHeight, width: colW, height: boxHeight, color: LIGHT_BG, borderColor: RULE, borderWidth: 1 });
  page.drawRectangle({ x: LEFT + colW + colGap, y: y - boxHeight, width: colW, height: boxHeight, color: LIGHT_BG, borderColor: RULE, borderWidth: 1 });

  page.drawText("SERVICE PROVIDER", { x: LEFT + 12, y: y - 18, size: 8, font: bold, color: INDIGO });
  page.drawText(sanitizePdfText(docData.companyName), { x: LEFT + 12, y: y - 34, size: 10.5, font: bold, color: SLATE_DARK });
  const providerDetails = [docData.companyEmail, docData.companyPhone, docData.companyAddress].filter(Boolean);
  providerDetails.slice(0, 3).forEach((line, idx) => {
    page.drawText(sanitizePdfText(line).slice(0, 44), {
      x: LEFT + 12,
      y: y - 50 - idx * 13,
      size: 8.5,
      font: regular,
      color: SLATE_MUTED,
    });
  });

  const rightBoxX = LEFT + colW + colGap;
  page.drawText("CLIENT", { x: rightBoxX + 12, y: y - 18, size: 8, font: bold, color: EMERALD });
  page.drawText(sanitizePdfText(docData.clientName), { x: rightBoxX + 12, y: y - 34, size: 10.5, font: bold, color: SLATE_DARK });
  const clientDetails = [docData.clientCompany, docData.clientEmail, docData.clientPhone, docData.clientAddress].filter(Boolean);
  clientDetails.slice(0, 3).forEach((line, idx) => {
    page.drawText(sanitizePdfText(line).slice(0, 44), {
      x: rightBoxX + 12,
      y: y - 50 - idx * 13,
      size: 8.5,
      font: regular,
      color: SLATE_MUTED,
    });
  });

  y -= boxHeight + 22;

  // Commercial Summary strip
  const summaryH = 54;
  page.drawRectangle({ x: LEFT, y: y - summaryH, width: CONTENT_WIDTH, height: summaryH, color: WHITE, borderColor: RULE, borderWidth: 1 });
  const cols = [
    { label: "ENGAGEMENT", value: sanitizePdfText(docData.projectTitle).slice(0, 28) },
    { label: "START DATE", value: sanitizePdfText(docData.startDate) },
    { label: "TARGET DELIVERY", value: sanitizePdfText(docData.deadline) },
    { label: "AGREED FEE", value: sanitizePdfText(docData.totalAmount) },
  ];
  const cellW = CONTENT_WIDTH / cols.length;
  cols.forEach((col, i) => {
    const cx = LEFT + i * cellW + 10;
    page.drawText(col.label, { x: cx, y: y - 18, size: 7.5, font: bold, color: SLATE_MUTED });
    page.drawText(col.value, { x: cx, y: y - 36, size: 9.5, font: bold, color: i === 3 ? INDIGO : SLATE_DARK });
  });

  y -= summaryH + 22;

  const drawSectionHeading = (title: string) => {
    ensureSpace(44);
    page.drawText(title, { x: LEFT, y, size: 11, font: bold, color: NAVY });
    page.drawLine({ start: { x: LEFT, y: y - 5 }, end: { x: RIGHT, y: y - 5 }, thickness: 1, color: RULE });
    y -= 20;
  };

  const drawParagraph = (text: string, size = 9.2, indent = 0) => {
    const lines = wrapText(text, regular, size, CONTENT_WIDTH - indent);
    for (const line of lines) {
      ensureSpace(16);
      page.drawText(line, { x: LEFT + indent, y, size, font: regular, color: SLATE_DARK });
      y -= 13.5;
    }
    y -= 5;
  };

  // Section 1: Scope & Deliverables
  drawSectionHeading("1. Scope of Services & Deliverables");
  drawParagraph(docData.projectDescription);
  for (const item of docData.deliverables) {
    const lines = wrapText(`- ${item}`, regular, 9.2, CONTENT_WIDTH - 10);
    for (const line of lines) {
      ensureSpace(16);
      page.drawText(line, { x: LEFT + 8, y, size: 9.2, font: regular, color: SLATE_DARK });
      y -= 13.5;
    }
  }
  y -= 8;

  // Section 2-6: Standard Professional Clauses
  const clauses: [string, string][] = [
    [
      "2. Commercial Fees & Payment Schedule",
      `Total agreed consideration for the services under this Agreement is ${docData.totalAmount}. ${docData.paymentTerms} All fees are exclusive of applicable third-party hosting, domain, or licensing fees unless explicitly itemized above.`,
    ],
    [
      "3. Timeline, Client Cooperation & Revisions",
      "The Service Provider will use commercially reasonable efforts to meet all target delivery dates. Timely delivery depends on prompt Client feedback, content, and approvals. Reasonable revisions within the original scope are included; material scope additions will be quoted separately via a written change request.",
    ],
    [
      "4. Intellectual Property Rights",
      "Upon receipt of full and final payment, all custom deliverables created specifically for the Client under this Agreement shall become the Client's property. Pre-existing libraries, frameworks, and general methodologies of the Service Provider remain the property of the Service Provider, with a perpetual license granted to the Client for use within the deliverables.",
    ],
    [
      "5. Confidentiality",
      "Both parties agree to keep all non-public business, technical, financial, and credential information strictly confidential and to use such information solely for performing obligations under this Agreement.",
    ],
    [
      "6. Term, Termination & Liability",
      "Either party may terminate this Agreement with 14 days' written notice if the other party materially breaches its obligations and fails to cure within 7 days. Upon termination, the Client shall pay for all completed milestones and work performed to date. Neither party shall be liable for indirect or consequential damages.",
    ],
  ];

  for (const [heading, body] of clauses) {
    drawSectionHeading(heading);
    drawParagraph(body);
  }

  if (docData.notes) {
    drawSectionHeading("7. Additional Notes");
    drawParagraph(docData.notes);
  }

  // Signature block
  ensureSpace(130);
  y -= 6;
  page.drawText("IN WITNESS WHEREOF, the parties have executed this Service Agreement as of the Effective Date.", {
    x: LEFT,
    y,
    size: 9,
    font: bold,
    color: SLATE_DARK,
  });
  y -= 24;

  const sigW = (CONTENT_WIDTH - 28) / 2;
  const sigBoxH = 88;

  const drawSigBox = (x: number, role: string, partyName: string) => {
    page.drawRectangle({ x, y: y - sigBoxH, width: sigW, height: sigBoxH, color: LIGHT_BG, borderColor: RULE, borderWidth: 1 });
    page.drawText(role, { x: x + 12, y: y - 16, size: 8, font: bold, color: INDIGO });
    page.drawText(sanitizePdfText(partyName), { x: x + 12, y: y - 30, size: 9.5, font: bold, color: SLATE_DARK });
    page.drawLine({ start: { x: x + 12, y: y - 58 }, end: { x: x + sigW - 12, y: y - 58 }, thickness: 0.8, color: SLATE_MUTED });
    page.drawText("Authorized Signature & Date", { x: x + 12, y: y - 72, size: 8, font: regular, color: SLATE_MUTED });
  };

  drawSigBox(LEFT, "FOR SERVICE PROVIDER", docData.companyName);
  drawSigBox(LEFT + sigW + 28, "FOR CLIENT", docData.clientCompany || docData.clientName);

  // Page footers
  pages.forEach((p, idx) => {
    p.drawLine({ start: { x: LEFT, y: 40 }, end: { x: RIGHT, y: 40 }, thickness: 0.6, color: RULE });
    p.drawText(`${sanitizePdfText(docData.companyName)}  |  ${sanitizePdfText(docData.agreementNumber)}`, {
      x: LEFT,
      y: 26,
      size: 8,
      font: regular,
      color: SLATE_MUTED,
    });
    const pageLabel = `Page ${idx + 1} of ${pages.length}`;
    p.drawText(pageLabel, {
      x: RIGHT - regular.widthOfTextAtSize(pageLabel, 8),
      y: 26,
      size: 8,
      font: regular,
      color: SLATE_MUTED,
    });
  });

  return pdf.save();
}

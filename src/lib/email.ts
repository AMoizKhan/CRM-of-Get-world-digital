import "server-only";
import { readFile } from "fs/promises";
import path from "path";
import nodemailer from "nodemailer";

export const BRAND_LOGO_CID = "gwd-logo";

export interface EmailAccountStatus {
  configured: boolean;
  host: string | null;
  port: number;
  from: string;
  userMasked: string | null;
}

export interface MailAttachment {
  filename: string;
  content: Uint8Array | Buffer;
  cid?: string;
  contentType?: string;
  contentDisposition?: "inline" | "attachment";
}

function maskEmail(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const [local, domain] = trimmed.split("@");
  if (!domain) return trimmed.length > 4 ? `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}` : "***";
  const prefix = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1);
  return `${prefix}***@${domain}`;
}

export function getEmailAccountStatus(): EmailAccountStatus {
  const host = process.env.SMTP_HOST?.trim() || null;
  const port = Number(process.env.SMTP_PORT || 587);
  const from = process.env.SMTP_FROM?.trim() || "GetWorld Digital <info@getworlddigital.com>";
  const user = process.env.SMTP_USER?.trim();
  return {
    configured: Boolean(host),
    host,
    port: Number.isFinite(port) ? port : 587,
    from,
    userMasked: maskEmail(user),
  };
}

let cachedLogoBuffer: Buffer | null | undefined;

export async function loadBrandLogoAttachment(): Promise<MailAttachment | null> {
  if (cachedLogoBuffer === undefined) {
    try {
      const logoPath = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "logo.png");
      cachedLogoBuffer = await readFile(/*turbopackIgnore: true*/ logoPath);
    } catch {
      cachedLogoBuffer = null;
    }
  }
  if (!cachedLogoBuffer) return null;
  return {
    filename: "getworld-digital-logo.png",
    content: cachedLogoBuffer,
    cid: BRAND_LOGO_CID,
    contentType: "image/png",
    contentDisposition: "inline",
  };
}

export async function sendMail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachment?: { filename: string; content: Uint8Array };
  attachments?: MailAttachment[];
}): Promise<{ sent: true; messageId: string } | { sent: false; reason: string }> {
  if (!process.env.SMTP_HOST?.trim()) {
    return {
      sent: false as const,
      reason: "Authorized email account is not configured. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM in environment variables.",
    };
  }

  const port = Number(process.env.SMTP_PORT || 587);
  const smtpPassword = (process.env.SMTP_PASSWORD || "").replace(/\\\$/g, "$");
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST.trim(),
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER.trim(), pass: smtpPassword }
      : undefined,
  });

  const combinedAttachments = [
    ...(input.attachments || []).map((att) => ({
      filename: att.filename,
      content: Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content),
      cid: att.cid,
      contentType: att.contentType,
      contentDisposition: att.contentDisposition,
    })),
    ...(input.attachment
      ? [{ filename: input.attachment.filename, content: Buffer.from(input.attachment.content) }]
      : []),
  ];

  const info = await transporter.sendMail({
    from: process.env.SMTP_FROM?.trim() || "GetWorld Digital <info@getworlddigital.com>",
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html,
    replyTo: input.replyTo,
    headers: input.headers,
    attachments: combinedAttachments.length > 0 ? combinedAttachments : undefined,
  });

  return { sent: true as const, messageId: String(info.messageId || "") };
}

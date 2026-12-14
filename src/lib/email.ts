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

export interface SmtpVerificationResult {
  ok: boolean;
  host: string | null;
  port: number;
  from: string;
  userMasked: string | null;
  latencyMs: number;
  message: string;
  error?: string;
}

export interface MailAttachment {
  filename: string;
  content: Uint8Array | Buffer;
  cid?: string;
  contentType?: string;
  contentDisposition?: "inline" | "attachment";
}

export type SendMailResult =
  | {
      sent: true;
      messageId: string;
      response?: string;
      accepted?: string[];
      rejected?: string[];
    }
  | { sent: false; reason: string };

function maskEmail(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const [local, domain] = trimmed.split("@");
  if (!domain) return trimmed.length > 4 ? `${trimmed.slice(0, 2)}***${trimmed.slice(-2)}` : "***";
  const prefix = local.length > 2 ? local.slice(0, 2) : local.slice(0, 1);
  return `${prefix}***@${domain}`;
}

function resolveSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim() || "";
  const rawPort = Number(process.env.SMTP_PORT || 587);
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 587;
  const user = process.env.SMTP_USER?.trim() || "";
  const pass = (process.env.SMTP_PASSWORD || "").replace(/\\\$/g, "$");
  const from = process.env.SMTP_FROM?.trim() || "GetWorld Digital <info@getworlddigital.com>";
  return { host, port, user, pass, from };
}

function createSmtpTransporter() {
  const cfg = resolveSmtpConfig();
  if (!cfg.host) return null;
  return {
    cfg,
    transporter: nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
      connectionTimeout: 12_000,
      greetingTimeout: 12_000,
      socketTimeout: 20_000,
    }),
  };
}

export function getEmailAccountStatus(): EmailAccountStatus {
  const cfg = resolveSmtpConfig();
  return {
    configured: Boolean(cfg.host),
    host: cfg.host || null,
    port: cfg.port,
    from: cfg.from,
    userMasked: maskEmail(cfg.user || undefined),
  };
}

export async function verifySmtpConnection(): Promise<SmtpVerificationResult> {
  const status = getEmailAccountStatus();
  const startedAt = Date.now();
  const created = createSmtpTransporter();
  if (!created) {
    return {
      ok: false,
      host: null,
      port: status.port,
      from: status.from,
      userMasked: status.userMasked,
      latencyMs: Date.now() - startedAt,
      message: "SMTP host is not configured.",
      error: "Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM in server environment variables.",
    };
  }

  try {
    await created.transporter.verify();
    created.transporter.close();
    const latencyMs = Date.now() - startedAt;
    return {
      ok: true,
      host: status.host,
      port: status.port,
      from: status.from,
      userMasked: status.userMasked,
      latencyMs,
      message: `Connected to ${status.host}:${status.port} (${latencyMs}ms).`,
    };
  } catch (err) {
    created.transporter.close();
    const rawMsg = err instanceof Error ? err.message : String(err);
    const sanitized = created.cfg.pass
      ? rawMsg.split(created.cfg.pass).join("[REDACTED]")
      : rawMsg;
    return {
      ok: false,
      host: status.host,
      port: status.port,
      from: status.from,
      userMasked: status.userMasked,
      latencyMs: Date.now() - startedAt,
      message: "SMTP authentication or connection failed.",
      error: sanitized,
    };
  }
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
}): Promise<SendMailResult> {
  const created = createSmtpTransporter();
  if (!created) {
    return {
      sent: false as const,
      reason:
        "Authorized email account is not configured. Add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, and SMTP_FROM in environment variables.",
    };
  }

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

  try {
    const info = await created.transporter.sendMail({
      from: created.cfg.from,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
      replyTo: input.replyTo,
      headers: input.headers,
      attachments: combinedAttachments.length > 0 ? combinedAttachments : undefined,
    });

    const accepted = Array.isArray(info.accepted) ? info.accepted.map(String) : [];
    const rejected = Array.isArray(info.rejected) ? info.rejected.map(String) : [];
    const response = typeof info.response === "string" ? info.response : undefined;

    if (rejected.length > 0 && accepted.length === 0) {
      return {
        sent: false as const,
        reason: `SMTP server rejected recipient (${rejected.join(", ")}). ${response || ""}`.trim(),
      };
    }

    return {
      sent: true as const,
      messageId: String(info.messageId || ""),
      response,
      accepted,
      rejected,
    };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const sanitized = created.cfg.pass
      ? rawMsg.split(created.cfg.pass).join("[REDACTED]")
      : rawMsg;
    return { sent: false as const, reason: sanitized };
  } finally {
    created.transporter.close();
  }
}

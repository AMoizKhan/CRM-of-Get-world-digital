import "server-only";
import nodemailer from "nodemailer";

export async function sendMail(input: { to: string; subject: string; text: string; attachment?: { filename: string; content: Uint8Array } }) {
  if (!process.env.SMTP_HOST) {
    return { sent: false as const, reason: "Email is not configured. Add SMTP settings to send messages." };
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_PORT === "465",
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
      : undefined,
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || "GetWorld Digital <noreply@getworld.digital>",
    to: input.to,
    subject: input.subject,
    text: input.text,
    attachments: input.attachment
      ? [{ filename: input.attachment.filename, content: Buffer.from(input.attachment.content) }]
      : undefined,
  });
  return { sent: true as const };
}

import "server-only";
import { BRAND_LOGO_CID, loadBrandLogoAttachment, sendMail } from "@/lib/email";
import {
  DEFAULT_EMAIL_BRANDING,
  buildOutreachPlainText,
  type EmailBrandSignature,
} from "@/lib/outreach/template";
import { db } from "@/lib/db";

async function loadCompanyBrand(): Promise<EmailBrandSignature> {
  const company = await db.companySetting.findUnique({
    where: { id: "default" },
    select: { companyName: true, email: true, phone: true, website: true, address: true },
  });
  return {
    companyName: company?.companyName?.trim() || DEFAULT_EMAIL_BRANDING.companyName,
    email: company?.email?.trim() || DEFAULT_EMAIL_BRANDING.email,
    phone: company?.phone?.trim() || DEFAULT_EMAIL_BRANDING.phone,
    website: company?.website?.trim() || DEFAULT_EMAIL_BRANDING.website,
    address: company?.address?.trim() || DEFAULT_EMAIL_BRANDING.address,
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function resolveAppOriginFromHeaders(headerStore: { get(name: string): string | null }): string {
  const originHeader = headerStore.get("origin")?.trim();
  if (originHeader && /^https?:\/\//i.test(originHeader)) {
    return originHeader.replace(/\/+$/, "");
  }

  const forwardedHost = headerStore.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || headerStore.get("host")?.trim();
  if (host) {
    const proto =
      headerStore.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      (host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https");
    return `${proto}://${host}`.replace(/\/+$/, "");
  }

  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl.replace(/\/+$/, "");

  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) return `https://${vercelUrl.replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`;

  return "http://localhost:3000";
}

export function resolveAppOrigin(requestOrigin?: string | null): string {
  if (requestOrigin?.trim() && /^https?:\/\//i.test(requestOrigin.trim())) {
    return requestOrigin.trim().replace(/\/+$/, "");
  }
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && /^https?:\/\//i.test(envUrl)) return envUrl.replace(/\/+$/, "");
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) return `https://${vercelUrl.replace(/^https?:\/\//i, "").replace(/\/+$/, "")}`;
  return "http://localhost:3000";
}

function buildBrandedActionEmailHtml(params: {
  branding: EmailBrandSignature;
  heading: string;
  greeting: string;
  paragraphs: string[];
  details?: Array<{ label: string; value: string }>;
  ctaLabel?: string;
  ctaUrl?: string;
  footnote?: string;
}): string {
  const b = params.branding;
  const websiteHref = /^https?:\/\//i.test(b.website) ? b.website : `https://${b.website}`;
  const websiteLabel = b.website.replace(/^https?:\/\//i, "");
  const phoneHref = `tel:${b.phone.replace(/[^+\d]/g, "")}`;

  const logoCell = b.logoCid
    ? `<td style="width:52px;vertical-align:middle;padding-right:12px;">
         <img src="cid:${escapeHtml(b.logoCid)}" alt="${escapeHtml(b.companyName)}" width="44" height="38" style="display:block;border:0;outline:none;object-fit:contain;" />
       </td>`
    : "";

  const bodyHtml = params.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 14px 0;font-size:14.5px;line-height:1.68;color:#334155;">${escapeHtml(p)}</p>`,
    )
    .join("");

  const detailsHtml =
    params.details && params.details.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
           <tr><td style="padding:14px 18px;">
             ${params.details
               .map(
                 (d) =>
                   `<div style="font-size:13.5px;line-height:1.75;color:#1e293b;"><strong style="color:#0f172a;">${escapeHtml(d.label)}:</strong> ${escapeHtml(d.value)}</div>`,
               )
               .join("")}
           </td></tr>
         </table>`
      : "";

  const ctaHtml =
    params.ctaLabel && params.ctaUrl
      ? `<div style="margin:24px 0 18px 0;text-align:center;">
           <a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background-color:#4f46e5;color:#ffffff;font-size:14px;font-weight:600;text-decoration:none;padding:12px 28px;border-radius:10px;">
             ${escapeHtml(params.ctaLabel)}
           </a>
         </div>
         <p style="margin:0 0 16px 0;font-size:12px;line-height:1.6;color:#64748b;word-break:break-all;">
           Or copy and paste this link into your browser:<br/>
           <a href="${escapeHtml(params.ctaUrl)}" style="color:#4f46e5;text-decoration:underline;">${escapeHtml(params.ctaUrl)}</a>
         </p>`
      : "";

  const footnoteHtml = params.footnote
    ? `<p style="margin:8px 0 0 0;font-size:12px;line-height:1.6;color:#64748b;">${escapeHtml(params.footnote)}</p>`
    : "";

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background-color:#f4f6fb;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f6fb;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#10172b;background-image:linear-gradient(135deg,#141c34 0%,#0f172a 100%);padding:20px 26px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  ${logoCell}
                  <td style="vertical-align:middle;">
                    <div style="font-size:17px;font-weight:700;color:#ffffff;">${escapeHtml(b.companyName)}</div>
                    <div style="font-size:12px;color:#94a3b8;margin-top:2px;">CRM Account Security &amp; Access</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="height:4px;background-color:#4f46e5;background-image:linear-gradient(90deg,#4f46e5 0%,#2563eb 55%,#10b981 100%);font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px 26px 22px 26px;">
              <h1 style="margin:0 0 12px 0;font-size:19px;font-weight:700;color:#0f172a;">${escapeHtml(params.heading)}</h1>
              <p style="margin:0 0 14px 0;font-size:14.5px;color:#1e293b;">${escapeHtml(params.greeting)}</p>
              ${bodyHtml}
              ${detailsHtml}
              ${ctaHtml}
              ${footnoteHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 26px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.65;color:#475569;">
              <strong style="color:#0f172a;">${escapeHtml(b.companyName)}</strong><br/>
              Email: <a href="mailto:${escapeHtml(b.email)}" style="color:#4f46e5;text-decoration:none;">${escapeHtml(b.email)}</a> ·
              Phone: <a href="${escapeHtml(phoneHref)}" style="color:#334155;text-decoration:none;">${escapeHtml(b.phone)}</a><br/>
              Website: <a href="${escapeHtml(websiteHref)}" style="color:#4f46e5;text-decoration:none;">${escapeHtml(websiteLabel)}</a> · ${escapeHtml(b.address)}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendPasswordResetEmail(input: {
  toEmail: string;
  name: string;
  resetLink: string;
}) {
  const [branding, logoAttachment] = await Promise.all([
    loadCompanyBrand(),
    loadBrandLogoAttachment(),
  ]);
  const fullBranding: EmailBrandSignature = {
    ...branding,
    logoCid: logoAttachment ? BRAND_LOGO_CID : null,
  };

  const subject = `Reset your ${branding.companyName} CRM password`;
  const plain = `Hi ${input.name},

We received a request to reset your ${branding.companyName} CRM password.

Use the link below within 1 hour to choose a new password:
${input.resetLink}

If you did not request this password reset, you can safely ignore this email.`;

  const html = buildBrandedActionEmailHtml({
    branding: fullBranding,
    heading: "Reset your password",
    greeting: `Hi ${input.name},`,
    paragraphs: [
      `We received a request to reset your ${branding.companyName} CRM password.`,
      "Click the button below within 1 hour to create a new password. This link can only be used once.",
    ],
    ctaLabel: "Reset My Password",
    ctaUrl: input.resetLink,
    footnote: "If you did not request a password reset, you can safely ignore this email.",
  });

  return sendMail({
    to: input.toEmail,
    subject,
    text: buildOutreachPlainText(plain, fullBranding),
    html,
    replyTo: branding.email,
    attachments: logoAttachment ? [logoAttachment] : undefined,
  });
}

export async function sendNewUserCredentialEmail(input: {
  toEmail: string;
  name: string;
  roleName: string;
  mode: "manual" | "invite";
  password?: string;
  setupLink?: string;
  loginUrl: string;
}) {
  const [branding, logoAttachment] = await Promise.all([
    loadCompanyBrand(),
    loadBrandLogoAttachment(),
  ]);

  const roleLabel = input.roleName.replaceAll("_", " ");
  const fullBranding: EmailBrandSignature = {
    ...branding,
    logoCid: logoAttachment ? BRAND_LOGO_CID : null,
  };

  if (input.mode === "invite" && input.setupLink) {
    const subject = `Set up your ${branding.companyName} CRM account`;
    const plain = `Hi ${input.name},

Your ${branding.companyName} CRM account has been created with the role: ${roleLabel}.

To activate your account and create your own password, open the link below (valid for 72 hours):
${input.setupLink}

Login URL: ${input.loginUrl}
Login Email: ${input.toEmail}`;

    const html = buildBrandedActionEmailHtml({
      branding: fullBranding,
      heading: "Welcome! Create your CRM password",
      greeting: `Hi ${input.name},`,
      paragraphs: [
        `Your ${branding.companyName} CRM account has been created. Click the button below to set your own password and sign in.`,
      ],
      details: [
        { label: "Login Email", value: input.toEmail },
        { label: "Assigned Role", value: roleLabel },
        { label: "Portal URL", value: input.loginUrl },
      ],
      ctaLabel: "Create My Password",
      ctaUrl: input.setupLink,
      footnote: "This setup link is valid for 72 hours and can be used once.",
    });

    return sendMail({
      to: input.toEmail,
      subject,
      text: buildOutreachPlainText(plain, fullBranding),
      html,
      replyTo: branding.email,
      attachments: logoAttachment ? [logoAttachment] : undefined,
    });
  }

  const subject = `Your ${branding.companyName} CRM login details`;
  const plain = `Hi ${input.name},

Welcome to ${branding.companyName} CRM! Your account is ready to use.

Login URL: ${input.loginUrl}
Email: ${input.toEmail}
Password: ${input.password || "(set by administrator)"}
Role: ${roleLabel}`;

  const html = buildBrandedActionEmailHtml({
    branding: fullBranding,
    heading: "Your CRM account is ready",
    greeting: `Hi ${input.name},`,
    paragraphs: [
      `Welcome to ${branding.companyName} CRM! Use the login credentials below to sign in to your workspace.`,
    ],
    details: [
      { label: "Portal URL", value: input.loginUrl },
      { label: "Email", value: input.toEmail },
      { label: "Password", value: input.password || "(set by administrator)" },
      { label: "Role", value: roleLabel },
    ],
    ctaLabel: "Sign In to CRM",
    ctaUrl: input.loginUrl,
    footnote: "You can update your password anytime from Settings after signing in.",
  });

  return sendMail({
    to: input.toEmail,
    subject,
    text: buildOutreachPlainText(plain, fullBranding),
    html,
    replyTo: branding.email,
    attachments: logoAttachment ? [logoAttachment] : undefined,
  });
}

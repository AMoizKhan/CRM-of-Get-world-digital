import { createHmac, timingSafeEqual } from "crypto";

export const OUTREACH_PLACEHOLDERS = [
  { token: "{{client_name}}", label: "Name" },
  { token: "{{lead_name}}", label: "Lead Name" },
  { token: "{{company_name}}", label: "Company Name" },
  { token: "{{email}}", label: "Email" },
  { token: "{{phone}}", label: "Phone" },
  { token: "{{city}}", label: "City" },
  { token: "{{country}}", label: "Country" },
  { token: "{{sender_name}}", label: "Sender Name" },
  { token: "{{company_brand}}", label: "Your Company" },
] as const;

export interface EmailBrandSignature {
  companyName: string;
  email: string;
  phone: string;
  website: string;
  address: string;
  unsubscribeUrl?: string | null;
  logoCid?: string | null;
}

export const DEFAULT_EMAIL_BRANDING: EmailBrandSignature = {
  companyName: "GetWorld Digital",
  email: "info@getworlddigital.com",
  phone: "+1 713 659 9748",
  website: "https://www.getworlddigital.com",
  address: "30 N Gould St, Sheridan, WY 82801, USA",
};

export const DEFAULT_DAILY_SUBJECT = "Quick introduction from {{company_brand}} for {{company_name}}";
export const DEFAULT_DAILY_BODY = `Hi {{client_name}},

I hope you and the team at {{company_name}} are having a great week.

We help growing businesses streamline digital delivery, design, and web operations, and I would love to share a few tailored ideas for {{company_name}}.

Would you be open to a brief 15-minute chat this week? Simply reply to this email and let me know what works best.

Best regards,
{{sender_name}}
{{company_brand}}`;

export const DEFAULT_FOLLOWUP_SUBJECT = "Following up on my note for {{company_name}}";
export const DEFAULT_FOLLOWUP_BODY = `Hi {{client_name}},

Just wanted to follow up on my earlier email regarding {{company_name}}.

If now isn't the right time, no worries at all — feel free to let me know, or reply if you'd like us to send over a quick proposal.

Warm regards,
{{sender_name}}
{{company_brand}}`;

export const DEFAULT_FOLLOWUP_2_SUBJECT = "Quick ideas to help {{company_name}} grow faster";
export const DEFAULT_FOLLOWUP_2_BODY = `Hi {{client_name}},

I wanted to circle back briefly in case my previous note got buried in your inbox.

Teams like {{company_name}} often work with {{company_brand}} to modernize their website, improve conversion rates, and scale digital campaigns without adding internal overhead.

Would you like me to share 2–3 specific recommendations tailored to {{company_name}}?

Best regards,
{{sender_name}}
{{company_brand}}`;

export const DEFAULT_FOLLOWUP_3_SUBJECT = "Should I close the loop for {{company_name}}?";
export const DEFAULT_FOLLOWUP_3_BODY = `Hi {{client_name}},

I haven't heard back, so I'll assume digital growth initiatives aren't a top priority for {{company_name}} right now — and I'll close the loop after this note so I don't clutter your inbox.

If anything changes down the road, simply reply to this email anytime and we'll be glad to help.

Wishing you and {{company_name}} continued success,
{{sender_name}}
{{company_brand}}`;

export interface OutreachTemplateContext {
  clientName: string;
  companyName?: string | null;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  country?: string | null;
  senderName?: string | null;
  companyBrand?: string | null;
  unsubscribeUrl?: string | null;
}

export function renderOutreachTemplate(template: string, ctx: OutreachTemplateContext): string {
  const companyName = ctx.companyName?.trim() || ctx.clientName.trim() || "your team";
  const map: Record<string, string> = {
    client_name: ctx.clientName.trim() || "there",
    lead_name: ctx.clientName.trim() || "there",
    company_name: companyName,
    email: ctx.email?.trim() || "",
    phone: ctx.phone?.trim() || "",
    city: ctx.city?.trim() || "",
    country: ctx.country?.trim() || "",
    sender_name: ctx.senderName?.trim() || "GetWorld Digital Team",
    company_brand: ctx.companyBrand?.trim() || DEFAULT_EMAIL_BRANDING.companyName,
    unsubscribe_url: ctx.unsubscribeUrl?.trim() || "",
  };

  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_full, rawKey: string) => {
    const key = rawKey.toLowerCase();
    return key in map ? map[key] : "";
  });
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function resolveBranding(input?: string | null | Partial<EmailBrandSignature>): EmailBrandSignature {
  if (typeof input === "string") {
    return { ...DEFAULT_EMAIL_BRANDING, unsubscribeUrl: input };
  }
  return {
    companyName: input?.companyName?.trim() || DEFAULT_EMAIL_BRANDING.companyName,
    email: input?.email?.trim() || DEFAULT_EMAIL_BRANDING.email,
    phone: input?.phone?.trim() || DEFAULT_EMAIL_BRANDING.phone,
    website: input?.website?.trim() || DEFAULT_EMAIL_BRANDING.website,
    address: input?.address?.trim() || DEFAULT_EMAIL_BRANDING.address,
    unsubscribeUrl: input?.unsubscribeUrl ?? null,
    logoCid: input?.logoCid ?? null,
  };
}

export function buildOutreachPlainText(
  plainBody: string,
  brandingInput?: string | null | Partial<EmailBrandSignature>,
): string {
  const b = resolveBranding(brandingInput);
  const lines = [
    plainBody.trim(),
    "",
    "----------------------------------------",
    b.companyName,
    `Email: ${b.email}`,
    `Phone: ${b.phone}`,
    `Website: ${b.website}`,
    `Address: ${b.address}`,
  ];
  if (b.unsubscribeUrl) {
    lines.push("", `Unsubscribe: ${b.unsubscribeUrl}`);
  }
  return lines.join("\n");
}

export function buildOutreachHtml(
  plainBody: string,
  brandingInput?: string | null | Partial<EmailBrandSignature>,
): string {
  const b = resolveBranding(brandingInput);
  const paragraphs = plainBody
    .trim()
    .split(/\n{2,}/)
    .map(
      (block) =>
        `<p style="margin:0 0 15px 0;font-size:14.5px;line-height:1.68;color:#1e293b;">${escapeHtml(block).replaceAll("\n", "<br/>")}</p>`,
    )
    .join("");

  const websiteHref = /^https?:\/\//i.test(b.website) ? b.website : `https://${b.website}`;
  const websiteLabel = b.website.replace(/^https?:\/\//i, "");
  const phoneHref = `tel:${b.phone.replace(/[^+\d]/g, "")}`;

  const logoCell = b.logoCid
    ? `<td style="width:52px;vertical-align:middle;padding-right:12px;">
         <img src="cid:${escapeHtml(b.logoCid)}" alt="${escapeHtml(b.companyName)}" width="46" height="40" style="display:block;border:0;outline:none;object-fit:contain;" />
       </td>`
    : "";

  const footerLogo = b.logoCid
    ? `<td style="width:44px;vertical-align:top;padding-right:12px;padding-top:2px;">
         <img src="cid:${escapeHtml(b.logoCid)}" alt="${escapeHtml(b.companyName)}" width="38" height="34" style="display:block;border:0;outline:none;object-fit:contain;" />
       </td>`
    : "";

  const unsubscribeBlock = b.unsubscribeUrl
    ? `<p style="margin:16px 0 0 0;font-size:11.5px;line-height:1.5;color:#94a3b8;text-align:center;">
         Prefer not to receive outreach emails from ${escapeHtml(b.companyName)}?
         <a href="${escapeHtml(b.unsubscribeUrl)}" style="color:#4f46e5;text-decoration:underline;">Unsubscribe here</a>.
       </p>`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
</head>
<body style="margin:0;padding:0;background-color:#f4f6fb;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f6fb;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;box-shadow:0 10px 30px -14px rgba(15,23,42,0.12);">
          <tr>
            <td style="background-color:#10172b;background-image:linear-gradient(135deg,#141c34 0%,#0f172a 100%);padding:22px 28px;">
              <table role="presentation" cellpadding="0" cellspacing="0">
                <tr>
                  ${logoCell}
                  <td style="vertical-align:middle;">
                    <div style="font-size:18px;font-weight:700;letter-spacing:-0.01em;color:#ffffff;line-height:1.2;">
                      ${escapeHtml(b.companyName)}
                    </div>
                    <div style="font-size:12px;color:#94a3b8;margin-top:3px;">
                      Digital Growth, Web &amp; Technology Solutions
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="height:4px;background-color:#4f46e5;background-image:linear-gradient(90deg,#4f46e5 0%,#2563eb 55%,#10b981 100%);font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:30px 28px 20px 28px;">
              ${paragraphs}
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 26px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #4f46e5;border-radius:12px;">
                <tr>
                  <td style="padding:18px 20px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        ${footerLogo}
                        <td style="vertical-align:top;">
                          <div style="font-size:14.5px;font-weight:700;color:#0f172a;margin-bottom:6px;">
                            ${escapeHtml(b.companyName)}
                          </div>
                          <div style="font-size:12.5px;line-height:1.7;color:#475569;">
                            <div>
                              <strong style="color:#0f172a;">Email:</strong>
                              <a href="mailto:${escapeHtml(b.email)}" style="color:#4f46e5;text-decoration:none;">${escapeHtml(b.email)}</a>
                            </div>
                            <div>
                              <strong style="color:#0f172a;">Phone:</strong>
                              <a href="${escapeHtml(phoneHref)}" style="color:#334155;text-decoration:none;">${escapeHtml(b.phone)}</a>
                            </div>
                            <div>
                              <strong style="color:#0f172a;">Website:</strong>
                              <a href="${escapeHtml(websiteHref)}" style="color:#4f46e5;text-decoration:none;">${escapeHtml(websiteLabel)}</a>
                            </div>
                            <div>
                              <strong style="color:#0f172a;">Address:</strong>
                              <span>${escapeHtml(b.address)}</span>
                            </div>
                          </div>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;">
          <tr>
            <td>
              ${unsubscribeBlock}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function unsubscribeSecret(): string {
  return (
    process.env.SESSION_PEPPER?.trim() ||
    process.env.GOOGLE_SHEETS_WEBHOOK_SECRET?.trim() ||
    "getworld-outreach-unsub-fallback"
  );
}

export function signUnsubscribeToken(clientId: string): string {
  const payload = Buffer.from(clientId, "utf8").toString("base64url");
  const sig = createHmac("sha256", unsubscribeSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyUnsubscribeToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expected = createHmac("sha256", unsubscribeSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    return Buffer.from(payload, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

export function buildUnsubscribeUrl(clientId: string): string {
  const origin = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return `${origin}/api/outreach/unsubscribe?token=${encodeURIComponent(signUnsubscribeToken(clientId))}`;
}

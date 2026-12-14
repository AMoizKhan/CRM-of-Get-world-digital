import { verifyUnsubscribeToken } from "@/lib/outreach/template";
import { processClientUnsubscribe } from "@/lib/services/outreach";

function htmlPage(title: string, body: string, ok: boolean) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} · GetWorld Digital</title>
  <style>
    body { font-family: "Segoe UI", Roboto, Arial, sans-serif; background: #f4f6fb; color: #0f172a; margin: 0; display: grid; place-items: center; min-height: 100vh; padding: 24px; }
    .card { max-width: 480px; width: 100%; background: #fff; border: 1px solid #e2e8f0; border-radius: 18px; overflow: hidden; box-shadow: 0 20px 45px -20px rgba(15,23,42,.18); }
    .header { background: linear-gradient(135deg, #10172b 0%, #1e293b 100%); color: #fff; padding: 20px 26px; text-align: left; }
    .brand { font-size: 16px; font-weight: 700; letter-spacing: -0.01em; }
    .sub { font-size: 12px; color: #94a3b8; margin-top: 2px; }
    .bar { height: 4px; background: linear-gradient(90deg, #4f46e5 0%, #2563eb 55%, #10b981 100%); }
    .body { padding: 28px 26px; text-align: center; }
    .badge { display: inline-block; padding: 4px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; margin-bottom: 12px; background: ${ok ? "#ecfdf5" : "#fef2f2"}; color: ${ok ? "#047857" : "#b91c1c"}; }
    h1 { font-size: 20px; margin: 0 0 10px; color: #0f172a; }
    p { font-size: 14px; color: #475569; line-height: 1.65; margin: 0; }
    .footer { border-top: 1px solid #f1f5f9; padding: 14px 26px; font-size: 12px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="brand">GetWorld Digital</div>
      <div class="sub">Email Preferences &amp; Unsubscribe</div>
    </div>
    <div class="bar"></div>
    <div class="body">
      <div class="badge">${ok ? "Preferences Updated" : "Invalid Link"}</div>
      <h1>${title}</h1>
      <p>${body}</p>
    </div>
    <div class="footer">GetWorld Digital · 30 N Gould St, Sheridan, WY 82801, USA · info@getworlddigital.com</div>
  </div>
</body>
</html>`;
}

async function handleUnsubscribe(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get("token") || "";
  const target = verifyUnsubscribeToken(token);

  if (!target) {
    return new Response(
      htmlPage("Invalid unsubscribe link", "This unsubscribe link is invalid or has expired.", false),
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  const recipient = await processClientUnsubscribe(target);
  if (!recipient) {
    return new Response(
      htmlPage(
        "Subscription updated",
        "Your email address has been removed from all future outreach and follow-up emails from GetWorld Digital.",
        true,
      ),
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  return new Response(
    htmlPage(
      "You have been unsubscribed",
      `${recipient.name}, you have been permanently opted out of all scheduled outreach and follow-up emails from GetWorld Digital.`,
      true,
    ),
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

export async function GET(request: Request) {
  return handleUnsubscribe(request);
}

export async function POST(request: Request) {
  return handleUnsubscribe(request);
}

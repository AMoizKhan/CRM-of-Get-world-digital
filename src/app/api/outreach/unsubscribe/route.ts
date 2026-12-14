import { verifyUnsubscribeToken } from "@/lib/outreach/template";
import { processClientUnsubscribe } from "@/lib/services/outreach";

function htmlPage(title: string, body: string) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${title} · GetWorld Digital</title>
  <style>
    body { font-family: "Segoe UI", Arial, sans-serif; background: #f4f6fb; color: #0f172a; margin: 0; display: grid; place-items: center; min-height: 100vh; padding: 24px; }
    .card { max-width: 460px; background: #fff; border: 1px solid #e5eaf4; border-radius: 16px; padding: 32px; text-align: center; box-shadow: 0 12px 32px -12px rgba(15,23,42,.12); }
    h1 { font-size: 20px; margin: 0 0 10px; }
    p { font-size: 14px; color: #475569; line-height: 1.6; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${body}</p>
  </div>
</body>
</html>`;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get("token") || "";
  const clientId = verifyUnsubscribeToken(token);

  if (!clientId) {
    return new Response(
      htmlPage("Invalid unsubscribe link", "This unsubscribe link is invalid or has expired."),
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  const client = await processClientUnsubscribe(clientId);
  if (!client) {
    return new Response(
      htmlPage("Subscription updated", "You have been removed from future outreach emails."),
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  return new Response(
    htmlPage(
      "You have been unsubscribed",
      `${client.name}, you have been opted out of all scheduled and follow-up outreach emails from GetWorld Digital.`,
    ),
    { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

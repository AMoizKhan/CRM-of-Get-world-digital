import { NextResponse } from "next/server";
import {
  processSheetWebhookEvent,
  verifyWebhookAuth,
  type InboundWebhookPayload,
} from "@/lib/google-sheets";

export async function POST(request: Request) {
  const rawBody = await request.text();
  const auth = verifyWebhookAuth({
    rawBody,
    signatureHeader: request.headers.get("x-gwd-signature"),
    timestampHeader: request.headers.get("x-gwd-timestamp"),
    authorizationHeader: request.headers.get("authorization"),
  });

  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error || "Unauthorized" }, { status: 401 });
  }

  let payload: InboundWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as InboundWebhookPayload;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON payload." }, { status: 400 });
  }

  try {
    const result = await processSheetWebhookEvent(payload);
    return NextResponse.json(result, { status: result.ok ? 200 : 207 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Webhook processing failed.";
    return NextResponse.json({ ok: false, error: message }, { status: 400 });
  }
}

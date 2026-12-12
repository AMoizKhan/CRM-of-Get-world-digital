import "dotenv/config";
import {
  SHEET_DEFINITIONS,
  SHEET_KEYS,
  computeWebhookSignature,
  getSpreadsheetId,
  processSheetWebhookEvent,
  testAllSheetConnections,
  verifyWebhookAuth,
} from "../src/lib/google-sheets";

async function main() {
  console.log("=== Testing all 5 Google Sheets spreadsheet connections ===");
  const report = await testAllSheetConnections();

  for (const res of report.results) {
    const badge = res.connected ? "PASS" : res.configured ? "FAIL" : "UNCONFIGURED";
    console.log(
      `[${badge}] ${res.label} (${res.sheetKey}) | tab=${res.tabName} | title=${res.spreadsheetTitle ?? "-"} | records=${res.activeRecords ?? 0} | attempts=${res.attempts}${res.error ? ` | error=${res.error}` : ""}`,
    );
  }

  const webhookSecret = process.env.GOOGLE_SHEETS_WEBHOOK_SECRET?.trim();
  if (webhookSecret && webhookSecret.length >= 16) {
    console.log("\n=== Verifying signed inbound webhook pipeline (Sheet -> CRM) ===");
    const configuredKey = SHEET_KEYS.find((k) => Boolean(getSpreadsheetId(k))) ?? "clients";
    const sampleBody = JSON.stringify({
      eventId: `selftest-${Date.now()}`,
      spreadsheetId: getSpreadsheetId(configuredKey) || undefined,
      sheetKey: configuredKey,
      eventType: "edit",
      records: [],
    });
    const ts = String(Date.now());
    const sig = `sha256=${computeWebhookSignature(webhookSecret, ts, sampleBody)}`;
    const auth = verifyWebhookAuth({
      rawBody: sampleBody,
      signatureHeader: sig,
      timestampHeader: ts,
      authorizationHeader: null,
    });
    if (!auth.ok) {
      throw new Error(`Webhook signature verification failed: ${auth.error}`);
    }
    const processed = await processSheetWebhookEvent(JSON.parse(sampleBody));
    console.log(`[PASS] Signed webhook verified for ${SHEET_DEFINITIONS[processed.sheetKey].label}.`);
  } else {
    console.log("\n[WARN] GOOGLE_SHEETS_WEBHOOK_SECRET is not set (16+ chars required for webhook sync).");
  }

  if (!report.ok) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

/**
 * GetWorld Digital CRM <-> Google Sheets Two-Way Sync (Apps Script)
 *
 * Attach this script to EACH of the 5 spreadsheets:
 *   - Company Data     (SHEET_KEY = "company")
 *   - Clients Data     (SHEET_KEY = "clients")
 *   - Credentials Data (SHEET_KEY = "credentials")
 *   - Projects Data    (SHEET_KEY = "projects")
 *   - Finance Data     (SHEET_KEY = "finance")
 *
 * Setup in Apps Script -> Project Settings -> Script Properties:
 *   CRM_WEBHOOK_URL    = https://your-crm-domain.com/api/integrations/google-sheets/webhook
 *   CRM_WEBHOOK_SECRET = <same value as GOOGLE_SHEETS_WEBHOOK_SECRET in your Next.js server>
 *   SHEET_KEY          = company | clients | credentials | projects | finance
 *   TARGET_TAB_NAME    = Company | Clients | Credentials | Projects | Finance (optional)
 *
 * Then run installTrigger() ONCE and approve the requested permissions.
 * IMPORTANT: Must be an INSTALLABLE onEdit trigger (not a simple onEdit),
 * because simple triggers cannot call UrlFetchApp.fetch().
 */

function installTrigger() {
  removeTriggers();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.newTrigger("handleSheetEdit").forSpreadsheet(ss).onEdit().create();
  Logger.log("Installed onEdit trigger -> handleSheetEdit for " + ss.getName());
}

function removeTriggers() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "handleSheetEdit") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
}

function getSyncConfig_() {
  const props = PropertiesService.getScriptProperties();
  const webhookUrl = (props.getProperty("CRM_WEBHOOK_URL") || "").trim();
  const webhookSecret = (props.getProperty("CRM_WEBHOOK_SECRET") || "").trim();
  const sheetKey = (props.getProperty("SHEET_KEY") || "").trim().toLowerCase();
  const targetTab = (props.getProperty("TARGET_TAB_NAME") || "").trim();

  if (!webhookUrl || !webhookSecret || !sheetKey) {
    throw new Error("Missing Script Properties: set CRM_WEBHOOK_URL, CRM_WEBHOOK_SECRET, and SHEET_KEY.");
  }
  return { webhookUrl: webhookUrl, webhookSecret: webhookSecret, sheetKey: sheetKey, targetTab: targetTab };
}

function computeHmacHex_(secret, message) {
  const rawBytes = Utilities.computeHmacSha256Signature(message, secret, Utilities.Charset.UTF_8);
  let hex = "";
  for (let i = 0; i < rawBytes.length; i++) {
    const byte = (rawBytes[i] + 256) % 256;
    hex += ("0" + byte.toString(16)).slice(-2);
  }
  return hex;
}

function rowToObject_(headers, values) {
  const obj = {};
  for (let i = 0; i < headers.length; i++) {
    const key = String(headers[i] || "").trim();
    if (!key) continue;
    const val = values[i];
    if (val instanceof Date) {
      obj[key] = val.toISOString();
    } else if (val === null || val === undefined) {
      obj[key] = "";
    } else {
      obj[key] = String(val).trim();
    }
  }
  return obj;
}

function postSignedWebhook_(cfg, payload) {
  const rawBody = JSON.stringify(payload);
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const timestamp = String(Date.now());
    const signature = "sha256=" + computeHmacHex_(cfg.webhookSecret, timestamp + "." + rawBody);

    const response = UrlFetchApp.fetch(cfg.webhookUrl, {
      method: "post",
      contentType: "application/json",
      payload: rawBody,
      muteHttpExceptions: true,
      headers: {
        "x-gwd-timestamp": timestamp,
        "x-gwd-signature": signature,
      },
    });

    const code = response.getResponseCode();
    const text = response.getContentText();
    if (code >= 200 && code < 300) {
      return JSON.parse(text);
    }

    const retryable = code === 429 || code >= 500;
    if (!retryable || attempt === maxAttempts) {
      throw new Error("CRM webhook failed (" + code + "): " + text);
    }
    Utilities.sleep(400 * Math.pow(2, attempt - 1));
  }
}

/**
 * Installable onEdit trigger handler.
 */
function handleSheetEdit(e) {
  if (!e || !e.range) return;

  const cfg = getSyncConfig_();
  const sheet = e.range.getSheet();
  if (cfg.targetTab && sheet.getName() !== cfg.targetTab) return;

  const startRow = e.range.getRow();
  const numRows = e.range.getNumRows();
  if (startRow <= 1 && numRows === 1) return; // Ignore header edits

  const lastCol = sheet.getLastColumn();
  if (lastCol <= 0) return;

  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const firstDataRow = Math.max(2, startRow);
  const rowCount = startRow + numRows - firstDataRow;
  if (rowCount <= 0) return;

  const matrix = sheet.getRange(firstDataRow, 1, rowCount, lastCol).getValues();
  const records = [];

  for (let i = 0; i < matrix.length; i++) {
    const rowNumber = firstDataRow + i;
    const obj = rowToObject_(headers, matrix[i]);

    // Loop prevention: skip rows just written by the CRM itself within the last 10s
    if (obj.syncSource === "CRM" && obj.lastSyncedAt) {
      const syncedAtMs = Date.parse(obj.lastSyncedAt);
      if (!isNaN(syncedAtMs) && Math.abs(Date.now() - syncedAtMs) < 10000) {
        continue;
      }
    }

    const hasContent = Object.keys(obj).some(function (k) {
      return k !== "syncSource" && k !== "lastSyncedAt" && obj[k] !== "";
    });
    if (!hasContent) continue;

    obj.syncSource = "GOOGLE_SHEETS";
    records.push({ rowNumber: rowNumber, data: obj });
  }

  if (records.length === 0) return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const payload = {
    eventId: Utilities.getUuid(),
    spreadsheetId: ss.getId(),
    sheetKey: cfg.sheetKey,
    tabName: sheet.getName(),
    eventType: "edit",
    editedAt: new Date().toISOString(),
    editedBy: e.user ? e.user.getEmail() : "",
    records: records,
  };

  const result = postSignedWebhook_(cfg, payload);
  Logger.log("CRM sync result: " + JSON.stringify(result));
}

/**
 * Manual full sync of all data rows in the active tab -> CRM.
 */
function fullSyncNow() {
  const cfg = getSyncConfig_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = cfg.targetTab ? ss.getSheetByName(cfg.targetTab) : ss.getActiveSheet();
  if (!sheet) throw new Error("Target sheet tab not found.");

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol <= 0) {
    Logger.log("No data rows to sync.");
    return;
  }

  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const matrix = sheet.getRange(2, 1, lastRow - 1, lastCol).getValues();
  const records = [];

  for (let i = 0; i < matrix.length; i++) {
    const obj = rowToObject_(headers, matrix[i]);
    const hasContent = Object.keys(obj).some(function (k) {
      return obj[k] !== "";
    });
    if (!hasContent) continue;
    obj.syncSource = "GOOGLE_SHEETS";
    records.push({ rowNumber: i + 2, data: obj });
  }

  const payload = {
    eventId: Utilities.getUuid(),
    spreadsheetId: ss.getId(),
    sheetKey: cfg.sheetKey,
    tabName: sheet.getName(),
    eventType: "batch_sync",
    editedAt: new Date().toISOString(),
    records: records,
  };

  const result = postSignedWebhook_(cfg, payload);
  Logger.log("Full sync complete: " + JSON.stringify(result));
}

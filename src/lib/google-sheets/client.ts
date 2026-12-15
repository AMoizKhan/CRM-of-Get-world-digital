import "server-only";
import { createSign } from "crypto";

const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const SHEETS_API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";

export class GoogleSheetsConfigError extends Error {
  readonly code = "CONFIG_ERROR";
  constructor(message: string) {
    super(message);
    this.name = "GoogleSheetsConfigError";
  }
}

export class GoogleSheetsApiError extends Error {
  readonly status: number;
  readonly retryable: boolean;
  readonly details?: string;

  constructor(message: string, status: number, retryable: boolean, details?: string) {
    super(message);
    this.name = "GoogleSheetsApiError";
    this.status = status;
    this.retryable = retryable;
    this.details = details;
  }
}

export interface ServiceAccountCredentials {
  clientEmail: string;
  privateKey: string;
}

interface CachedToken {
  accessToken: string;
  expiresAt: number;
  clientEmail: string;
}

const globalForGoogleSheets = globalThis as unknown as {
  __gwdGoogleSheetsToken?: CachedToken;
};

function base64Url(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function normalizePrivateKey(raw: string): string {
  const trimmed = raw.trim().replace(/^"(.*)"$/, "$1");
  if (trimmed.includes("-----BEGIN")) {
    return trimmed.replace(/\\n/g, "\n");
  }
  const decoded = Buffer.from(trimmed, "base64").toString("utf8");
  if (decoded.includes("-----BEGIN")) {
    return decoded.replace(/\\n/g, "\n");
  }
  return trimmed.replace(/\\n/g, "\n");
}

export function loadServiceAccountCredentials(): ServiceAccountCredentials {
  const rawJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim();
  const b64Json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64?.trim();

  if (rawJson || b64Json) {
    let parsed: { client_email?: string; private_key?: string };
    try {
      const text = rawJson || Buffer.from(b64Json!, "base64").toString("utf8");
      parsed = JSON.parse(text);
    } catch {
      throw new GoogleSheetsConfigError(
        "GOOGLE_SERVICE_ACCOUNT_JSON (or BASE64) is not valid JSON.",
      );
    }
    if (!parsed.client_email || !parsed.private_key) {
      throw new GoogleSheetsConfigError(
        "Service account JSON must contain client_email and private_key.",
      );
    }
    return {
      clientEmail: parsed.client_email.trim(),
      privateKey: normalizePrivateKey(parsed.private_key),
    };
  }

  const email = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  const key = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim();
  if (!email || !key) {
    throw new GoogleSheetsConfigError(
      "Google Service Account credentials are not configured. Set GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY (or GOOGLE_SERVICE_ACCOUNT_JSON).",
    );
  }
  return {
    clientEmail: email,
    privateKey: normalizePrivateKey(key),
  };
}

export function createServiceAccountJwt(
  credentials: ServiceAccountCredentials,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = base64Url(
    JSON.stringify({
      iss: credentials.clientEmail,
      scope: SHEETS_SCOPE,
      aud: TOKEN_ENDPOINT,
      exp: nowSec + 3600,
      iat: nowSec,
    }),
  );
  const signingInput = `${header}.${claimSet}`;
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  signer.end();
  const signature = base64Url(signer.sign(credentials.privateKey));
  return `${signingInput}.${signature}`;
}

export function clearAccessTokenCache() {
  globalForGoogleSheets.__gwdGoogleSheetsToken = undefined;
}

export async function getAccessToken(fetchImpl: typeof fetch = fetch): Promise<string> {
  const credentials = loadServiceAccountCredentials();
  const cached = globalForGoogleSheets.__gwdGoogleSheetsToken;
  if (cached && cached.clientEmail === credentials.clientEmail && cached.expiresAt > Date.now() + 60_000) {
    return cached.accessToken;
  }

  const assertion = createServiceAccountJwt(credentials);
  const body = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion,
  });

  const response = await fetchImpl(TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new GoogleSheetsApiError(
      `Failed to authenticate Google Service Account (${response.status}).`,
      response.status,
      response.status >= 500 || response.status === 429,
      errText.slice(0, 300),
    );
  }

  const data = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new GoogleSheetsApiError("Google OAuth2 response did not include an access_token.", 502, true);
  }

  const expiresInMs = Math.max(60, (data.expires_in ?? 3600) - 60) * 1000;
  globalForGoogleSheets.__gwdGoogleSheetsToken = {
    accessToken: data.access_token,
    expiresAt: Date.now() + expiresInMs,
    clientEmail: credentials.clientEmail,
  };
  return data.access_token;
}

export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  fetchImpl?: typeof fetch;
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 408 || (status >= 500 && status <= 599);
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<{ result: T; attempts: number }> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 4);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 300);

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await operation(attempt);
      return { result, attempts: attempt };
    } catch (error) {
      lastError = error;
      if (error instanceof GoogleSheetsConfigError) throw error;

      const retryable =
        error instanceof GoogleSheetsApiError
          ? error.retryable
          : error instanceof TypeError || (error instanceof Error && /ECONN|ETIMEDOUT|fetch failed|network/i.test(error.message));

      if (!retryable || attempt >= maxAttempts) {
        throw error;
      }

      if (error instanceof GoogleSheetsApiError && error.status === 401) {
        clearAccessTokenCache();
      }

      const jitter = Math.floor(Math.random() * Math.min(150, baseDelayMs + 1));
      const delay = baseDelayMs * Math.pow(2, attempt - 1) + jitter;
      if (delay > 0) await sleep(delay);
    }
  }
  throw lastError;
}

export interface SheetsRequestOptions extends RetryOptions {
  method?: "GET" | "POST" | "PUT";
  body?: unknown;
}

export async function sheetsApiRequest<T>(
  path: string,
  options: SheetsRequestOptions = {},
): Promise<{ data: T; attempts: number }> {
  const fetchImpl = options.fetchImpl ?? fetch;

  const { result, attempts } = await withRetry<T>(
    async () => {
      const token = await getAccessToken(fetchImpl);
      const response = await fetchImpl(`${SHEETS_API_BASE}${path}`, {
        method: options.method ?? "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        cache: "no-store",
      });

      if (response.status === 401) {
        clearAccessTokenCache();
        throw new GoogleSheetsApiError("Google Sheets API authentication expired.", 401, true);
      }

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        let detail = text.slice(0, 300);
        try {
          const parsed = JSON.parse(text) as { error?: { message?: string } };
          if (parsed.error?.message) detail = parsed.error.message;
        } catch {
          /* keep raw text snippet */
        }
        throw new GoogleSheetsApiError(
          `Google Sheets API error (${response.status}): ${detail}`,
          response.status,
          isRetryableStatus(response.status),
          detail,
        );
      }

      return (await response.json()) as T;
    },
    options,
  );

  return { data: result, attempts };
}

export function columnIndexToLetter(zeroBasedIndex: number): string {
  let n = zeroBasedIndex + 1;
  let result = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export function escapeSheetTab(tabName: string): string {
  return `'${tabName.replace(/'/g, "''")}'`;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  properties: { title: string; locale?: string; timeZone?: string };
  sheets: { properties: { sheetId: number; title: string } }[];
}

export async function getSpreadsheetMetadata(
  spreadsheetId: string,
  options?: RetryOptions,
): Promise<{ data: SpreadsheetMetadata; attempts: number }> {
  return sheetsApiRequest<SpreadsheetMetadata>(
    `/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,properties(title,locale,timeZone),sheets.properties(sheetId,title)`,
    options,
  );
}

export async function ensureSheetTabExists(
  spreadsheetId: string,
  tabName: string,
  options?: RetryOptions,
): Promise<{ created: boolean; spreadsheetTitle: string; attempts: number }> {
  const meta = await getSpreadsheetMetadata(spreadsheetId, options);
  const exists = meta.data.sheets.some((s) => s.properties.title === tabName);
  if (exists) {
    return { created: false, spreadsheetTitle: meta.data.properties.title, attempts: meta.attempts };
  }

  const batch = await sheetsApiRequest(
    `/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    {
      ...options,
      method: "POST",
      body: {
        requests: [{ addSheet: { properties: { title: tabName } } }],
      },
    },
  );
  return {
    created: true,
    spreadsheetTitle: meta.data.properties.title,
    attempts: meta.attempts + batch.attempts,
  };
}

export async function readSheetValues(
  spreadsheetId: string,
  range: string,
  options?: RetryOptions,
): Promise<{ values: string[][]; attempts: number }> {
  const { data, attempts } = await sheetsApiRequest<{ values?: string[][] }>(
    `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?majorDimension=ROWS`,
    options,
  );
  return { values: data.values ?? [], attempts };
}

export async function writeSheetValues(
  spreadsheetId: string,
  range: string,
  values: string[][],
  options?: RetryOptions,
): Promise<{ attempts: number }> {
  const { attempts } = await sheetsApiRequest(
    `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      ...options,
      method: "PUT",
      body: {
        range,
        majorDimension: "ROWS",
        values,
      },
    },
  );
  return { attempts };
}

export async function appendSheetRow(
  spreadsheetId: string,
  range: string,
  row: string[],
  options?: RetryOptions,
): Promise<{ updatedRange?: string; attempts: number }> {
  const { data, attempts } = await sheetsApiRequest<{ updates?: { updatedRange?: string } }>(
    `/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      ...options,
      method: "POST",
      body: {
        majorDimension: "ROWS",
        values: [row],
      },
    },
  );
  return { updatedRange: data.updates?.updatedRange, attempts };
}

export async function formatSheetProfessionally(
  spreadsheetId: string,
  tabName: string,
  columnCount: number,
  options?: RetryOptions & {
    makeFirstTab?: boolean;
    rowCount?: number;
    hideTrailingColumnsFrom?: number;
    hideIdColumn?: boolean;
    roleColumnIndex?: number;
    statusColumnIndex?: number;
  },
): Promise<void> {
  try {
    const meta = await getSpreadsheetMetadata(spreadsheetId, options);
    const sheet = meta.data.sheets?.find((s) => s.properties.title === tabName);
    if (!sheet) return;
    const sheetId = sheet.properties.sheetId;
    const dataEndRow = Math.max(2, (options?.rowCount ?? 100) + 1);

    const borderStyle = {
      style: "SOLID",
      width: 1,
      color: { red: 0.886, green: 0.91, blue: 0.941 },
    };

    const requests: Record<string, unknown>[] = [
      {
        updateSheetProperties: {
          properties: {
            sheetId,
            gridProperties: { frozenRowCount: 1 },
            ...(options?.makeFirstTab ? { index: 0 } : {}),
          },
          fields: options?.makeFirstTab
            ? "gridProperties.frozenRowCount,index"
            : "gridProperties.frozenRowCount",
        },
      },
      {
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: 0,
            endRowIndex: 1,
            startColumnIndex: 0,
            endColumnIndex: columnCount,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.063, green: 0.09, blue: 0.169 },
              horizontalAlignment: "LEFT",
              verticalAlignment: "MIDDLE",
              textFormat: {
                foregroundColor: { red: 1, green: 1, blue: 1 },
                fontSize: 10,
                bold: true,
              },
            },
          },
          fields:
            "userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)",
        },
      },
      {
        updateDimensionProperties: {
          range: {
            sheetId,
            dimension: "ROWS",
            startIndex: 0,
            endIndex: 1,
          },
          properties: { pixelSize: 38 },
          fields: "pixelSize",
        },
      },
      {
        updateDimensionProperties: {
          range: {
            sheetId,
            dimension: "ROWS",
            startIndex: 1,
            endIndex: dataEndRow,
          },
          properties: { pixelSize: 30 },
          fields: "pixelSize",
        },
      },
      {
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: 1,
            endRowIndex: dataEndRow,
            startColumnIndex: 0,
            endColumnIndex: columnCount,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 1, green: 1, blue: 1 },
              verticalAlignment: "MIDDLE",
              wrapStrategy: "WRAP",
              textFormat: {
                foregroundColor: { red: 0.059, green: 0.09, blue: 0.165 },
                fontSize: 10,
              },
            },
          },
          fields:
            "userEnteredFormat(backgroundColor,verticalAlignment,wrapStrategy,textFormat)",
        },
      },
      {
        updateBorders: {
          range: {
            sheetId,
            startRowIndex: 0,
            endRowIndex: dataEndRow,
            startColumnIndex: 0,
            endColumnIndex: columnCount,
          },
          top: borderStyle,
          bottom: borderStyle,
          left: borderStyle,
          right: borderStyle,
          innerHorizontal: borderStyle,
          innerVertical: borderStyle,
        },
      },
      {
        setBasicFilter: {
          filter: {
            range: {
              sheetId,
              startRowIndex: 0,
              endRowIndex: dataEndRow,
              startColumnIndex: 0,
              endColumnIndex: columnCount,
            },
          },
        },
      },
      {
        autoResizeDimensions: {
          dimensions: {
            sheetId,
            dimension: "COLUMNS",
            startIndex: 0,
            endIndex: columnCount,
          },
        },
      },
    ];

    for (let r = 2; r < dataEndRow; r += 2) {
      requests.push({
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: r,
            endRowIndex: r + 1,
            startColumnIndex: 0,
            endColumnIndex: columnCount,
          },
          cell: {
            userEnteredFormat: {
              backgroundColor: { red: 0.973, green: 0.98, blue: 0.988 },
            },
          },
          fields: "userEnteredFormat.backgroundColor",
        },
      });
    }

    if (options?.roleColumnIndex !== undefined) {
      const col = options.roleColumnIndex;
      const roleRules = [
        {
          text: "SUPER ADMIN",
          bg: { red: 0.933, green: 0.949, blue: 1 },
          fg: { red: 0.216, green: 0.188, blue: 0.639 },
        },
        {
          text: "ADMIN",
          bg: { red: 0.937, green: 0.965, blue: 1 },
          fg: { red: 0.114, green: 0.306, blue: 0.847 },
        },
        {
          text: "TEAM MEMBER",
          bg: { red: 0.945, green: 0.961, blue: 0.976 },
          fg: { red: 0.2, green: 0.255, blue: 0.333 },
        },
      ];
      for (const rule of roleRules) {
        requests.push({
          addConditionalFormatRule: {
            rule: {
              ranges: [
                {
                  sheetId,
                  startRowIndex: 1,
                  endRowIndex: 500,
                  startColumnIndex: col,
                  endColumnIndex: col + 1,
                },
              ],
              booleanRule: {
                condition: { type: "TEXT_EQ", values: [{ userEnteredValue: rule.text }] },
                format: {
                  backgroundColor: rule.bg,
                  textFormat: { foregroundColor: rule.fg, bold: true },
                },
              },
            },
            index: 0,
          },
        });
      }
    }

    if (options?.statusColumnIndex !== undefined) {
      const col = options.statusColumnIndex;
      const statusRules = [
        {
          text: "ACTIVE",
          bg: { red: 0.925, green: 0.992, blue: 0.961 },
          fg: { red: 0.016, green: 0.471, blue: 0.341 },
        },
        {
          text: "INACTIVE",
          bg: { red: 0.996, green: 0.953, blue: 0.78 },
          fg: { red: 0.573, green: 0.251, blue: 0.055 },
        },
        {
          text: "SUSPENDED",
          bg: { red: 0.996, green: 0.949, blue: 0.949 },
          fg: { red: 0.725, green: 0.11, blue: 0.11 },
        },
        {
          text: "DELETED",
          bg: { red: 0.996, green: 0.886, blue: 0.886 },
          fg: { red: 0.6, green: 0.106, blue: 0.106 },
        },
      ];
      for (const rule of statusRules) {
        requests.push({
          addConditionalFormatRule: {
            rule: {
              ranges: [
                {
                  sheetId,
                  startRowIndex: 1,
                  endRowIndex: 500,
                  startColumnIndex: col,
                  endColumnIndex: col + 1,
                },
              ],
              booleanRule: {
                condition: { type: "TEXT_EQ", values: [{ userEnteredValue: rule.text }] },
                format: {
                  backgroundColor: rule.bg,
                  textFormat: { foregroundColor: rule.fg, bold: true },
                },
              },
            },
            index: 0,
          },
        });
      }
    }

    if (options?.hideIdColumn) {
      requests.push({
        updateDimensionProperties: {
          range: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: 1 },
          properties: { hiddenByUser: true },
          fields: "hiddenByUser",
        },
      });
    }

    if (options?.hideTrailingColumnsFrom !== undefined && options.hideTrailingColumnsFrom < columnCount) {
      requests.push({
        updateDimensionProperties: {
          range: {
            sheetId,
            dimension: "COLUMNS",
            startIndex: options?.hideIdColumn ? 1 : 0,
            endIndex: options.hideTrailingColumnsFrom,
          },
          properties: { hiddenByUser: false },
          fields: "hiddenByUser",
        },
      });
      requests.push({
        updateDimensionProperties: {
          range: {
            sheetId,
            dimension: "COLUMNS",
            startIndex: options.hideTrailingColumnsFrom,
            endIndex: columnCount,
          },
          properties: { hiddenByUser: true },
          fields: "hiddenByUser",
        },
      });
    }

    await sheetsApiRequest(
      `/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      {
        ...options,
        method: "POST",
        body: { requests },
      },
    );
  } catch {
    /* Non-fatal: formatting is best-effort and skipped in minimal mocks */
  }
}

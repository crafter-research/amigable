import { createHmac } from "node:crypto";
import { AmigableError } from "./errors.ts";
import { AMIGABLE_VERSION } from "./transport.ts";

export const FEEDBACK_SCHEMA = "crafter.feedback/v1" as const;
export const FEEDBACK_APP = "amigable" as const;
export const DEFAULT_FEEDBACK_ENDPOINT =
  "https://amigable.crafter.ing/api/feedback";
export const FEEDBACK_TIMEOUT_MS = 5_000;

export const FEEDBACK_TYPES = [
  "data_quality",
  "bug",
  "friction",
  "feature",
] as const;
export const FEEDBACK_IMPACTS = [
  "blocker",
  "wrong_data",
  "slow",
  "confusing",
  "minor",
] as const;
export const FEEDBACK_SURFACES = ["mcp", "cli", "web"] as const;

/** Read-only MCP tools a report can point at (kept in sync with TOOL_CATALOG by tests). */
export const FEEDBACK_TOOL_NAMES = [
  "search_entity",
  "get_overview",
  "query_budget",
  "compare_entities",
  "query_series",
  "project_alerts",
  "get_project",
  "list_catalog",
  "server_status",
  "get_methodology",
] as const;

export const FEEDBACK_LIMITS = {
  noteMin: 10,
  noteMax: 2000,
  taskMax: 280,
  expectedMax: 1000,
  actualMax: 1000,
  contextKeysMax: 20,
  contextStringMax: 80,
  contextArrayMax: 10,
} as const;

export type FeedbackType = (typeof FEEDBACK_TYPES)[number];
export type FeedbackImpact = (typeof FEEDBACK_IMPACTS)[number];
export type FeedbackSurface = (typeof FEEDBACK_SURFACES)[number];
export type FeedbackToolName = (typeof FEEDBACK_TOOL_NAMES)[number];

export type FeedbackContextValue =
  | string
  | number
  | boolean
  | string[]
  | Record<string, string | number | boolean>;

export interface FeedbackPayload {
  schema: typeof FEEDBACK_SCHEMA;
  app: typeof FEEDBACK_APP;
  appVersion: string;
  surface: FeedbackSurface;
  type: FeedbackType;
  tool?: FeedbackToolName;
  note: string;
  task?: string;
  expected?: string;
  actual?: string;
  impact: FeedbackImpact;
  queryContext?: Record<string, FeedbackContextValue>;
  errorCode?: string;
  asOf?: string;
  model?: string;
  requestId?: string;
  userConfirmed?: boolean;
}

export interface FeedbackInput {
  type?: unknown;
  tool?: unknown;
  note?: unknown;
  task?: unknown;
  expected?: unknown;
  actual?: unknown;
  impact?: unknown;
  queryContext?: unknown;
  errorCode?: unknown;
  asOf?: unknown;
  model?: unknown;
  requestId?: unknown;
  userConfirmed?: unknown;
  surface?: unknown;
}

export interface FeedbackReceipt {
  ok: boolean;
  id?: string;
  status: string;
  count?: number;
  message?: string;
}

const ALLOWED_URL_HOSTS = [
  "mineco.gob.pe",
  "mef.gob.pe",
  "amigable.crafter.ing",
] as const;

const URL_RX = /\b(?:https?:\/\/|www\.)[^\s<>"'`)\]]+/gi;
const EMAIL_RX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const BEARER_RX = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT_RX = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const API_KEY_RX =
  /\b(?:sk|pk|rk)[-_](?:live|test|proj|ant)?[-_]?[A-Za-z0-9]{12,}|\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{12,}|\bxox[abpr]-[A-Za-z0-9-]{10,}|\bAKIA[A-Z0-9]{12,}|\bvck_[A-Za-z0-9]{12,}/g;
const SECRET_ASSIGN_RX =
  /\b(api[_-]?key|access[_-]?token|token|secret|password|passwd|pwd)\s*[:=]\s*\S+/gi;
const PATH_RX = /(?:\/Users|\/home)\/[^\s/]+|[A-Za-z]:\\Users\\[^\s\\]+/g;
const PE_PHONE_RX =
  /(?<!\d|\d[.,])(?:\+?51[\s-]?)?9\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d|[.,]\d)/g;
const INTL_PHONE_RX =
  /(?<![\w.])\+\d{1,3}[\s-]?\d{2,4}[\s-]?\d{3,4}[\s-]?\d{3,4}(?!\d)/g;
const DNI_RX = /(?<!\d|\d[.,]|\/|S\/\s?)\d{8}(?!\d|[.,]\d)/g;

function isControlCode(code: number, keepWhitespace: boolean): boolean {
  if (keepWhitespace && (code === 9 || code === 10 || code === 13)) {
    return false;
  }
  return code < 32 || code === 127;
}

function stripControlChars(text: string): string {
  let out = "";
  for (const ch of text) {
    if (!isControlCode(ch.charCodeAt(0), true)) out += ch;
  }
  return out;
}

function hasControlChars(text: string): boolean {
  for (const ch of text) {
    if (isControlCode(ch.charCodeAt(0), false)) return true;
  }
  return false;
}

function isAllowedUrl(raw: string): boolean {
  try {
    const u = new URL(raw.startsWith("www.") ? `https://${raw}` : raw);
    const host = u.hostname.toLowerCase();
    return ALLOWED_URL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/**
 * Strips personal data and secrets from free text before it leaves the machine:
 * emails, Peruvian/international phone numbers, 8-digit DNIs, non-MEF URLs,
 * bearer/API tokens and local home-directory paths.
 */
export function redactFeedbackPii(text: string): string {
  return stripControlChars(text)
    .replace(URL_RX, (m) => (isAllowedUrl(m) ? m : "[url]"))
    .replace(EMAIL_RX, "[email]")
    .replace(BEARER_RX, "Bearer [token]")
    .replace(JWT_RX, "[token]")
    .replace(API_KEY_RX, "[token]")
    .replace(SECRET_ASSIGN_RX, (_m, key: string) => `${key}=[token]`)
    .replace(PATH_RX, "~")
    .replace(PE_PHONE_RX, "[telefono]")
    .replace(INTL_PHONE_RX, "[telefono]")
    .replace(DNI_RX, "[dni]");
}

const CONTEXT_KEYS = new Set([
  "entity",
  "entities",
  "year",
  "compareYear",
  "source",
  "by",
  "filters",
  "scope",
  "sort",
  "top",
  "cursor",
  "format",
  "output",
  "from",
  "to",
  "freq",
  "cui",
  "limit",
  "kind",
  "filter",
  "doc",
  "query",
  "type",
  "departamento",
  "full",
  "minPim",
  "avanceMax",
]);

const FILTER_KEYS = new Set([
  "categoria",
  "proyecto",
  "funcion",
  "division",
  "grupo_funcional",
  "fuente",
  "rubro",
  "generica",
  "subgenerica",
  "subgenerica_detalle",
  "especifica",
  "ubicacion",
  "provincia",
  "trimestre",
]);

function safeContextString(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > FEEDBACK_LIMITS.contextStringMax) {
    return undefined;
  }
  if (hasControlChars(trimmed)) return undefined;
  const redacted = redactFeedbackPii(trimmed);
  return redacted === trimmed ? trimmed : undefined;
}

function safeScalar(
  key: string,
  value: unknown,
): string | number | boolean | undefined {
  if (typeof value === "boolean") return value;
  if (typeof value === "number")
    return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;
  if (key === "entity" && /^\d{11}$/.test(value.trim())) return value.trim();
  return safeContextString(value);
}

/**
 * Keeps only known tool parameters (max 20 keys). Numbers and booleans pass,
 * strings must be short and PII-free, cursors are replaced by their length and
 * 11-digit RUCs are allowed under `entity`. Everything else is dropped.
 */
export function sanitizeQueryContext(
  raw: unknown,
): Record<string, FeedbackContextValue> | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const out: Record<string, FeedbackContextValue> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= FEEDBACK_LIMITS.contextKeysMax) break;
    const canonical = key === "compare_year" ? "compareYear" : key;
    if (!CONTEXT_KEYS.has(canonical)) continue;
    if (canonical === "cursor") {
      if (typeof value === "string") {
        out.cursor_length = value.length;
        count += 1;
      }
      continue;
    }
    if (canonical === "filters") {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        continue;
      }
      const filters: Record<string, string | number | boolean> = {};
      for (const [fk, fv] of Object.entries(value as Record<string, unknown>)) {
        if (!FILTER_KEYS.has(fk)) continue;
        const clean = safeScalar(fk, fv);
        if (clean !== undefined) filters[fk] = clean;
      }
      if (Object.keys(filters).length > 0) {
        out.filters = filters;
        count += 1;
      }
      continue;
    }
    if (Array.isArray(value)) {
      const items = value
        .slice(0, FEEDBACK_LIMITS.contextArrayMax)
        .map((v) =>
          typeof v === "string" ? safeScalar("entity", v) : undefined,
        )
        .filter((v): v is string => typeof v === "string");
      if (items.length > 0) {
        out[canonical] = items;
        count += 1;
      }
      continue;
    }
    const clean = safeScalar(canonical, value);
    if (clean !== undefined) {
      out[canonical] = clean;
      count += 1;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function invalid(field: string, message: string): AmigableError {
  return new AmigableError({
    code: "INVALID_PARAMS",
    message,
    exitCode: 2,
    details: { param: field },
  });
}

function optionalText(
  value: unknown,
  field: string,
  max: number,
): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") {
    throw invalid(field, `"${field}" debe ser texto.`);
  }
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > max) {
    throw invalid(field, `"${field}" admite como máximo ${max} caracteres.`);
  }
  return redactFeedbackPii(trimmed);
}

function optionalToken(
  value: unknown,
  field: string,
  rx: RegExp,
): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !rx.test(value.trim())) {
    throw invalid(field, `"${field}" tiene un formato inválido.`);
  }
  return value.trim();
}

function oneOf<T extends string>(
  value: unknown,
  allowed: readonly T[],
  field: string,
): T {
  if (
    typeof value === "string" &&
    (allowed as readonly string[]).includes(value)
  ) {
    return value as T;
  }
  throw invalid(
    field,
    `"${field}" inválido${typeof value === "string" ? ` ("${value.slice(0, 40)}")` : ""}. Usa: ${allowed.join(", ")}.`,
  );
}

/**
 * Validates and sanitizes a feedback report into the exact `crafter.feedback/v1`
 * payload that will be sent. Throws INVALID_PARAMS on bad input.
 */
export function normalizeFeedbackInput(
  input: FeedbackInput,
  defaults: { surface?: FeedbackSurface } = {},
): FeedbackPayload {
  const type = oneOf(input.type, FEEDBACK_TYPES, "type");
  if (typeof input.note !== "string") {
    throw invalid("note", '"note" es obligatorio (10 a 2000 caracteres).');
  }
  const noteRaw = input.note.trim();
  if (
    noteRaw.length < FEEDBACK_LIMITS.noteMin ||
    noteRaw.length > FEEDBACK_LIMITS.noteMax
  ) {
    throw invalid(
      "note",
      `"note" debe tener entre ${FEEDBACK_LIMITS.noteMin} y ${FEEDBACK_LIMITS.noteMax} caracteres.`,
    );
  }
  const impact =
    input.impact === undefined || input.impact === null || input.impact === ""
      ? "minor"
      : oneOf(input.impact, FEEDBACK_IMPACTS, "impact");
  const tool =
    input.tool === undefined || input.tool === null || input.tool === ""
      ? undefined
      : oneOf(input.tool, FEEDBACK_TOOL_NAMES, "tool");
  const surface =
    input.surface === undefined
      ? (defaults.surface ?? "cli")
      : oneOf(input.surface, FEEDBACK_SURFACES, "surface");

  const payload: FeedbackPayload = {
    schema: FEEDBACK_SCHEMA,
    app: FEEDBACK_APP,
    appVersion: AMIGABLE_VERSION,
    surface,
    type,
    note: redactFeedbackPii(noteRaw),
    impact,
  };
  if (tool) payload.tool = tool;
  const task = optionalText(input.task, "task", FEEDBACK_LIMITS.taskMax);
  if (task) payload.task = task;
  const expected = optionalText(
    input.expected,
    "expected",
    FEEDBACK_LIMITS.expectedMax,
  );
  if (expected) payload.expected = expected;
  const actual = optionalText(
    input.actual,
    "actual",
    FEEDBACK_LIMITS.actualMax,
  );
  if (actual) payload.actual = actual;
  const queryContext = sanitizeQueryContext(input.queryContext);
  if (queryContext) payload.queryContext = queryContext;
  const errorCode = optionalToken(
    input.errorCode,
    "error_code",
    /^[A-Z][A-Z0-9_]{2,40}$/,
  );
  if (errorCode) payload.errorCode = errorCode;
  const asOf = optionalToken(input.asOf, "as_of", /^[0-9][0-9:/.T Z+-]{5,31}$/);
  if (asOf) payload.asOf = asOf;
  const model = optionalToken(input.model, "model", /^[\w.:@/+-]{1,80}$/);
  if (model) payload.model = model;
  const requestId = optionalToken(
    input.requestId,
    "request_id",
    /^[\w.:-]{1,128}$/,
  );
  if (requestId) payload.requestId = requestId;
  if (typeof input.userConfirmed === "boolean") {
    payload.userConfirmed = input.userConfirmed;
  }
  return payload;
}

function hmacHex(key: string, data: string): string {
  return createHmac("sha256", key).update(data, "utf8").digest("hex");
}

/** `sha256=<hex>` HMAC-SHA256 over `${tsSec}.${rawBody}` (x-rsi-signature). */
export function signFeedbackPayload(
  key: string,
  tsSec: number | string,
  rawBody: string,
): string {
  return `sha256=${hmacHex(key, `${tsSec}.${rawBody}`)}`;
}

/** Daily-salted, non-reversible client hash: HMAC(key, ip + YYYY-MM-DD UTC). */
export function hashFeedbackIp(
  key: string,
  clientIp: string,
  now: Date = new Date(),
): string {
  return hmacHex(key, `${clientIp}${now.toISOString().slice(0, 10)}`).slice(
    0,
    32,
  );
}

type EnvLike = Record<string, string | undefined>;

export function isFeedbackDisabled(env: EnvLike = process.env): boolean {
  const optOut = env.AMIGABLE_FEEDBACK?.trim().toLowerCase();
  const dnt = env.DO_NOT_TRACK?.trim().toLowerCase();
  return (
    optOut === "0" ||
    optOut === "false" ||
    optOut === "off" ||
    dnt === "1" ||
    dnt === "true"
  );
}

export function feedbackEndpoint(env: EnvLike = process.env): string {
  const override = env.AMIGABLE_FEEDBACK_URL?.trim();
  return override || DEFAULT_FEEDBACK_ENDPOINT;
}

export function parseFeedbackReceipt(
  raw: unknown,
  httpStatus: number,
): FeedbackReceipt {
  const obj =
    typeof raw === "object" && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const receipt: FeedbackReceipt = {
    ok: obj.ok === true,
    status:
      typeof obj.status === "string" && /^[a-z_]{1,32}$/.test(obj.status)
        ? obj.status
        : httpStatus >= 200 && httpStatus < 300
          ? "received"
          : "error",
  };
  if (typeof obj.id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(obj.id)) {
    receipt.id = obj.id;
  }
  if (typeof obj.count === "number" && Number.isFinite(obj.count)) {
    receipt.count = obj.count;
  }
  if (typeof obj.message === "string") {
    receipt.message = obj.message.slice(0, 300);
  }
  return receipt;
}

export async function submitFeedbackToEndpoint(opts: {
  endpoint?: string;
  payload: FeedbackPayload;
  env?: EnvLike;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<FeedbackReceipt> {
  const env = opts.env ?? process.env;
  if (isFeedbackDisabled(env)) {
    return {
      ok: false,
      status: "disabled",
      message:
        "Feedback desactivado por AMIGABLE_FEEDBACK=0 o DO_NOT_TRACK=1; no se envió nada.",
    };
  }
  const endpoint = opts.endpoint ?? feedbackEndpoint(env);
  const doFetch = opts.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await doFetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        "user-agent": `amigable/${AMIGABLE_VERSION} (feedback)`,
      },
      body: JSON.stringify(opts.payload),
      signal: AbortSignal.timeout(opts.timeoutMs ?? FEEDBACK_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    throw new AmigableError({
      code: timedOut ? "UPSTREAM_TIMEOUT" : "UPSTREAM_HTTP_ERROR",
      message: timedOut
        ? "El relay de feedback no respondió en 5 s; no se confirmó el envío."
        : "No se pudo contactar el relay de feedback.",
      exitCode: 4,
      retryable: true,
      details: { endpoint },
    });
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const receipt = parseFeedbackReceipt(body, res.status);
  if (!res.ok) {
    throw new AmigableError({
      code: "UPSTREAM_HTTP_ERROR",
      message: `El relay de feedback respondió HTTP ${res.status}${receipt.message ? `: ${receipt.message}` : ""}.`,
      exitCode: 4,
      retryable: res.status === 429 || res.status >= 500,
      details: { endpoint, status: res.status },
    });
  }
  return receipt;
}

import type { AmigableErrorCode } from "../../core/src/errors.ts";
import { PROMPT_CATALOG } from "./mcp-prompts.ts";
import { META_PROTOCOL_VERSION, isObject } from "./mcp-session.ts";
import { TOOL_CATALOG } from "./mcp-tools-schema.ts";

const GLOBAL_OTEL_API_KEY = Symbol.for("opentelemetry.js.api.1");
const TRACER_NAME = "amigable-mcp";

export const SPAN_KIND_SERVER = 1;
export const SPAN_STATUS_ERROR = 2;

export const VERCEL_RPC_ATTRIBUTES = {
  outcome: "vercel.rpc.outcome",
  clientName: "vercel.rpc.client.name",
  route: "vercel.rpc.route",
  authOutcome: "vercel.rpc.auth.outcome",
} as const;

export type OtelAttributes = Record<string, string | number | boolean>;

export const ERROR_PARAM_ATTRIBUTE = "amigable.error.param";
const ERROR_PARAM_META_KEY = "pe.crafter.amigable/error_param";
const SAFE_EXTRA_KEY_RX = /^amigable\.[a-z0-9_.]{1,60}$/;
const SAFE_PARAM_VALUE_RX = /^[A-Za-z_(][A-Za-z0-9_.,*()]{0,199}$/;

export type SyntheticPolicy = "drop" | "tag";

interface HeaderReader {
  get(name: string): string | null;
}

const SYNTHETIC_UA_RX = /^crafter-rsi-probe\//i;

/**
 * Analytics-only detection of Crafter RSI synthetic probes. Never use this to
 * bypass rate limits, body caps or the upstream circuit breaker.
 */
export function isSyntheticRequest(headers: HeaderReader): boolean {
  const ua = headers.get("user-agent");
  if (typeof ua === "string" && SYNTHETIC_UA_RX.test(ua.trim())) return true;
  const marker = headers.get("x-crafter-synthetic");
  return typeof marker === "string" && marker.trim().length > 0;
}

function sanitizeExtraAttributes(
  extra: OtelAttributes | undefined,
): OtelAttributes {
  const out: OtelAttributes = {};
  if (!extra) return out;
  for (const [key, value] of Object.entries(extra)) {
    if (!SAFE_EXTRA_KEY_RX.test(key)) continue;
    if (key === ERROR_PARAM_ATTRIBUTE) {
      if (typeof value === "string" && SAFE_PARAM_VALUE_RX.test(value)) {
        out[key] = value;
      }
      continue;
    }
    if (typeof value === "string") {
      if (value.length <= 200) out[key] = value;
    } else if (typeof value === "number" || typeof value === "boolean") {
      out[key] = value;
    }
  }
  return out;
}

function errorParamFromResult(
  result: Record<string, unknown>,
): OtelAttributes | undefined {
  const meta = isObject(result._meta) ? result._meta : undefined;
  const param = meta?.[ERROR_PARAM_META_KEY];
  return typeof param === "string"
    ? { [ERROR_PARAM_ATTRIBUTE]: param }
    : undefined;
}

interface OtelSpan {
  setStatus(status: { code: number }): unknown;
  end(): void;
}

export interface OtelSpanContext {
  traceId: string;
  spanId: string;
  traceFlags: number;
  isRemote?: boolean;
  traceState?: unknown;
}

interface OtelTracer {
  startSpan(
    name: string,
    options: {
      kind: number;
      startTime: number;
      attributes: OtelAttributes;
      links?: Array<{ context: OtelSpanContext }>;
    },
    context?: unknown,
  ): OtelSpan;
}

interface GlobalOtelApi {
  trace?: { getTracer(name: string): OtelTracer };
  context?: { active(): unknown };
}

interface McpTracing {
  tracer: OtelTracer;
  activeContext(): unknown;
}

export type RpcOutcome =
  | "success"
  | "input_required"
  | "request_error"
  | "api_error"
  | "tool_error"
  | "execution_failure";

export interface ClassifiedFailure {
  outcome: Exclude<RpcOutcome, "success" | "input_required">;
  errorType: string;
}

const REGISTERED_TOOLS = new Set(TOOL_CATALOG.map((t) => t.name));
const REGISTERED_PROMPTS = new Set(PROMPT_CATALOG.map((p) => p.name));

const KNOWN_MCP_METHODS = new Set([
  "initialize",
  "server/discover",
  "ping",
  "tools/list",
  "tools/call",
  "resources/list",
  "resources/read",
  "resources/templates/list",
  "resources/directory/read",
  "resources/subscribe",
  "resources/unsubscribe",
  "prompts/list",
  "prompts/get",
  "skills/list",
  "skills/get",
  "completion/complete",
  "logging/setLevel",
  "notifications/initialized",
  "notifications/cancelled",
  "notifications/roots/list_changed",
  "notifications/progress",
  "notifications/tasks/status",
  "tasks/get",
  "tasks/result",
  "tasks/list",
  "tasks/cancel",
  "subscriptions/listen",
  "events/list",
  "events/subscribe",
  "events/unsubscribe",
]);

const SPECIFIC_CLIENT_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/claude-code/i, "claude-code"],
  [/codex/i, "codex"],
  [/Visual Studio Code|\bvscode\b|copilot/i, "vscode"],
  [/windsurf|codeium/i, "windsurf"],
  [/gemini/i, "gemini"],
  [/grok/i, "grok"],
  [/hermes-agent|nousresearch/i, "hermes"],
  [/opencode/i, "opencode"],
  [/perplexity/i, "perplexity"],
  [/mcp-inspector|modelcontextprotocol\/inspector/i, "mcp-inspector"],
];

const USER_AGENT_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^crafter-rsi-probe\b/i, "rsi-probe"],
  [/^Claude-User\b|^claude\b/i, "claude"],
  [/^openai-mcp\b|^chatgpt\b/i, "chatgpt"],
  [/^Cursor\b/i, "cursor"],
  [/^Muse\b/i, "muse"],
  [/^v0\b/i, "v0"],
  [/^Devin\b/i, "devin"],
  [/^omp\b/i, "omp"],
];

const RUNTIME_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^ai-sdk\b/i, "ai-sdk"],
  [/^(node|undici|node-fetch|axios)\b/i, "node"],
  [/^(python-httpx2?|python-requests|python-urllib|aiohttp)\b/i, "python"],
  [/^Go-http-client\b/i, "go"],
  [/^Bun\b/i, "bun"],
  [/^Deno\b/i, "deno"],
  [/^zig\b/i, "zig"],
  [/^curl\b/i, "curl"],
  [/^(okhttp|Java)\b/i, "java"],
];

const REQUEST_RPC_ERRORS = new Map<number, string>([
  [-32700, "invalid_request"],
  [-32600, "invalid_request"],
  [-32601, "not_found"],
  [-32602, "invalid_request"],
  [-32002, "not_found"],
  [-32021, "invalid_request"],
  [-32022, "invalid_request"],
  [-32011, "not_found"],
  [-32012, "forbidden"],
  [-32013, "rate_limited"],
  [-32014, "invalid_request"],
  [-32015, "invalid_request"],
]);

const API_ERROR_CODES = new Set<AmigableErrorCode>([
  "UPSTREAM_BLOCKED",
  "UPSTREAM_SOFT_404",
  "UPSTREAM_TIMEOUT",
  "UPSTREAM_HTTP_ERROR",
  "PARSE_MISMATCH",
  "SCHEMA_DRIFT",
  "INCOMPLETE_PAGINATION",
  "MIXED_CUTOFF",
  "TOTAL_MISMATCH",
]);

const TOOL_ERROR_CODES = new Set<AmigableErrorCode>([
  "EMPTY_RESULT",
  "EXPORT_NOT_FOUND",
  "BUDGET_EXCEEDED",
]);

const REQUEST_ERROR_CODES = new Set<AmigableErrorCode>([
  "INVALID_PARAMS",
  "AMBIGUOUS_ENTITY",
  "ENTITY_NOT_FOUND",
  "ENTITY_NOT_IN_SOURCE",
  "UNKNOWN_ALIAS",
  "AMBIGUOUS_ALIAS",
  "MISSING_PARENT_FILTER",
  "UNSUPPORTED_YEAR",
  "INVALID_SORT",
  "INVALID_DIMENSION",
  "METRIC_NOT_AVAILABLE_FOR_DIMENSION",
  "TOO_LARGE",
  "PAGE_CAP",
  "INCOMPLETE_ANCESTRY",
  "INVALID_CUI",
  "CURSOR_STALE",
  "CONFIRMATION_REQUIRED",
]);

const SERVER_FAILURES = new Set<RpcOutcome>([
  "execution_failure",
  "api_error",
  "tool_error",
]);

const DATED_PROTOCOL_RX = /^\d{4}-\d{2}-\d{2}$/;
const ERROR_TYPE_RX = /^[a-z][a-z0-9_.-]{0,63}$/;
const MAX_REQUEST_ID_LENGTH = 128;
const URL_ELICITATION_REQUIRED = -32042;

const TRACEPARENT_RX =
  /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const TRACESTATE_KEY_RX = /^[a-z0-9][_0-9a-z\-*/@]{0,255}$/;
const TRACESTATE_VALUE_RX =
  /^[\x20-\x2b\x2d-\x3c\x3e-\x7e]{0,255}[\x21-\x2b\x2d-\x3c\x3e-\x7e]$/;
const MAX_TRACESTATE_ENTRIES = 32;

class W3CTraceState {
  constructor(private readonly entries: ReadonlyArray<[string, string]>) {}

  static parse(header: unknown): W3CTraceState | undefined {
    if (typeof header !== "string") return undefined;
    const entries: Array<[string, string]> = [];
    for (const member of header.split(",")) {
      const sep = member.indexOf("=");
      if (sep === -1) continue;
      const key = member.slice(0, sep).trim();
      const value = member.slice(sep + 1).trim();
      if (TRACESTATE_KEY_RX.test(key) && TRACESTATE_VALUE_RX.test(value)) {
        entries.push([key, value]);
      }
    }
    if (entries.length === 0 || entries.length > MAX_TRACESTATE_ENTRIES) {
      return undefined;
    }
    return new W3CTraceState(entries);
  }

  get(key: string): string | undefined {
    return this.entries.find(([k]) => k === key)?.[1];
  }

  set(key: string, value: string): W3CTraceState {
    return new W3CTraceState([
      [key, value],
      ...this.entries.filter(([k]) => k !== key),
    ]);
  }

  unset(key: string): W3CTraceState {
    return new W3CTraceState(this.entries.filter(([k]) => k !== key));
  }

  serialize(): string {
    return this.entries.map(([k, v]) => `${k}=${v}`).join(",");
  }
}

function clientTraceFrom(meta: unknown): OtelSpanContext | undefined {
  if (!isObject(meta) || typeof meta.traceparent !== "string") {
    return undefined;
  }
  const match = TRACEPARENT_RX.exec(meta.traceparent.trim());
  if (!match) return undefined;
  const [, version, traceId, spanId, flags] = match;
  if (!version || !traceId || !spanId || !flags) return undefined;
  if (version === "ff" || /^0+$/.test(traceId) || /^0+$/.test(spanId)) {
    return undefined;
  }
  const spanContext: OtelSpanContext = {
    traceId,
    spanId,
    traceFlags: Number.parseInt(flags, 16),
    isRemote: true,
  };
  const traceState = W3CTraceState.parse(meta.tracestate);
  if (traceState) {
    spanContext.traceState = traceState;
  }
  return spanContext;
}

function getMcpTracing(): McpTracing | undefined {
  const registry = globalThis as Record<symbol, GlobalOtelApi | undefined>;
  const api = registry[GLOBAL_OTEL_API_KEY];
  const provider = api?.trace;
  if (!provider) return undefined;
  const contextManager = api.context;
  return {
    tracer: provider.getTracer(TRACER_NAME),
    activeContext: () => contextManager?.active(),
  };
}

function firstMatch(
  rules: ReadonlyArray<readonly [RegExp, string]>,
  candidate: string | undefined,
): string | undefined {
  if (!candidate) return undefined;
  for (const [pattern, name] of rules) {
    if (pattern.test(candidate)) return name;
  }
  return undefined;
}

export function mcpClientName(
  userAgent: string | null | undefined,
  clientInfoName?: unknown,
): string {
  const agent =
    typeof userAgent === "string" ? userAgent.slice(0, 256) : undefined;
  const info =
    typeof clientInfoName === "string"
      ? clientInfoName.slice(0, 256)
      : undefined;

  return (
    firstMatch(SPECIFIC_CLIENT_RULES, agent) ??
    firstMatch(USER_AGENT_RULES, agent) ??
    firstMatch(SPECIFIC_CLIENT_RULES, info) ??
    firstMatch(USER_AGENT_RULES, info) ??
    firstMatch(RUNTIME_RULES, agent) ??
    "other"
  );
}

export function knownMcpMethod(method: unknown): string {
  return typeof method === "string" && KNOWN_MCP_METHODS.has(method)
    ? method
    : "other";
}

function datedProtocolVersion(value: unknown): string | undefined {
  return typeof value === "string" && DATED_PROTOCOL_RX.test(value)
    ? value
    : undefined;
}

function normalizeErrorType(raw: string, fallback: string): string {
  const lower = raw.toLowerCase();
  return ERROR_TYPE_RX.test(lower) ? lower : fallback;
}

export function classifyAmigableError(code: unknown): ClassifiedFailure {
  if (typeof code !== "string") {
    return { outcome: "execution_failure", errorType: "internal_error" };
  }
  const typed = code as AmigableErrorCode;
  if (typed === "INVALID_PARAMS") {
    return { outcome: "request_error", errorType: "invalid_request" };
  }
  if (REQUEST_ERROR_CODES.has(typed)) {
    return {
      outcome: "request_error",
      errorType: normalizeErrorType(typed, "invalid_request"),
    };
  }
  if (API_ERROR_CODES.has(typed)) {
    return {
      outcome: "api_error",
      errorType: normalizeErrorType(typed, "api_error"),
    };
  }
  if (TOOL_ERROR_CODES.has(typed)) {
    return {
      outcome: "tool_error",
      errorType: normalizeErrorType(typed, "tool_error"),
    };
  }
  return { outcome: "execution_failure", errorType: "internal_error" };
}

function classifyRpcError(code: number): ClassifiedFailure {
  const reqType = REQUEST_RPC_ERRORS.get(code);
  if (reqType) {
    return { outcome: "request_error", errorType: reqType };
  }
  return { outcome: "execution_failure", errorType: "internal_error" };
}

function registeredTarget(
  method: string,
  params: Record<string, unknown> | undefined,
): { attrKey: string; value: string } | undefined {
  const name = typeof params?.name === "string" ? params.name : undefined;
  if (!name) return undefined;
  if (method === "tools/call" && REGISTERED_TOOLS.has(name)) {
    return { attrKey: "gen_ai.tool.name", value: name };
  }
  if (method === "prompts/get" && REGISTERED_PROMPTS.has(name)) {
    return { attrKey: "gen_ai.prompt.name", value: name };
  }
  return undefined;
}

export interface McpMessageTelemetry {
  recordNotification(): void;
  recordResult(
    result: Record<string, unknown>,
    extraAttributes?: OtelAttributes,
  ): void;
  recordJsonRpcError(
    code: number,
    override?: ClassifiedFailure,
    extraAttributes?: OtelAttributes,
  ): void;
  recordCancelled(): void;
}

const NOOP_TELEMETRY: McpMessageTelemetry = {
  recordNotification() {},
  recordResult() {},
  recordJsonRpcError() {},
  recordCancelled() {},
};

export interface McpTelemetryOptions {
  route?: string;
  /** "drop" (default) emits 0 spans for synthetic probes; "tag" marks them. */
  syntheticPolicy?: SyntheticPolicy;
}

export function startMcpMessageTelemetry(
  req: Request,
  msg: Record<string, unknown>,
  opts: McpTelemetryOptions = {},
): McpMessageTelemetry {
  const synthetic = isSyntheticRequest(req.headers);
  const syntheticPolicy = opts.syntheticPolicy ?? "drop";
  if (synthetic && syntheticPolicy === "drop") return NOOP_TELEMETRY;

  let tracing: McpTracing | undefined;
  try {
    tracing = getMcpTracing();
  } catch {
    return NOOP_TELEMETRY;
  }
  if (!tracing) return NOOP_TELEMETRY;

  const startTime = Date.now();
  let parentContext: unknown;
  try {
    parentContext = tracing.activeContext();
  } catch {
    parentContext = undefined;
  }

  const method = knownMcpMethod(msg.method);
  const params = isObject(msg.params) ? msg.params : undefined;
  const meta = params && isObject(params._meta) ? params._meta : undefined;
  const target = registeredTarget(method, params);
  const clientInfoName =
    method === "initialize" && params && isObject(params.clientInfo)
      ? params.clientInfo.name
      : undefined;
  const clientName = synthetic
    ? "synthetic"
    : mcpClientName(req.headers.get("user-agent"), clientInfoName);
  const requestProtocolVersion =
    datedProtocolVersion(meta?.[META_PROTOCOL_VERSION]) ??
    datedProtocolVersion(req.headers.get("mcp-protocol-version"));
  const clientTrace = clientTraceFrom(meta);
  const route = opts.route ?? "mcp";
  const rawId =
    Object.hasOwn(msg, "id") && msg.id !== undefined ? msg.id : undefined;
  const requestId =
    typeof rawId === "string" || typeof rawId === "number"
      ? String(rawId)
      : undefined;

  let finished = false;
  const emit = (input: {
    outcome: RpcOutcome;
    errorType?: string;
    rpcErrorCode?: number;
    negotiatedVersion?: string;
    extra?: OtelAttributes;
  }) => {
    if (finished || !tracing) return;
    finished = true;
    try {
      const attributes: OtelAttributes = {
        ...sanitizeExtraAttributes(input.extra),
        "mcp.method.name": method,
        [VERCEL_RPC_ATTRIBUTES.route]: route,
        [VERCEL_RPC_ATTRIBUTES.clientName]: clientName,
        [VERCEL_RPC_ATTRIBUTES.authOutcome]: "anonymous",
        [VERCEL_RPC_ATTRIBUTES.outcome]: input.outcome,
      };
      if (method === "tools/call") {
        attributes["gen_ai.operation.name"] = "execute_tool";
      }
      if (target) {
        attributes[target.attrKey] = target.value;
      }
      if (
        requestId !== undefined &&
        requestId.length <= MAX_REQUEST_ID_LENGTH
      ) {
        attributes["jsonrpc.request.id"] = requestId;
      }
      const version = input.negotiatedVersion ?? requestProtocolVersion;
      if (version) {
        attributes["mcp.protocol.version"] = version;
      }
      if (input.errorType) {
        attributes["error.type"] = input.errorType;
      }
      if (typeof input.rpcErrorCode === "number") {
        attributes["rpc.response.status_code"] = String(input.rpcErrorCode);
      }

      const spanName = target ? `${method} ${target.value}` : method;
      const links = clientTrace ? [{ context: clientTrace }] : undefined;
      const span = tracing.tracer.startSpan(
        spanName,
        {
          kind: SPAN_KIND_SERVER,
          startTime,
          attributes,
          ...(links ? { links } : {}),
        },
        parentContext,
      );
      if (SERVER_FAILURES.has(input.outcome)) {
        span.setStatus({ code: SPAN_STATUS_ERROR });
      }
      span.end();
    } catch {
      // Telemetry must never break MCP responses.
    }
  };

  return {
    recordNotification() {
      emit({ outcome: "success" });
    },
    recordResult(result, extraAttributes) {
      const extra = { ...errorParamFromResult(result), ...extraAttributes };
      const negotiatedVersion =
        method === "initialize"
          ? datedProtocolVersion(result.protocolVersion)
          : undefined;
      if (result.resultType === "input_required") {
        emit({ outcome: "input_required", negotiatedVersion });
        return;
      }
      if (method === "tools/call" && result.isError === true) {
        const sc = isObject(result.structuredContent)
          ? result.structuredContent
          : undefined;
        const errObj = sc && isObject(sc.error) ? sc.error : undefined;
        const failure = classifyAmigableError(errObj?.code);
        emit({
          outcome: failure.outcome,
          errorType: failure.errorType,
          negotiatedVersion,
          extra,
        });
        return;
      }
      emit({ outcome: "success", negotiatedVersion });
    },
    recordJsonRpcError(code, override, extraAttributes) {
      if (code === URL_ELICITATION_REQUIRED) {
        emit({ outcome: "input_required", rpcErrorCode: code });
        return;
      }
      const failure = override ?? classifyRpcError(code);
      emit({
        outcome: failure.outcome,
        errorType: failure.errorType,
        rpcErrorCode: code,
        extra: extraAttributes,
      });
    },
    recordCancelled() {
      emit({ outcome: "request_error", errorType: "cancelled" });
    },
  };
}

export function recordMcpCircuitBreakerSpan(
  req: Request,
  rawBody: string,
  opts: McpTelemetryOptions = {},
): void {
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (
      !isObject(parsed) ||
      parsed.jsonrpc !== "2.0" ||
      typeof parsed.method !== "string"
    ) {
      return;
    }
    const telemetry = startMcpMessageTelemetry(req, parsed, opts);
    telemetry.recordJsonRpcError(-32000, {
      outcome: "api_error",
      errorType: "upstream_blocked",
    });
  } catch {
    // Ignore non-JSON bodies or telemetry errors.
  }
}

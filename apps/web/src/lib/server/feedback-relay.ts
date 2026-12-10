import {
  AmigableError,
  FEEDBACK_SURFACES,
  type FeedbackPayload,
  type FeedbackReceipt,
  type FeedbackSurface,
  hashFeedbackIp,
  normalizeFeedbackInput,
  parseFeedbackReceipt,
  signFeedbackPayload,
} from "@amigable/core";

export const FEEDBACK_MAX_BODY_BYTES = 16 * 1024;
export const DEFAULT_RSI_FEEDBACK_URL =
  "https://rsi.crafter.run/api/ingest/feedback";
const RSI_APP_ID = "amigable";
const FORWARD_TIMEOUT_MS = 5_000;

// Best-effort per-instance burst guard; the durable limiter lives in RSI (Neon).
const BURST_WINDOW_MS = 10 * 60_000;
const BURST_MAX_PER_IP = 5;
const BURST_MAX_ENTRIES = 5_000;
const burstBuckets = new Map<string, { count: number; resetAt: number }>();

export interface RelayResponseBody extends FeedbackReceipt {
  error?: { code: string; message: string };
}

export interface RelayResult {
  status: number;
  body: RelayResponseBody;
  headers?: Record<string, string>;
}

export interface RelayContext {
  clientIp: string;
  surface?: FeedbackSurface;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  now?: Date;
}

export function clientIpFrom(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

export function checkFeedbackBurst(
  clientIp: string,
  nowMs: number = Date.now(),
): { ok: boolean; retryAfter: number } {
  if (burstBuckets.size > BURST_MAX_ENTRIES) {
    for (const [key, bucket] of burstBuckets) {
      if (bucket.resetAt <= nowMs) burstBuckets.delete(key);
    }
  }
  const current = burstBuckets.get(clientIp);
  if (!current || current.resetAt <= nowMs) {
    burstBuckets.set(clientIp, { count: 1, resetAt: nowMs + BURST_WINDOW_MS });
    return { ok: true, retryAfter: 0 };
  }
  if (current.count >= BURST_MAX_PER_IP) {
    return {
      ok: false,
      retryAfter: Math.max(1, Math.ceil((current.resetAt - nowMs) / 1000)),
    };
  }
  current.count += 1;
  return { ok: true, retryAfter: 0 };
}

export function resetFeedbackBurstGuard(): void {
  burstBuckets.clear();
}

function fail(
  status: number,
  code: string,
  message: string,
  headers?: Record<string, string>,
): RelayResult {
  return {
    status,
    body: { ok: false, status: code.toLowerCase(), error: { code, message } },
    ...(headers ? { headers } : {}),
  };
}

function pickSurface(raw: unknown, fallback: FeedbackSurface): FeedbackSurface {
  return typeof raw === "string" &&
    (FEEDBACK_SURFACES as readonly string[]).includes(raw)
    ? (raw as FeedbackSurface)
    : fallback;
}

/**
 * Validates, sanitizes, redacts and HMAC-signs a feedback report, then forwards
 * it to RSI. Shared by POST /api/feedback and the remote MCP submit_feedback
 * tool (in-process, no extra HTTP hop).
 */
export async function relayFeedback(
  raw: unknown,
  ctx: RelayContext,
): Promise<RelayResult> {
  const now = ctx.now ?? new Date();
  const burst = checkFeedbackBurst(ctx.clientIp, now.getTime());
  if (!burst.ok) {
    return fail(
      429,
      "RATE_LIMITED",
      "Demasiados reportes desde esta conexión. Intenta más tarde.",
      { "Retry-After": String(burst.retryAfter) },
    );
  }

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return fail(400, "INVALID_PARAMS", "El cuerpo debe ser un objeto JSON.");
  }
  const input = raw as Record<string, unknown>;

  let payload: FeedbackPayload;
  try {
    payload = normalizeFeedbackInput(
      {
        type: input.type,
        tool: input.tool,
        note: input.note,
        task: input.task,
        expected: input.expected,
        actual: input.actual,
        impact: input.impact,
        queryContext: input.queryContext,
        errorCode: input.errorCode,
        asOf: input.asOf,
        model: input.model,
        requestId: input.requestId,
        userConfirmed: input.userConfirmed,
      },
      { surface: pickSurface(input.surface, ctx.surface ?? "cli") },
    );
  } catch (err) {
    if (err instanceof AmigableError) {
      return fail(400, err.code, err.message);
    }
    return fail(400, "INVALID_PARAMS", "Reporte inválido.");
  }

  if (payload.userConfirmed !== true) {
    return fail(
      400,
      "CONFIRMATION_REQUIRED",
      "El reporte requiere userConfirmed: true (consentimiento explícito del usuario).",
    );
  }

  const env = ctx.env ?? process.env;
  const key = env.RSI_FEEDBACK_KEY?.trim();
  const url = env.RSI_FEEDBACK_URL?.trim() || DEFAULT_RSI_FEEDBACK_URL;
  if (!key) {
    return fail(
      503,
      "UNCONFIGURED",
      "El relay de feedback no está configurado en este despliegue.",
    );
  }

  const forwardBody = JSON.stringify({
    ...payload,
    version: payload.appVersion,
    ipHash: hashFeedbackIp(key, ctx.clientIp, now),
    receivedAt: now.toISOString(),
  });
  const ts = Math.floor(now.getTime() / 1000);

  let res: Response;
  try {
    res = await (ctx.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-rsi-app": RSI_APP_ID,
        "x-rsi-timestamp": String(ts),
        "x-rsi-signature": signFeedbackPayload(key, ts, forwardBody),
      },
      body: forwardBody,
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS),
    });
  } catch {
    return fail(
      502,
      "RELAY_UNAVAILABLE",
      "No se pudo entregar el reporte. Intenta más tarde.",
    );
  }

  let upstream: unknown = null;
  try {
    upstream = await res.json();
  } catch {
    upstream = null;
  }
  const receipt = parseFeedbackReceipt(upstream, res.status);

  if (res.status === 429) {
    return fail(
      429,
      "RATE_LIMITED",
      "Límite diario de reportes alcanzado. Intenta mañana.",
      { "Retry-After": res.headers.get("retry-after") ?? "3600" },
    );
  }
  if (!res.ok) {
    return fail(
      502,
      "UPSTREAM_ERROR",
      `El receptor de reportes respondió HTTP ${res.status}.`,
    );
  }

  return {
    status: 200,
    body: {
      ok: true,
      status: receipt.status,
      ...(receipt.id ? { id: receipt.id } : {}),
      ...(receipt.count !== undefined ? { count: receipt.count } : {}),
    },
  };
}

/** Adapter for handleMcpWebRequest({ feedbackHandler }). */
export function mcpFeedbackHandler(clientIp: string) {
  return async (payload: FeedbackPayload): Promise<FeedbackReceipt> => {
    const result = await relayFeedback(payload, { clientIp, surface: "mcp" });
    return {
      ok: result.body.ok,
      status: result.body.status,
      ...(result.body.id ? { id: result.body.id } : {}),
      ...(result.body.count !== undefined ? { count: result.body.count } : {}),
      ...(result.body.error ? { message: result.body.error.message } : {}),
    };
  };
}

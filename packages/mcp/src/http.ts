import { createServer } from "node:http";
import { dispatchMcpRequest } from "./mcp-dispatch.ts";
import type { FeedbackHandler } from "./mcp-feedback.ts";
import { McpSession, ProtocolError, isObject } from "./mcp-session.ts";
import {
  ERROR_PARAM_ATTRIBUTE,
  type SyntheticPolicy,
  isSyntheticRequest,
  recordMcpCircuitBreakerSpan,
  startMcpMessageTelemetry,
} from "./mcp-telemetry.ts";

export { isSyntheticRequest, recordMcpCircuitBreakerSpan };
export type { FeedbackHandler, SyntheticPolicy };

export interface McpWebRequestOptions {
  /** In-process relay for submit_feedback (remote MCP); defaults to HTTPS relay. */
  feedbackHandler?: FeedbackHandler;
  /** Analytics-only handling of synthetic probes (default "drop"). */
  syntheticPolicy?: SyntheticPolicy;
}

function protocolErrorParam(
  err: ProtocolError,
): Record<string, string> | undefined {
  const param = isObject(err.data) ? err.data.param : undefined;
  return typeof param === "string"
    ? { [ERROR_PARAM_ATTRIBUTE]: param }
    : undefined;
}

const MAX_BODY_BYTES = 1 * 1024 * 1024; // 1 MB cap

function isAllowedLocalHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.split(":")[0]?.toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

function isAllowedOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return true; // Non-browser MCP clients omit Origin
  try {
    const u = new URL(originHeader);
    return (
      u.hostname === "127.0.0.1" ||
      u.hostname === "localhost" ||
      u.hostname === "::1"
    );
  } catch {
    return false;
  }
}

function isRequestId(value: unknown): value is string | number {
  return (
    typeof value === "string" ||
    (typeof value === "number" && Number.isSafeInteger(value))
  );
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, DELETE, OPTIONS",
  "access-control-allow-headers":
    "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id",
  "access-control-expose-headers": "Mcp-Session-Id, MCP-Protocol-Version",
};

function jsonRpcResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json", ...CORS_HEADERS },
  });
}

/**
 * Web-standard stateless Streamable HTTP MCP handler speaking both MCP 2026-07-28
 * (server/discover, stateless _meta, SEP-2640 Skills over MCP) and legacy 2025-11-25..2024-11-05.
 * Mounted directly in Next.js (`apps/web/src/app/mcp/route.ts`) and local `amigable mcp --http`.
 */
export async function handleMcpWebRequest(
  req: Request,
  opts: McpWebRequestOptions = {},
): Promise<Response> {
  const telemetryOpts = { syntheticPolicy: opts.syntheticPolicy };
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: { ...CORS_HEADERS, "access-control-max-age": "86400" },
    });
  }

  if (req.method === "GET") {
    return new Response(
      JSON.stringify({
        error: "METHOD_NOT_ALLOWED",
        message:
          "Este endpoint MCP Streamable HTTP opera en modo JSON stateless por POST /mcp (sin stream SSE persistente en GET).",
      }),
      {
        status: 405,
        headers: {
          "content-type": "application/json",
          allow: "POST, DELETE, OPTIONS",
          ...CORS_HEADERS,
        },
      },
    );
  }

  if (req.method === "DELETE") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "METHOD_NOT_ALLOWED" }), {
      status: 405,
      headers: {
        "content-type": "application/json",
        allow: "POST, DELETE, OPTIONS",
        ...CORS_HEADERS,
      },
    });
  }

  const contentLength = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonRpcResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Payload exceeds 1 MiB limit" },
      },
      413,
    );
  }

  const rawBuf = Buffer.from(await req.arrayBuffer());
  if (rawBuf.byteLength > MAX_BODY_BYTES) {
    return jsonRpcResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Payload exceeds 1 MiB limit" },
      },
      413,
    );
  }

  let bodyText: string;
  try {
    bodyText = new TextDecoder("utf-8", { fatal: true }).decode(rawBuf);
  } catch {
    return jsonRpcResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid UTF-8" },
      },
      400,
    );
  }

  let msg: unknown;
  try {
    msg = JSON.parse(bodyText);
  } catch {
    return jsonRpcResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON" },
      },
      400,
    );
  }

  if (
    !isObject(msg) ||
    msg.jsonrpc !== "2.0" ||
    typeof msg.method !== "string"
  ) {
    const id = isObject(msg) && isRequestId(msg.id) ? msg.id : null;
    return jsonRpcResponse(
      {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32600,
          message:
            "Invalid Request: expected JSON-RPC 2.0 object with string method",
        },
      },
      400,
    );
  }

  // Client notifications (e.g. notifications/initialized, notifications/cancelled) -> 202 Accepted
  if (!Object.hasOwn(msg, "id") || msg.id === undefined) {
    startMcpMessageTelemetry(req, msg, telemetryOpts).recordNotification();
    return new Response(null, { status: 202 });
  }

  if (!isRequestId(msg.id)) {
    return jsonRpcResponse(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: "Invalid Request: id must be a string or safe integer",
        },
      },
      400,
    );
  }

  const id = msg.id;
  const session = new McpSession();
  const telemetry = startMcpMessageTelemetry(req, msg, telemetryOpts);
  try {
    const result = await dispatchMcpRequest(session, msg.method, msg.params, {
      signal: req.signal,
      feedbackHandler: opts.feedbackHandler,
    });
    telemetry.recordResult(result);
    return jsonRpcResponse({ jsonrpc: "2.0", id, result }, 200);
  } catch (err) {
    if (err instanceof ProtocolError) {
      telemetry.recordJsonRpcError(
        err.code,
        undefined,
        protocolErrorParam(err),
      );
      return jsonRpcResponse(
        {
          jsonrpc: "2.0",
          id,
          error: {
            code: err.code,
            message: err.message,
            ...(err.data !== undefined ? { data: err.data } : {}),
          },
        },
        200,
      );
    }
    if (
      req.signal.aborted ||
      (err instanceof Error && err.name === "AbortError")
    ) {
      telemetry.recordCancelled();
    } else {
      telemetry.recordJsonRpcError(-32603);
    }
    return jsonRpcResponse(
      {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : String(err),
        },
      },
      200,
    );
  }
}

export async function startMcpHttp(port = 8787): Promise<void> {
  const httpServer = createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const urlPath = (req.url ?? "/").split("?")[0];

    if (!isAllowedLocalHost(req.headers.host)) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          error: "FORBIDDEN_HOST",
          message: "Host no permitido (solo 127.0.0.1/localhost).",
        }),
      );
      return;
    }
    if (!isAllowedOrigin(req.headers.origin)) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          error: "FORBIDDEN_ORIGIN",
          message: "Origin externo rechazado por seguridad DNS-rebinding.",
        }),
      );
      return;
    }

    if (urlPath === "/health" && method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          server: "amigable-mef-peru",
          transport: "http",
          protocol: "2026-07-28",
          extensions: ["io.modelcontextprotocol/skills"],
        }),
      );
      return;
    }

    if (urlPath !== "/mcp") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(
        JSON.stringify({ error: "NOT_FOUND", endpoints: ["/mcp", "/health"] }),
      );
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let tooLarge = false;
    await new Promise<void>((resolve) => {
      req.on("data", (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_BODY_BYTES) {
          tooLarge = true;
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolve());
      req.on("close", () => resolve());
    });

    if (tooLarge) {
      res.writeHead(413, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "PAYLOAD_TOO_LARGE" }));
      return;
    }

    const bodyBuf = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string") headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(", "));
    }

    const webReq = new Request(`http://127.0.0.1:${port}${req.url ?? "/mcp"}`, {
      method,
      headers,
      body: method === "POST" ? bodyBuf : undefined,
    });

    const response = await handleMcpWebRequest(webReq);
    const outHeaders: Record<string, string> = {};
    response.headers.forEach((v, k) => {
      outHeaders[k] = v;
    });
    const outBuf = Buffer.from(await response.arrayBuffer());
    res.writeHead(response.status, outHeaders);
    res.end(outBuf);
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(port, "127.0.0.1", () => {
      process.stderr.write(
        `amigable MCP HTTP (2026-07-28 + SEP-2640 skills) escuchando en http://127.0.0.1:${port}/mcp\n`,
      );
      resolve();
    });
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? "8787");
  startMcpHttp(port).catch((err) => {
    process.stderr.write(`Fatal MCP HTTP error: ${String(err)}\n`);
    process.exit(1);
  });
}

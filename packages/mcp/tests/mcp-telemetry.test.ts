import { afterEach, describe, expect, test } from "bun:test";
import {
  handleMcpWebRequest,
  recordMcpCircuitBreakerSpan,
} from "../src/http.ts";
import {
  META_CLIENT_CAPABILITIES,
  META_PROTOCOL_VERSION,
  MODERN_PROTOCOL_VERSION,
} from "../src/mcp-session.ts";
import {
  SPAN_KIND_SERVER,
  SPAN_STATUS_ERROR,
  VERCEL_RPC_ATTRIBUTES,
  classifyAmigableError,
  knownMcpMethod,
  mcpClientName,
} from "../src/mcp-telemetry.ts";

const GLOBAL_OTEL_API_KEY = Symbol.for("opentelemetry.js.api.1");

interface RecordedSpan {
  name: string;
  kind: number;
  startTime: number;
  attributes: Record<string, string | number | boolean>;
  links?: Array<{ context: Record<string, unknown> }>;
  parentContext: unknown;
  status?: { code: number };
  ended: boolean;
}

const MODERN_META = {
  [META_PROTOCOL_VERSION]: MODERN_PROTOCOL_VERSION,
  [META_CLIENT_CAPABILITIES]: {},
};

function installMockOtel(activeContextValue: unknown = { mockParent: true }) {
  const spans: RecordedSpan[] = [];
  const registry = globalThis as Record<symbol, unknown>;
  const prev = registry[GLOBAL_OTEL_API_KEY];

  registry[GLOBAL_OTEL_API_KEY] = {
    trace: {
      getTracer(_name: string) {
        return {
          startSpan(
            name: string,
            options: {
              kind: number;
              startTime: number;
              attributes: Record<string, string | number | boolean>;
              links?: Array<{ context: Record<string, unknown> }>;
            },
            parentContext?: unknown,
          ) {
            const rec: RecordedSpan = {
              name,
              kind: options.kind,
              startTime: options.startTime,
              attributes: { ...options.attributes },
              links: options.links,
              parentContext,
              ended: false,
            };
            spans.push(rec);
            return {
              setStatus(status: { code: number }) {
                rec.status = status;
              },
              end() {
                rec.ended = true;
              },
            };
          },
        };
      },
    },
    context: {
      active() {
        return activeContextValue;
      },
    },
  };

  return {
    spans,
    restore() {
      if (prev === undefined) {
        delete registry[GLOBAL_OTEL_API_KEY];
      } else {
        registry[GLOBAL_OTEL_API_KEY] = prev;
      }
    },
  };
}

let cleanup: (() => void) | undefined;

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

describe("MCP OpenTelemetry observability spans", () => {
  test("emits standard SERVER span for registered tools/call with client and protocol attributes", async () => {
    const parentCtx = { req: "http-root" };
    const otel = installMockOtel(parentCtx);
    cleanup = otel.restore;

    const res = await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "Claude-User/1.0 (sensitive-token-should-not-leak)",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 42,
          method: "tools/call",
          params: {
            name: "search_entity",
            arguments: { query: "minsa" },
            _meta: {
              ...MODERN_META,
              traceparent:
                "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
              tracestate: "congo=t61rcWkgMzE",
            },
          },
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(otel.spans).toHaveLength(1);
    const span = otel.spans[0];
    expect(span?.name).toBe("tools/call search_entity");
    expect(span?.kind).toBe(SPAN_KIND_SERVER);
    expect(span?.ended).toBe(true);
    expect(span?.status).toBeUndefined();
    expect(span?.parentContext).toBe(parentCtx);
    expect(span?.attributes).toEqual({
      "mcp.method.name": "tools/call",
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.tool.name": "search_entity",
      "jsonrpc.request.id": "42",
      "mcp.protocol.version": MODERN_PROTOCOL_VERSION,
      [VERCEL_RPC_ATTRIBUTES.route]: "mcp",
      [VERCEL_RPC_ATTRIBUTES.clientName]: "claude",
      [VERCEL_RPC_ATTRIBUTES.authOutcome]: "anonymous",
      [VERCEL_RPC_ATTRIBUTES.outcome]: "success",
    });
    expect(span?.links).toHaveLength(1);
    expect(span?.links?.[0]?.context.traceId).toBe(
      "4bf92f3577b34da6a3ce929d0e0e4736",
    );
    expect(span?.links?.[0]?.context.spanId).toBe("00f067aa0ba902b7");
  });

  test("omits gen_ai.tool.name for unregistered tools and marks JSON-RPC -32602 as request_error", async () => {
    const otel = installMockOtel();
    cleanup = otel.restore;

    const res = await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "Cursor/0.49",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "req-unreg",
          method: "tools/call",
          params: { name: "attacker_injected_tool", arguments: {} },
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(otel.spans).toHaveLength(1);
    const span = otel.spans[0];
    expect(span?.name).toBe("tools/call");
    expect(span?.attributes["gen_ai.tool.name"]).toBeUndefined();
    expect(span?.attributes[VERCEL_RPC_ATTRIBUTES.clientName]).toBe("cursor");
    expect(span?.attributes[VERCEL_RPC_ATTRIBUTES.outcome]).toBe(
      "request_error",
    );
    expect(span?.attributes["error.type"]).toBe("invalid_request");
    expect(span?.attributes["rpc.response.status_code"]).toBe("-32602");
    expect(span?.status).toBeUndefined();
  });

  test("classifies invalid tool arguments as request_error with registered tool name", async () => {
    const otel = installMockOtel();
    cleanup = otel.restore;

    const res = await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "user-agent": "openai-mcp/1.0",
          "mcp-protocol-version": "2025-11-25",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 7,
          method: "tools/call",
          params: { name: "search_entity", arguments: { query: "" } },
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(otel.spans).toHaveLength(1);
    const span = otel.spans[0];
    expect(span?.name).toBe("tools/call search_entity");
    expect(span?.attributes["gen_ai.tool.name"]).toBe("search_entity");
    expect(span?.attributes["mcp.protocol.version"]).toBe("2025-11-25");
    expect(span?.attributes[VERCEL_RPC_ATTRIBUTES.clientName]).toBe("chatgpt");
    expect(span?.attributes[VERCEL_RPC_ATTRIBUTES.outcome]).toBe(
      "request_error",
    );
    expect(span?.attributes["error.type"]).toBe("invalid_request");
    expect(span?.status).toBeUndefined();
  });

  test("records prompts/get target only for registered prompts and handles SEP-2640 + unknown methods", async () => {
    const otel = installMockOtel();
    cleanup = otel.restore;

    await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "prompts/get",
          params: {
            name: "auditoria_entidad",
            arguments: { entidad: "MINSA" },
          },
        }),
      }),
    );

    await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "skills/list",
          params: { _meta: MODERN_META },
        }),
      }),
    );

    await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "custom/unknown_method",
          params: {},
        }),
      }),
    );

    expect(otel.spans).toHaveLength(3);
    expect(otel.spans[0]?.name).toBe("prompts/get auditoria_entidad");
    expect(otel.spans[0]?.attributes["gen_ai.prompt.name"]).toBe(
      "auditoria_entidad",
    );

    expect(otel.spans[1]?.name).toBe("skills/list");
    expect(otel.spans[1]?.attributes["mcp.method.name"]).toBe("skills/list");

    expect(otel.spans[2]?.name).toBe("other");
    expect(otel.spans[2]?.attributes["mcp.method.name"]).toBe("other");
    expect(otel.spans[2]?.attributes["error.type"]).toBe("not_found");
    expect(otel.spans[2]?.attributes["rpc.response.status_code"]).toBe(
      "-32601",
    );
  });

  test("records notification spans without request ID and emits zero spans for non-MCP HTTP requests", async () => {
    const otel = installMockOtel();
    cleanup = otel.restore;

    await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", { method: "GET" }),
    );
    await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", { method: "OPTIONS" }),
    );
    await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", { method: "DELETE" }),
    );
    await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", {
        method: "POST",
        body: "{not-json",
      }),
    );
    expect(otel.spans).toHaveLength(0);

    const notifRes = await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }),
      }),
    );
    expect(notifRes.status).toBe(202);
    expect(otel.spans).toHaveLength(1);
    expect(otel.spans[0]?.name).toBe("notifications/initialized");
    expect(otel.spans[0]?.attributes["jsonrpc.request.id"]).toBeUndefined();
    expect(otel.spans[0]?.attributes[VERCEL_RPC_ATTRIBUTES.outcome]).toBe(
      "success",
    );
  });

  test("records upstream circuit breaker rejections as api_error with ERROR span status", () => {
    const otel = installMockOtel();
    cleanup = otel.restore;

    const req = new Request("https://amigable.crafter.ing/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "claude-code/2.1.0",
      },
    });
    recordMcpCircuitBreakerSpan(
      req,
      JSON.stringify({
        jsonrpc: "2.0",
        id: 99,
        method: "tools/call",
        params: { name: "query_budget", arguments: { entity: "MINSA" } },
      }),
    );

    expect(otel.spans).toHaveLength(1);
    const span = otel.spans[0];
    expect(span?.name).toBe("tools/call query_budget");
    expect(span?.attributes["gen_ai.tool.name"]).toBe("query_budget");
    expect(span?.attributes[VERCEL_RPC_ATTRIBUTES.clientName]).toBe(
      "claude-code",
    );
    expect(span?.attributes[VERCEL_RPC_ATTRIBUTES.outcome]).toBe("api_error");
    expect(span?.attributes["error.type"]).toBe("upstream_blocked");
    expect(span?.attributes["rpc.response.status_code"]).toBe("-32000");
    expect(span?.status).toEqual({ code: SPAN_STATUS_ERROR });
    expect(span?.ended).toBe(true);
  });

  test("maps client names, methods, and AmigableError codes into bounded vocabularies", () => {
    expect(mcpClientName("claude-code/1.2.0")).toBe("claude-code");
    expect(mcpClientName("Claude-User/1.0")).toBe("claude");
    expect(mcpClientName("openai-mcp/2.0")).toBe("chatgpt");
    expect(mcpClientName("codex-cli/0.5")).toBe("codex");
    expect(mcpClientName("Cursor/0.50")).toBe("cursor");
    expect(mcpClientName("undici", "Cursor")).toBe("cursor");
    expect(mcpClientName("curl/8.7.1")).toBe("curl");
    expect(mcpClientName("python-httpx/0.28")).toBe("python");
    expect(mcpClientName("SomeCustomScraper/9.9")).toBe("other");

    expect(knownMcpMethod("skills/list")).toBe("skills/list");
    expect(knownMcpMethod("resources/directory/read")).toBe(
      "resources/directory/read",
    );
    expect(knownMcpMethod("evil/method")).toBe("other");

    expect(classifyAmigableError("INVALID_PARAMS")).toEqual({
      outcome: "request_error",
      errorType: "invalid_request",
    });
    expect(classifyAmigableError("ENTITY_NOT_FOUND")).toEqual({
      outcome: "request_error",
      errorType: "entity_not_found",
    });
    expect(classifyAmigableError("UPSTREAM_TIMEOUT")).toEqual({
      outcome: "api_error",
      errorType: "upstream_timeout",
    });
    expect(classifyAmigableError("EMPTY_RESULT")).toEqual({
      outcome: "tool_error",
      errorType: "empty_result",
    });
    expect(classifyAmigableError("INTERNAL_ERROR")).toEqual({
      outcome: "execution_failure",
      errorType: "internal_error",
    });
  });

  test("a throwing tracer provider never breaks MCP HTTP responses", async () => {
    const registry = globalThis as Record<symbol, unknown>;
    const prev = registry[GLOBAL_OTEL_API_KEY];
    registry[GLOBAL_OTEL_API_KEY] = {
      trace: {
        getTracer() {
          throw new Error("broken tracer");
        },
      },
    };
    cleanup = () => {
      if (prev === undefined) delete registry[GLOBAL_OTEL_API_KEY];
      else registry[GLOBAL_OTEL_API_KEY] = prev;
    };

    const res = await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { result: Record<string, unknown> };
    expect(json.result).toEqual({});
  });
});

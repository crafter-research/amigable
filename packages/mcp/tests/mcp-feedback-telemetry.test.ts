import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  DIMENSION_KEYS,
  FEEDBACK_TOOL_NAMES,
  type FeedbackPayload,
  PACKAGE_ROOT,
  getBundledSkill,
} from "../../core/src/index.ts";
import { handleMcpWebRequest } from "../src/http.ts";
import {
  ERROR_PARAM_META_KEY,
  coerceToolArgs,
  dispatchMcpRequest,
} from "../src/mcp-dispatch.ts";
import {
  META_CLIENT_CAPABILITIES,
  META_PROTOCOL_VERSION,
  MODERN_PROTOCOL_VERSION,
  McpSession,
  SERVER_INSTRUCTIONS,
} from "../src/mcp-session.ts";
import {
  ERROR_PARAM_ATTRIBUTE,
  VERCEL_RPC_ATTRIBUTES,
  isSyntheticRequest,
  mcpClientName,
} from "../src/mcp-telemetry.ts";
import { TOOL_CATALOG } from "../src/mcp-tools-schema.ts";

const MODERN_META = {
  [META_PROTOCOL_VERSION]: MODERN_PROTOCOL_VERSION,
  [META_CLIENT_CAPABILITIES]: {},
};

const GLOBAL_OTEL_API_KEY = Symbol.for("opentelemetry.js.api.1");

interface RecordedSpan {
  name: string;
  attributes: Record<string, string | number | boolean>;
}

function installMockOtel() {
  const spans: RecordedSpan[] = [];
  const registry = globalThis as Record<symbol, unknown>;
  const prev = registry[GLOBAL_OTEL_API_KEY];
  registry[GLOBAL_OTEL_API_KEY] = {
    trace: {
      getTracer() {
        return {
          startSpan(
            name: string,
            options: { attributes: Record<string, string | number | boolean> },
          ) {
            spans.push({ name, attributes: { ...options.attributes } });
            return { setStatus() {}, end() {} };
          },
        };
      },
    },
    context: { active: () => undefined },
  };
  return {
    spans,
    restore() {
      if (prev === undefined) delete registry[GLOBAL_OTEL_API_KEY];
      else registry[GLOBAL_OTEL_API_KEY] = prev;
    },
  };
}

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

async function callTool(
  name: string,
  args: unknown,
  runtime: Parameters<typeof dispatchMcpRequest>[3] = {},
) {
  const res = await dispatchMcpRequest(
    new McpSession(),
    "tools/call",
    { name, arguments: args, _meta: MODERN_META },
    runtime,
  );
  return res as {
    isError?: boolean;
    content: Array<{ text: string }>;
    structuredContent: Record<string, unknown> & {
      error?: {
        code: string;
        message: string;
        details?: Record<string, unknown>;
      };
      nextSteps?: Array<{
        why: string;
        mcp?: { tool: string; arguments: Record<string, unknown> };
      }>;
    };
    _meta?: Record<string, unknown>;
  };
}

function mcpPost(
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
) {
  return new Request("https://amigable.crafter.ing/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

describe("query_budget / compare_entities friction fixes", () => {
  test("coerceToolArgs: compare_year alias, year strings and comma-separated entities", () => {
    expect(
      coerceToolArgs("query_budget", {
        entity: "minsa",
        year: "2026",
        compare_year: "2025",
      }),
    ).toEqual({ entity: "minsa", year: 2026, compareYear: 2025 });
    expect(
      coerceToolArgs("compare_entities", { entities: " minsa, minedu ,,mtc" }),
    ).toEqual({ entities: ["minsa", "minedu", "mtc"] });
    expect(
      coerceToolArgs("query_budget", { compare_year: 2025, compareYear: 2024 }),
    ).toEqual({ compare_year: 2025, compareYear: 2024 });
    expect(coerceToolArgs("query_budget", { year: "20x6" })).toEqual({
      year: "20x6",
    });
  });

  test("query_budget accepts year string + compare_year and reaches core (ENTITY_NOT_FOUND, not INVALID_PARAMS)", async () => {
    const res = await callTool("query_budget", {
      entity: "zzqxwvkj",
      year: "2026",
      compare_year: 2025,
      by: "programa",
    });
    expect(res.isError).toBe(true);
    expect(res.structuredContent.error?.code).toBe("ENTITY_NOT_FOUND");
    expect(res._meta?.[ERROR_PARAM_META_KEY]).toBe("entity");
    const steps = res.structuredContent.nextSteps ?? [];
    const fb = steps.find((s) => s.mcp?.tool === "submit_feedback");
    expect(fb?.mcp?.arguments).toMatchObject({
      tool: "query_budget",
      error_code: "ENTITY_NOT_FOUND",
      dry_run: true,
      user_confirmed: false,
    });
  });

  test('compare_entities: comma-separated entities + by:"programa" pass validation and alias resolution', async () => {
    const res = await callTool("compare_entities", {
      entities: "minsa,zzqxwvkj",
      by: "programa",
    });
    expect(res.isError).toBe(true);
    expect(res.structuredContent.error?.code).toBe("ENTITY_NOT_FOUND");
    expect(res._meta?.[ERROR_PARAM_META_KEY]).toBe("entities");
  });

  test("compare_entities: typo in by returns INVALID_DIMENSION + suggestion targeted at compare_entities", async () => {
    const res = await callTool("compare_entities", {
      entities: ["minsa", "minedu"],
      by: "generca",
    });
    expect(res.structuredContent.error?.code).toBe("INVALID_DIMENSION");
    expect(res.structuredContent.error?.details?.suggestion).toBe("generica");
    expect(res.structuredContent.error?.message).toContain(
      '¿Quisiste decir "generica"?',
    );
    expect(res.structuredContent.nextSteps?.[0]?.mcp?.tool).toBe(
      "compare_entities",
    );
    expect(res._meta?.[ERROR_PARAM_META_KEY]).toBe("by");

    const amb = await callTool("compare_entities", {
      entities: ["minsa", "minedu"],
      by: "inversion",
    });
    expect(amb.structuredContent.error?.code).toBe("INVALID_DIMENSION");
  });

  test("compare_entities schema matches the core cap of 25 entities in zod, JSON Schema and title", async () => {
    const tool = TOOL_CATALOG.find((t) => t.name === "compare_entities");
    const props = tool?.inputSchema.properties as Record<
      string,
      Record<string, unknown>
    >;
    expect(props.entities?.maxItems).toBe(25);
    expect(props.by?.enum).toBeUndefined();
    expect(tool?.title).toContain("2 a 25");

    const tooMany = await callTool("compare_entities", {
      entities: Array.from({ length: 26 }, (_, i) => `e${i}`),
    });
    expect(tooMany.structuredContent.error?.code).toBe("INVALID_PARAMS");
  });

  test("by descriptions list every DIMENSION_KEY plus the context rule", () => {
    for (const name of ["query_budget", "query_series"]) {
      const tool = TOOL_CATALOG.find((t) => t.name === name);
      const by = (
        tool?.inputSchema.properties as Record<string, { description: string }>
      ).by;
      for (const key of DIMENSION_KEYS) {
        expect(by?.description).toContain(key);
      }
      expect(by?.description).toContain("municipalidad + by=municipalidad");
    }
  });

  test("unknown keys list allowed keys concisely, suggest the closest and report param path only", async () => {
    const res = await callTool("query_budget", {
      entity: "minsa",
      compareYr: 2025,
    });
    expect(res.structuredContent.error?.code).toBe("INVALID_PARAMS");
    const msg = res.structuredContent.error?.message ?? "";
    expect(msg).toContain('¿quisiste decir "compareYear"?');
    expect(msg).toContain("Claves válidas: entity, year, source, by");
    expect(res._meta?.[ERROR_PARAM_META_KEY]).toBe("compareYr");
  });
});

describe("synthetic probe filtering and amigable.error.param", () => {
  test("isSyntheticRequest detects RSI probe UA and x-crafter-synthetic", () => {
    expect(
      isSyntheticRequest(
        new Headers({ "user-agent": "crafter-rsi-probe/1.0" }),
      ),
    ).toBe(true);
    expect(
      isSyntheticRequest(new Headers({ "x-crafter-synthetic": "rsi-probe" })),
    ).toBe(true);
    expect(
      isSyntheticRequest(new Headers({ "user-agent": "Claude-User/1.0" })),
    ).toBe(false);
    expect(mcpClientName("crafter-rsi-probe/1.0")).toBe("rsi-probe");
  });

  test('syntheticPolicy "drop" (default) emits 0 spans; "tag" marks client as synthetic', async () => {
    const otel = installMockOtel();
    cleanup = otel.restore;
    const body = {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "search_entity",
        arguments: { query: "minsa" },
        _meta: MODERN_META,
      },
    };
    const probeHeaders = {
      "user-agent": "crafter-rsi-probe/1.0",
      "x-crafter-synthetic": "rsi-probe",
    };

    const dropped = await handleMcpWebRequest(mcpPost(body, probeHeaders));
    expect(dropped.status).toBe(200);
    const droppedJson = (await dropped.json()) as {
      result: { structuredContent: { ok: boolean } };
    };
    expect(droppedJson.result.structuredContent.ok).toBe(true);
    expect(otel.spans).toHaveLength(0);

    await handleMcpWebRequest(mcpPost(body, probeHeaders), {
      syntheticPolicy: "drop",
    });
    expect(otel.spans).toHaveLength(0);

    await handleMcpWebRequest(mcpPost(body, probeHeaders), {
      syntheticPolicy: "tag",
    });
    expect(otel.spans).toHaveLength(1);
    expect(otel.spans[0]?.attributes[VERCEL_RPC_ATTRIBUTES.clientName]).toBe(
      "synthetic",
    );

    await handleMcpWebRequest(
      mcpPost(body, { "user-agent": "Claude-User/1.0" }),
    );
    expect(otel.spans).toHaveLength(2);
    expect(otel.spans[1]?.attributes[VERCEL_RPC_ATTRIBUTES.clientName]).toBe(
      "claude",
    );
  });

  test("amigable.error.param is recorded on SERVER spans for zod and AmigableError paths without raw values", async () => {
    const otel = installMockOtel();
    cleanup = otel.restore;

    await handleMcpWebRequest(
      mcpPost({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "get_methodology",
          arguments: { id: "trampas-secret-value" },
          _meta: MODERN_META,
        },
      }),
    );
    await handleMcpWebRequest(
      mcpPost({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "search_entity",
          arguments: { query: "EsSalud" },
          _meta: MODERN_META,
        },
      }),
    );
    await handleMcpWebRequest(
      mcpPost({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "compare_entities",
          arguments: { entities: ["minsa", "minedu"], by: "generca" },
          _meta: MODERN_META,
        },
      }),
    );
    await handleMcpWebRequest(
      mcpPost({
        jsonrpc: "2.0",
        id: 5,
        method: "tools/call",
        params: { name: "made_up_tool", arguments: {}, _meta: MODERN_META },
      }),
    );

    expect(otel.spans).toHaveLength(4);
    expect(otel.spans[0]?.attributes[ERROR_PARAM_ATTRIBUTE]).toBe("id");
    expect(otel.spans[0]?.attributes["error.type"]).toBe("invalid_request");
    expect(otel.spans[1]?.attributes[ERROR_PARAM_ATTRIBUTE]).toBe("entity");
    expect(otel.spans[2]?.attributes[ERROR_PARAM_ATTRIBUTE]).toBe("by");
    expect(otel.spans[2]?.attributes["error.type"]).toBe("invalid_dimension");
    expect(otel.spans[3]?.attributes[ERROR_PARAM_ATTRIBUTE]).toBe("name");
    for (const span of otel.spans) {
      const serialized = JSON.stringify(span.attributes);
      expect(serialized).not.toContain("trampas-secret-value");
      expect(serialized).not.toContain("EsSalud");
      expect(serialized).not.toContain("generca");
      expect(serialized).not.toContain("made_up_tool");
    }
  });
});

describe("submit_feedback MCP tool", () => {
  test("tools/list advertises 11 tools with honest submit_feedback annotations", async () => {
    const list = await dispatchMcpRequest(new McpSession(), "tools/list", {
      _meta: MODERN_META,
    });
    const tools = list.tools as typeof TOOL_CATALOG;
    expect(tools).toHaveLength(11);
    const fb = tools.find((t) => t.name === "submit_feedback");
    expect(fb?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(fb?.inputSchema.required).toEqual([
      "type",
      "note",
      "user_confirmed",
    ]);
    expect(fb?.description).toContain("No incluye mensajes del usuario");
    expect(fb?.description).toContain("queryContext");
    for (const t of tools.filter((x) => x.name !== "submit_feedback")) {
      expect(t.annotations.readOnlyHint).toBe(true);
    }
    expect([...FEEDBACK_TOOL_NAMES].sort() as string[]).toEqual(
      tools
        .map((t) => t.name)
        .filter((n) => n !== "submit_feedback")
        .sort(),
    );
  });

  test("rejects user_confirmed: false with CONFIRMATION_REQUIRED and never calls the handler", async () => {
    let calls = 0;
    const res = await callTool(
      "submit_feedback",
      {
        type: "bug",
        note: "query_budget by=programa devolvió INVALID_DIMENSION",
        user_confirmed: false,
      },
      {
        feedbackHandler: async () => {
          calls += 1;
          return { ok: true, status: "created", id: "fb_x" };
        },
      },
    );
    expect(res.isError).toBe(true);
    expect(res.structuredContent.error?.code).toBe("CONFIRMATION_REQUIRED");
    expect(res.structuredContent.error?.message).toContain(
      "¿Envío un reporte anónimo a amigable",
    );
    expect(res._meta?.[ERROR_PARAM_META_KEY]).toBe("user_confirmed");
    expect(calls).toBe(0);

    const missing = await callTool("submit_feedback", {
      type: "bug",
      note: "query_budget by=programa devolvió INVALID_DIMENSION",
    });
    expect(missing.structuredContent.error?.code).toBe("INVALID_PARAMS");
  });

  test("dry_run returns the exact sanitized preview without sending", async () => {
    let calls = 0;
    const res = await callTool(
      "submit_feedback",
      {
        type: "data_quality",
        tool: "get_overview",
        note: "PIM MINSA difiere entre web y MCP; escríbeme a ana@example.com",
        actual: "llámame al +51 987 654 321",
        query_context: {
          entity: "E.11.011",
          year: 2026,
          cursor: "abcdef",
          password: "x",
        },
        as_of: "2026-12-08",
        user_confirmed: false,
        dry_run: true,
      },
      {
        feedbackHandler: async () => {
          calls += 1;
          return { ok: true, status: "created" };
        },
      },
    );
    expect(res.isError).toBeUndefined();
    expect(calls).toBe(0);
    const payload = res.structuredContent.payload as FeedbackPayload;
    expect(res.structuredContent.dry_run).toBe(true);
    expect(payload.schema).toBe("crafter.feedback/v1");
    expect(payload.surface).toBe("mcp");
    expect(payload.note).toContain("[email]");
    expect(payload.note).not.toContain("ana@example.com");
    expect(payload.actual).toContain("[telefono]");
    expect(payload.queryContext).toEqual({
      entity: "E.11.011",
      year: 2026,
      cursor_length: 6,
    });
    expect(res.content[0]?.text).toContain("no enviado");
  });

  test("confirmed submit goes through the injected feedbackHandler and returns the receipt id", async () => {
    const received: FeedbackPayload[] = [];
    const res = await callTool(
      "submit_feedback",
      {
        type: "friction",
        tool: "query_series",
        note: "Necesité 4 llamadas para una serie por función",
        impact: "slow",
        user_confirmed: true,
      },
      {
        feedbackHandler: async (payload) => {
          received.push(payload);
          return { ok: true, status: "created", id: "fb_test123", count: 1 };
        },
      },
    );
    expect(res.isError).toBeUndefined();
    expect(received).toHaveLength(1);
    expect(received[0]?.userConfirmed).toBe(true);
    expect(received[0]?.impact).toBe("slow");
    expect(res.structuredContent).toMatchObject({
      ok: true,
      id: "fb_test123",
      status: "created",
    });
    expect(res.content[0]?.text).toContain("fb_test123");

    const badTool = await callTool("submit_feedback", {
      type: "bug",
      tool: "submit_feedback",
      note: "x".repeat(20),
      user_confirmed: true,
    });
    expect(badTool.structuredContent.error?.code).toBe("INVALID_PARAMS");
  });
});

describe("proactive feedback guidance stays in sync across surfaces", () => {
  test("CORE_SKILL_BODY, skill://amigable/SKILL.md, SERVER_INSTRUCTIONS and SKILL.md stub mention feedback", async () => {
    const core = getBundledSkill("core").markdown;
    expect(core).toContain("10 tools de consulta read-only + submit_feedback");
    expect(core).toContain(
      "## Reportar problemas a los mantenedores (feedback)",
    );
    expect(core).toContain("user_confirmed: true");
    expect(core).toContain("--yes");
    expect(core).toContain("3 por conversación");

    const read = await dispatchMcpRequest(new McpSession(), "resources/read", {
      uri: "skill://amigable/SKILL.md",
      _meta: MODERN_META,
    });
    const contents = read.contents as Array<{ text: string }>;
    expect(contents[0]?.text).toContain(
      "## Reportar problemas a los mantenedores (feedback)",
    );

    expect(SERVER_INSTRUCTIONS).toContain("submit_feedback");

    const stub = readFileSync(
      join(PACKAGE_ROOT, "skills", "amigable", "SKILL.md"),
      "utf8",
    );
    expect(stub).toContain("**Feedback:**");
    expect(stub).toContain("amigable feedback --help");
  });
});

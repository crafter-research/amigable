import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import {
  AmigableError,
  DIMENSIONS,
  DIMENSION_KEYS,
  FEEDBACK_SCHEMA,
  hashFeedbackIp,
  isFeedbackDisabled,
  normalizeFeedbackInput,
  parseDimensionKey,
  redactFeedbackPii,
  sanitizeQueryContext,
  signFeedbackPayload,
  submitFeedbackToEndpoint,
  suggestDimensionKey,
} from "../src/index.ts";

function dimensionError(raw: string): AmigableError {
  try {
    parseDimensionKey(raw);
  } catch (err) {
    if (err instanceof AmigableError) return err;
    throw err;
  }
  throw new Error(`expected INVALID_DIMENSION for "${raw}"`);
}

describe("dimension aliases and suggestions", () => {
  test("DIMENSION_KEYS is the single source of truth for DIMENSIONS", () => {
    expect(DIMENSION_KEYS).toEqual(
      Object.keys(DIMENSIONS) as typeof DIMENSION_KEYS,
    );
    for (const key of [
      "actividad_obra",
      "mancomunidad",
      "subtipo_local",
      "tipo_recurso",
      "subgenerica_detalle",
      "especifica_detalle",
    ]) {
      expect(DIMENSION_KEYS).toContain(key as (typeof DIMENSION_KEYS)[number]);
    }
  });

  test("normalizes accents, case, spaces and hyphens and maps Spanish aliases", () => {
    const cases: Array<[string, string]> = [
      ["programa", "categoria"],
      ["Programas", "categoria"],
      ["programa presupuestal", "categoria"],
      ["PP", "categoria"],
      ["Función", "funcion"],
      ["funciones", "funcion"],
      ["genéricas", "generica"],
      ["Genérica de gasto", "generica"],
      ["unidad ejecutora", "ejecutora"],
      ["Unidad-Ejecutora", "ejecutora"],
      ["UE", "ejecutora"],
      ["region", "departamento"],
      ["Regiones", "departamento"],
      ["municipios", "municipalidad"],
      ["distritos", "municipalidad"],
      ["fuente de financiamiento", "fuente"],
      ["FF", "fuente"],
      ["obras", "proyecto"],
      ["meses", "mes"],
      ["mensual", "mes"],
      ["trimestres", "trimestre"],
      ["grupos", "grupo_funcional"],
      ["división funcional", "division"],
      ["nivel de gobierno", "nivel"],
      ["  Específicas ", "especifica"],
      ["sub genericas", "subgenerica"],
      ["grupo_funcional", "grupo_funcional"],
    ];
    for (const [raw, expected] of cases) {
      expect(`${raw} -> ${parseDimensionKey(raw)}`).toBe(
        `${raw} -> ${expected}`,
      );
    }
  });

  test("ambiguous terms (inversion, entidad, partida) are NOT aliased", () => {
    for (const raw of ["inversion", "inversión", "entidad", "partida"]) {
      const err = dimensionError(raw);
      expect(err.code).toBe("INVALID_DIMENSION");
      expect(err.exitCode).toBe(2);
      expect(err.details?.param).toBe("by");
    }
  });

  test("did_you_mean: Levenshtein <= 2 suggestion with structured details and nextSteps", () => {
    const err = dimensionError("generca");
    expect(err.message).toContain('¿Quisiste decir "generica"?');
    expect(err.details?.suggestion).toBe("generica");
    expect(err.details?.valid_dimensions).toEqual(DIMENSION_KEYS);
    expect(err.nextSteps[0]?.mcp).toEqual({
      tool: "query_budget",
      arguments: { by: "generica" },
    });
    expect(err.nextSteps.some((s) => s.mcp?.tool === "get_methodology")).toBe(
      true,
    );

    expect(suggestDimensionKey("funcon")).toBe("funcion");
    expect(suggestDimensionKey("programs")).toBe("categoria");
    expect(suggestDimensionKey("xyz")).toBeUndefined();
    const far = dimensionError("presupuesto");
    expect(far.details?.suggestion).toBeUndefined();
    expect(far.message).toContain("Usa una de:");
  });
});

describe("crafter.feedback/v1 sanitization, redaction and signing", () => {
  test("redactFeedbackPii strips emails, phones, DNI, non-MEF URLs, tokens and home paths", () => {
    const raw =
      "Escríbeme a ana.perez@example.com o al +51 987 654 321 / 987654321, DNI 45678912, " +
      "ver https://evil.example.com/x?a=1 y https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?y=2026, " +
      "Authorization: Bearer abcdefghijklmnop123, key sk-proj-ABCDEFGHIJKLMNOP1234, token=s3cr3tvalue, " +
      "archivo /Users/ana/Desktop/reporte.csv y /home/bob/x.";
    const out = redactFeedbackPii(raw);
    expect(out).not.toContain("ana.perez@example.com");
    expect(out).not.toContain("987 654 321");
    expect(out).not.toContain("987654321");
    expect(out).not.toContain("45678912");
    expect(out).not.toContain("evil.example.com");
    expect(out).not.toContain("abcdefghijklmnop123");
    expect(out).not.toContain("sk-proj-ABCDEFGHIJKLMNOP1234");
    expect(out).not.toContain("s3cr3tvalue");
    expect(out).not.toContain("/Users/ana");
    expect(out).not.toContain("/home/bob");
    expect(out).toContain("[email]");
    expect(out).toContain("[telefono]");
    expect(out).toContain("[dni]");
    expect(out).toContain("[url]");
    expect(out).toContain("https://apps5.mineco.gob.pe/transparencia/");
  });

  test("redaction keeps budget facts: years, CUIs, RUCs, amounts and decimals", () => {
    const text =
      "En 2026 el CUI 2001621 del RUC 20131370998 tiene PIM S/ 12345678 y devengado 12345678.50 (avance 81.5%).";
    expect(redactFeedbackPii(text)).toBe(text);
  });

  test("sanitizeQueryContext keeps known params, drops unknown/PII, measures cursors and allows RUC", () => {
    const ctx = sanitizeQueryContext({
      entity: "20131370998",
      year: 2026,
      compare_year: 2025,
      by: ["pliego", "generica"],
      full: true,
      cursor: "eyJvZmZzZXQiOjIwMH0",
      filters: { generica: "2.6", unknown: "x", fuente: "ana@example.com" },
      query: "minsa",
      note: "should be dropped",
      secret: "nope",
      sort: "x".repeat(81),
      departamento: "llámame al 987654321",
    });
    expect(ctx).toEqual({
      entity: "20131370998",
      year: 2026,
      compareYear: 2025,
      by: ["pliego", "generica"],
      full: true,
      cursor_length: 19,
      filters: { generica: "2.6" },
      query: "minsa",
    });
    expect(sanitizeQueryContext("nope")).toBeUndefined();
    expect(sanitizeQueryContext({ foo: 1 })).toBeUndefined();

    const many: Record<string, number> = {};
    for (const key of [
      "year",
      "compareYear",
      "top",
      "from",
      "to",
      "limit",
      "minPim",
      "avanceMax",
    ]) {
      many[key] = 1;
    }
    expect(Object.keys(sanitizeQueryContext(many) ?? {}).length).toBe(8);
  });

  test("normalizeFeedbackInput validates enums and lengths and defaults impact", () => {
    const payload = normalizeFeedbackInput(
      {
        type: "data_quality",
        tool: "query_budget",
        note: "PIM difiere entre web y MCP, contacto ana@example.com",
        expected: "S/ 1.0 mil M",
        actual: "S/ 0.9 mil M",
        errorCode: "TOTAL_MISMATCH",
        asOf: "2026-12-08",
        model: "claude-sonnet-5",
        queryContext: { entity: "minsa", year: 2026 },
        userConfirmed: true,
      },
      { surface: "mcp" },
    );
    expect(payload.schema).toBe(FEEDBACK_SCHEMA);
    expect(payload.app).toBe("amigable");
    expect(payload.surface).toBe("mcp");
    expect(payload.impact).toBe("minor");
    expect(payload.note).toContain("[email]");
    expect(payload.queryContext).toEqual({ entity: "minsa", year: 2026 });
    expect(payload.userConfirmed).toBe(true);

    const bad: Array<[Record<string, unknown>, string]> = [
      [{ type: "rant", note: "x".repeat(20) }, "type"],
      [{ type: "bug", note: "corto" }, "note"],
      [{ type: "bug", note: "x".repeat(2001) }, "note"],
      [{ type: "bug", note: "x".repeat(20), tool: "submit_feedback" }, "tool"],
      [{ type: "bug", note: "x".repeat(20), task: "t".repeat(281) }, "task"],
      [{ type: "bug", note: "x".repeat(20), impact: "huge" }, "impact"],
      [{ type: "bug", note: "x".repeat(20), errorCode: "lower" }, "error_code"],
    ];
    for (const [input, param] of bad) {
      let caught: unknown;
      try {
        normalizeFeedbackInput(input);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(AmigableError);
      expect((caught as AmigableError).code).toBe("INVALID_PARAMS");
      expect((caught as AmigableError).details?.param).toBe(param);
    }
  });

  test("signFeedbackPayload is HMAC-SHA256 over `${ts}.${body}` and ipHash is daily-salted", () => {
    const body = '{"type":"bug"}';
    const expected = createHmac("sha256", "k3y")
      .update(`1765152000.${body}`)
      .digest("hex");
    expect(signFeedbackPayload("k3y", 1765152000, body)).toBe(
      `sha256=${expected}`,
    );
    expect(signFeedbackPayload("k3y", 1765152001, body)).not.toBe(
      `sha256=${expected}`,
    );

    const day1 = new Date("2026-12-08T10:00:00Z");
    const day1b = new Date("2026-12-08T23:59:00Z");
    const day2 = new Date("2026-12-09T00:01:00Z");
    const h1 = hashFeedbackIp("k3y", "200.48.1.1", day1);
    expect(h1).toMatch(/^[0-9a-f]{32}$/);
    expect(hashFeedbackIp("k3y", "200.48.1.1", day1b)).toBe(h1);
    expect(hashFeedbackIp("k3y", "200.48.1.1", day2)).not.toBe(h1);
    expect(h1).not.toContain("200.48");
  });

  test("submitFeedbackToEndpoint honors AMIGABLE_FEEDBACK=0 / DO_NOT_TRACK=1 and parses receipts", async () => {
    expect(isFeedbackDisabled({ AMIGABLE_FEEDBACK: "0" })).toBe(true);
    expect(isFeedbackDisabled({ DO_NOT_TRACK: "1" })).toBe(true);
    expect(isFeedbackDisabled({})).toBe(false);

    const payload = normalizeFeedbackInput({
      type: "bug",
      note: "query_budget falla con by=programa",
      userConfirmed: true,
    });
    let calls = 0;
    const fakeFetch = (async (_url: string, init?: RequestInit) => {
      calls += 1;
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body)).schema).toBe(FEEDBACK_SCHEMA);
      return new Response(
        JSON.stringify({
          ok: true,
          id: "fb_abc123",
          status: "created",
          count: 1,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    const disabled = await submitFeedbackToEndpoint({
      endpoint: "https://example.invalid/api/feedback",
      payload,
      env: { DO_NOT_TRACK: "1" },
      fetchImpl: fakeFetch,
    });
    expect(disabled.status).toBe("disabled");
    expect(disabled.ok).toBe(false);
    expect(calls).toBe(0);

    const receipt = await submitFeedbackToEndpoint({
      endpoint: "https://example.invalid/api/feedback",
      payload,
      env: {},
      fetchImpl: fakeFetch,
    });
    expect(receipt).toEqual({
      ok: true,
      id: "fb_abc123",
      status: "created",
      count: 1,
    });
    expect(calls).toBe(1);

    const failing = (async () =>
      new Response(JSON.stringify({ ok: false }), {
        status: 429,
      })) as unknown as typeof fetch;
    let caught: unknown;
    try {
      await submitFeedbackToEndpoint({
        endpoint: "https://example.invalid/api/feedback",
        payload,
        env: {},
        fetchImpl: failing,
      });
    } catch (err) {
      caught = err;
    }
    expect((caught as AmigableError).code).toBe("UPSTREAM_HTTP_ERROR");
    expect((caught as AmigableError).retryable).toBe(true);
  });
});

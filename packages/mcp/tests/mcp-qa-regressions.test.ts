import { describe, expect, test } from "bun:test";
import {
  AmigableError,
  MefTransport,
  buildNavegarQuery,
  loadCatalog,
  queryBudget,
  searchEntities,
  serializeCanonicalParams,
} from "../../core/src/index.ts";
import { dispatchMcpRequest } from "../src/mcp-dispatch.ts";
import { MODERN_PROTOCOL_VERSION, McpSession } from "../src/mcp-session.ts";

const MODERN_META = {
  "io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

function makeFakeHtml(
  asOfLabel: string,
  rows: Array<{
    code: string;
    label: string;
    pia: string;
    pim: string;
    cert: string;
    ca: string;
    cm: string;
    dev: string;
    gir: string;
  }>,
  totalRecords = rows.length,
): string {
  const trs = rows
    .map((r) => {
      const grp = `${r.code}/${r.pia}/${r.pim}/${r.ca}/${r.cm}/${r.dev}/${r.gir}/${r.cert}`;
      const fmtInt = (v: string) =>
        Math.round(Number(v)).toLocaleString("en-US");
      const av =
        Number(r.pim) > 0
          ? ((Number(r.dev) / Number(r.pim)) * 100).toFixed(1)
          : "0.0";
      return `<tr><td><input type="radio" name="grp1" value="${grp}" /></td><td>${r.code}: ${r.label}</td><td>${fmtInt(r.pia)}</td><td>${fmtInt(r.pim)}</td><td>${fmtInt(r.cert)}</td><td>${fmtInt(r.ca)}</td><td>${fmtInt(r.cm)}</td><td>${fmtInt(r.dev)}</td><td>${fmtInt(r.gir)}</td><td>${av}</td></tr>`;
    })
    .join("\n");
  return `<html><body>
    <span id="ctl00_CPH1_LblLastUpdate">Información actualizada al ${asOfLabel}.</span>
    <span id="ctl00_CPH1_Pager1_LblFirstRecord">1</span>
    <span id="ctl00_CPH1_Pager1_LblLastRecord">${rows.length}</span>
    <span id="ctl00_CPH1_Pager1_LblItemCount">${totalRecords}</span>
    <table class="Data">${trs}</table>
  </body></html>`;
}

describe("QA regressions: totals, dimension guards, strict MCP validation, RUC, and new tools", () => {
  test("Bug 1: fuente + generica filters with top < rows computes exact sum of all rows (zero duplicate 14= keys)", async () => {
    const requestedUrls: string[] = [];
    const twelveRows = Array.from({ length: 12 }, (_, idx) => {
      const isTop5 = idx < 5;
      const pim = isTop5 ? "313200000.00" : "142857.14";
      const dev = isTop5 ? "220000000.00" : "100000.00";
      return {
        code: `00${String(idx + 1).padStart(2, "0")}`,
        label: `PROGRAMA ${idx + 1}`,
        pia: pim,
        pim,
        cert: pim,
        ca: dev,
        cm: dev,
        dev,
        gir: dev,
      };
    });

    const transport = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (input) => {
        const u = String(input);
        requestedUrls.push(u);
        return new Response(
          makeFakeHtml("02 de Diciembre de 2026", twelveRows, 12),
          { status: 200 },
        );
      },
    });

    const res = await queryBudget({
      entity: "E.11.011",
      year: 2026,
      by: "categoria",
      filters: { fuente: "1", generica: "2.6" },
      top: 5,
      noCache: true,
      transport,
    });

    // Should NOT make a broken duplicate-14= parent call when all 12 rows are already in memory!
    expect(requestedUrls.length).toBe(1);
    expect(requestedUrls[0]).not.toMatch(/[?&]14=&/);
    expect(res.rows.length).toBe(5);
    expect(res.page?.total).toBe(12);
    expect(res.page?.truncated).toBe(true);
    // 5 * 313.2M + 7 * 142,857.14 = 1,566,999,999.98
    expect(res.summary?.pim).toBe("1566999999.98");
    // 7 omitted rows sum to exactly 999,999.98 (NOT 8,818M!)
    expect(res.page?.rest?.rows_omitted).toBe(7);
    expect(res.page?.rest?.pim).toBe("999999.98");
  });

  test("Bug 1b: truncated server breakdown with fuente + generica picks unused summary dimension (rubro 15=, never duplicate 14=)", async () => {
    const requestedUrls: string[] = [];
    const shown5 = Array.from({ length: 5 }, (_, idx) => ({
      code: `260000${idx + 1}`,
      label: `PROYECTO ${idx + 1}`,
      pia: "100000000.00",
      pim: "100000000.00",
      cert: "90000000.00",
      ca: "80000000.00",
      cm: "80000000.00",
      dev: "70000000.00",
      gir: "70000000.00",
    }));
    const parentRows = [
      {
        code: "00",
        label: "RECURSOS ORDINARIOS",
        pia: "600000000.00",
        pim: "600000000.00",
        cert: "550000000.00",
        ca: "500000000.00",
        cm: "500000000.00",
        dev: "450000000.00",
        gir: "450000000.00",
      },
    ];

    const transport = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (input) => {
        const u = String(input);
        requestedUrls.push(u);
        if (u.includes("31=&")) {
          return new Response(
            makeFakeHtml("02 de Diciembre de 2026", shown5, 20),
            { status: 200 },
          );
        }
        return new Response(
          makeFakeHtml("02 de Diciembre de 2026", parentRows, 1),
          { status: 200 },
        );
      },
    });

    const res = await queryBudget({
      entity: "E.11.011",
      year: 2026,
      by: "proyecto",
      filters: { fuente: "1", generica: "2.6" },
      top: 5,
      noCache: true,
      transport,
    });

    expect(requestedUrls.length).toBe(2);
    // Parent query must use rubro (15=), NEVER duplicate 14= or 24=
    expect(requestedUrls[1]).toContain("15=&");
    expect(requestedUrls[1]).not.toMatch(/[?&]14=&/);
    expect(res.summary?.pim).toBe("600000000.00");
    expect(res.page?.rest?.pim).toBe("100000000.00");
  });

  test("Bug 2: blocks by equal to or higher than entity level and duplicate keys", () => {
    const catalog = loadCatalog(2026);
    const minsa = searchEntities(catalog, { query: "E.11.011" }).exact_match;
    const goreCusco = searchEntities(catalog, {
      query: "R.99.446",
    }).exact_match;
    const mpCusco = searchEntities(catalog, {
      query: "MUNI.300684",
    }).exact_match;

    if (!minsa || !goreCusco || !mpCusco) {
      throw new Error("Expected bundled entities to resolve");
    }

    const cases: Array<
      [typeof minsa, "pliego" | "sector" | "municipalidad" | "nivel"]
    > = [
      [minsa, "pliego"],
      [minsa, "sector"],
      [goreCusco, "sector"],
      [goreCusco, "pliego"],
      [mpCusco, "municipalidad"],
      [mpCusco, "nivel"],
    ];

    for (const [ent, by] of cases) {
      let thrown: AmigableError | null = null;
      try {
        buildNavegarQuery({ year: 2026, entity: ent, by });
      } catch (e) {
        thrown = e as AmigableError;
      }
      expect(thrown).toBeInstanceOf(AmigableError);
      expect(thrown?.code).toBe("INVALID_DIMENSION");
      expect(thrown?.exitCode).toBe(2);
    }

    // serializeCanonicalParams also refuses duplicate breakdown key directly
    expect(() =>
      serializeCanonicalParams({ "1": "E", "14": "1" }, "14", {
        year: 2026,
        ap: "ActProy",
        cpage: 1,
        psize: 10,
      }),
    ).toThrow(AmigableError);
  });

  test("Bug 3 & 4: MCP strict validation returns isError (not -32602), EsSalud nextSteps uses doc, and RUC resolves offline", async () => {
    const session = new McpSession();

    // 1. tools/list advertises 10 query tools + submit_feedback with titles
    const list = await dispatchMcpRequest(session, "tools/list", {
      _meta: MODERN_META,
    });
    const tools = list.tools as Array<{ name: string; title: string }>;
    expect(tools.length).toBe(11);
    expect(tools.map((t) => t.name)).toContain("get_overview");
    expect(tools.map((t) => t.name)).toContain("list_catalog");
    expect(tools.map((t) => t.name)).toContain("server_status");
    for (const t of tools) {
      expect(t.title.length).toBeGreaterThan(5);
    }

    // 2. get_methodology with unknown arg {"id":"trampas"} fails cleanly as isError: true
    const badMeth = await dispatchMcpRequest(session, "tools/call", {
      name: "get_methodology",
      arguments: { id: "trampas" },
      _meta: MODERN_META,
    });
    expect(badMeth.isError).toBe(true);
    const badText = (badMeth.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(badText).toContain("INVALID_PARAMS");

    // 3. EsSalud error nextSteps points to { doc: "trampas" } (not "id")
    const essalud = await dispatchMcpRequest(session, "tools/call", {
      name: "search_entity",
      arguments: { query: "EsSalud" },
      _meta: MODERN_META,
    });
    expect(essalud.isError).toBe(true);
    const essStruct = essalud.structuredContent as {
      nextSteps: Array<{ mcp?: { arguments: Record<string, unknown> } }>;
    };
    expect(essStruct.nextSteps[0]?.mcp?.arguments).toEqual({ doc: "trampas" });

    // 4. RUC lookup resolves MINSA (20131373237) and MP Cusco (20177217043) offline
    const byRuc = await dispatchMcpRequest(session, "tools/call", {
      name: "search_entity",
      arguments: { query: "20131373237" },
      _meta: MODERN_META,
    });
    expect(byRuc.isError).toBeUndefined();
    const rucText = (byRuc.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(rucText).toContain("E.11.011");
    expect(rucText).toContain("RUC 20131373237");

    // 5. list_catalog works offline for categorias and funciones
    const catList = await dispatchMcpRequest(session, "tools/call", {
      name: "list_catalog",
      arguments: { kind: "categorias", filter: "materno" },
      _meta: MODERN_META,
    });
    expect(catList.isError).toBeUndefined();
    const catText = (catList.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(catText).toContain("0002");
    expect(catText).toContain("SALUD MATERNO NEONATAL");
  });
});

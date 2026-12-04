import { describe, expect, test } from "bun:test";
import {
  type AmigableError,
  MefTransport,
  buildNavegarQuery,
  compareEntities,
  createFetchBudget,
  loadCatalog,
  parseNavegarHtml,
  queryBudget,
  queryBudgetCross2D,
  querySeries,
  querySeriesByDimension,
  resolveEntityOrThrow,
  searchEntities,
} from "../../core/src/index.ts";
import { dispatchMcpRequest } from "../src/mcp-dispatch.ts";
import {
  MODERN_PROTOCOL_VERSION,
  McpSession,
  type ProtocolError,
} from "../src/mcp-session.ts";

const MODERN_META = {
  "io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

function makePage(
  asOfText: string,
  rows: Array<{
    code: string;
    label: string;
    pia: string;
    pim: string;
    dev: string;
    moreHtml?: string;
  }>,
  totalRecords = rows.length,
): string {
  const trs = rows
    .map((r) => {
      const grp = `${r.code}/${r.pia}/${r.pim}/${r.dev}/${r.dev}/${r.dev}/${r.dev}/${r.pim}`;
      const fmtInt = (v: string) =>
        Math.round(Number(v)).toLocaleString("en-US");
      const av =
        Number(r.pim) > 0
          ? ((Number(r.dev) / Number(r.pim)) * 100).toFixed(1)
          : "0.0";
      const mainTr = `<tr><td${r.moreHtml ? ' rowspan="2"' : ""}><input type="radio" name="grp1" value="${grp}" /></td><td>${r.code}: ${r.label}</td><td>${fmtInt(r.pia)}</td><td>${fmtInt(r.pim)}</td><td>${fmtInt(r.pim)}</td><td>${fmtInt(r.dev)}</td><td>${fmtInt(r.dev)}</td><td>${fmtInt(r.dev)}</td><td>${fmtInt(r.dev)}</td><td>${av}</td></tr>`;
      const moreTr = r.moreHtml
        ? `<tr class="More"><td colspan="9">${r.moreHtml}</td></tr>`
        : "";
      return mainTr + moreTr;
    })
    .join("");
  return `<html><body>
    <span id="ctl00_CPH1_LblLastUpdate">Información actualizada al ${asOfText}.</span>
    <span id="ctl00_CPH1_Pager1_LblFirstRecord">1</span>
    <span id="ctl00_CPH1_Pager1_LblLastRecord">${rows.length}</span>
    <span id="ctl00_CPH1_Pager1_LblItemCount">${totalRecords}</span>
    <table class="Data">${trs}</table>
  </body></html>`;
}

describe("v0.1.6 panel, cross 2D, cursor, rows/CSV export, meta fisica, sector visibility, and proactive Round 5 guards", () => {
  test("search_entity exposes Sector alongside Pliego for PCM/MINSA and supports type='sector' & 'sector pcm' without breaking avance minsa", async () => {
    const cat = loadCatalog(2026);
    const pcm = searchEntities(cat, { query: "PCM" });
    expect(pcm.exact_match?.id).toBe("E.01.001");
    expect(pcm.exact_match?.hierarchy?.sector?.id).toBe("E.01");
    expect(pcm.related_sector?.id).toBe("E.01");
    expect(pcm.candidates.map((c) => c.id)).toContain("E.01.001");
    expect(pcm.candidates.map((c) => c.id)).toContain("E.01");

    const pcmSec = searchEntities(cat, { query: "PCM", type: "sector" });
    expect(pcmSec.exact_match?.id).toBe("E.01");

    const prefixSec = searchEntities(cat, { query: "sector minsa" });
    expect(prefixSec.exact_match?.id).toBe("E.11");

    // Existing CLI behavior preserved: `avance minsa` still resolves to Pliego E.11.011
    expect(resolveEntityOrThrow(cat, "minsa").id).toBe("E.11.011");

    // MCP text mentions parent sector
    const session = new McpSession();
    const mcpRes = await dispatchMcpRequest(session, "tools/call", {
      name: "search_entity",
      arguments: { query: "PCM" },
      _meta: MODERN_META,
    });
    const text = (mcpRes.content as Array<{ text: string }>)[0]?.text ?? "";
    expect(text).toContain("E.01.001");
    expect(text).toContain("E.01");
  });

  test("by='meta' (13=) parses physical goal Cantidad, Unidad de Medida, and Avance Fisico from tr.More", () => {
    const html = makePage("02 de Diciembre de 2026", [
      {
        code: "300684-1",
        label: "INSPECCION DE EDIFICACIONES",
        pia: "100000.00",
        pim: "150000.00",
        dev: "80000.00",
        moreHtml:
          "Cantidad: 200.0<br>Unidad de Medida: INSPECCION<br>Avance Físico: 35.11 (17.6 %)&nbsp;",
      },
    ]);
    const parsed = parseNavegarHtml(html, "https://example.test/meta");
    expect(parsed.rows.length).toBe(1);
    expect(parsed.rows[0]?.meta_fisica).toEqual({
      alcance: "meta_anual",
      cantidad: 200,
      unidad_medida: "INSPECCION",
      avance_fisico: 35.11,
      avance_fisico_pct: 17.6,
      nota: "Avance de la meta física anual del ejercicio; distinto del avance físico acumulado F12-B de la obra en Invierte.pe SSI.",
    });
  });

  test("cursor pagination advances cleanly, rejects tampered/mismatched limit, and throws CURSOR_STALE on cutoff change", async () => {
    const sixRows = Array.from({ length: 6 }, (_, i) => ({
      code: `00${i + 1}`,
      label: `ITEM ${i + 1}`,
      pia: "1000.00",
      pim: "1000.00",
      dev: "500.00",
    }));

    let cutoff = "02 de Diciembre de 2026";
    const tr = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async () =>
        new Response(makePage(cutoff, sixRows, 6), { status: 200 }),
    });

    const p1 = await queryBudget({
      entity: "E.11.011",
      year: 2026,
      by: "categoria",
      top: 2,
      format: "rows",
      noCache: true,
      transport: tr,
    });
    expect(p1.page.next_cursor).toBeTruthy();
    expect(p1.rows.length).toBe(0);
    const tidy1 = (p1.data as { tidy_rows: Array<{ code: string }> }).tidy_rows;
    expect(tidy1.map((r) => r.code)).toEqual(["001", "002"]);

    // Page 2 with valid cursor
    const p2 = await queryBudget({
      entity: "E.11.011",
      year: 2026,
      by: "categoria",
      top: 2,
      format: "rows",
      cursor: p1.page.next_cursor ?? undefined,
      noCache: true,
      transport: tr,
    });
    const tidy2 = (p2.data as { tidy_rows: Array<{ code: string }> }).tidy_rows;
    expect(tidy2.map((r) => r.code)).toEqual(["003", "004"]);

    // Tampered / different limit rejected with INVALID_PARAMS
    let badLimitErr: AmigableError | null = null;
    try {
      await queryBudget({
        entity: "E.11.011",
        year: 2026,
        by: "categoria",
        top: 3,
        format: "rows",
        cursor: p1.page.next_cursor ?? undefined,
        noCache: true,
        transport: tr,
      });
    } catch (e) {
      badLimitErr = e as AmigableError;
    }
    expect(badLimitErr?.code).toBe("INVALID_PARAMS");

    // Cutoff rollover mid-pagination -> CURSOR_STALE (exit 5, no silent retry)
    cutoff = "03 de Diciembre de 2026";
    let staleErr: AmigableError | null = null;
    try {
      await queryBudget({
        entity: "E.11.011",
        year: 2026,
        by: "categoria",
        top: 2,
        format: "rows",
        cursor: p1.page.next_cursor ?? undefined,
        noCache: true,
        transport: tr,
      });
    } catch (e) {
      staleErr = e as AmigableError;
    }
    expect(staleErr?.code).toBe("CURSOR_STALE");
    expect(staleErr?.exitCode).toBe(5);
  });

  test("2D cross by=['pliego','generica']: tidy long output, CSV resource export, TOTAL_MISMATCH guard, and HTTP budget cursor", async () => {
    const outerRows = [
      {
        code: "011",
        label: "M. DE SALUD",
        pia: "1000.00",
        pim: "1000.00",
        dev: "800.00",
      },
      {
        code: "131",
        label: "INS",
        pia: "500.00",
        pim: "500.00",
        dev: "400.00",
      },
    ];
    let breakSum = false;
    const tr = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (u) => {
        const s = String(u);
        if (s.includes("3=&")) {
          return new Response(makePage("02 de Diciembre de 2026", outerRows), {
            status: 200,
          });
        }
        if (s.includes("3=011")) {
          const rows = [
            {
              code: "5-2-1",
              label: "PERSONAL",
              pia: "600.00",
              pim: "600.00",
              dev: breakSum ? "100.00" : "500.00",
            },
            {
              code: "5-2-3",
              label: "BIENES",
              pia: "400.00",
              pim: "400.00",
              dev: "300.00",
            },
          ];
          return new Response(makePage("02 de Diciembre de 2026", rows), {
            status: 200,
          });
        }
        return new Response(
          makePage("02 de Diciembre de 2026", [
            {
              code: "5-2-3",
              label: "BIENES",
              pia: "500.00",
              pim: "500.00",
              dev: "400.00",
            },
          ]),
          { status: 200 },
        );
      },
    });

    // 1. Complete 2D cross with CSV resource export
    const res = await queryBudgetCross2D({
      entity: "E.11",
      year: 2026,
      by: ["pliego", "generica"],
      output: "resource",
      noCache: true,
      transport: tr,
    });
    expect(res.data?.export?.uri).toMatch(
      /^amigable:\/\/export\/[a-f0-9]{24}$/,
    );
    expect(res.data?.export?.row_count).toBe(3);
    expect(res.provenance.moneda).toBe("PEN_nominal");

    // Verify amigable://export/{id} readable via MCP and preserves leading zero "011"
    const session = new McpSession();
    const readRes = await dispatchMcpRequest(session, "resources/read", {
      uri: res.data?.export?.uri,
      _meta: MODERN_META,
    });
    const csvText =
      (readRes.contents as Array<{ text: string }>)[0]?.text ?? "";
    expect(csvText).toContain('"011"');
    expect(csvText).toContain('"5-2-1"');

    // Path traversal rejected with -32602
    let travErr: ProtocolError | null = null;
    try {
      await dispatchMcpRequest(session, "resources/read", {
        uri: "amigable://export/../etc/passwd",
        _meta: MODERN_META,
      });
    } catch (e) {
      travErr = e as ProtocolError;
    }
    expect(travErr?.code).toBe(-32602);

    // 2. HTTP budget cap stops after 1 outer value and returns next_cursor + PARTIAL_RESULT
    const tightBudget = createFetchBudget({ isHttp: true, maxRequests: 2 });
    const partial = await queryBudgetCross2D({
      entity: "E.11",
      year: 2026,
      by: ["pliego", "generica"],
      noCache: true,
      transport: tr,
      budget: tightBudget,
    });
    expect(partial.data?.outer_processed).toBe(1);
    expect(partial.page.next_cursor).toBeTruthy();
    expect(partial.warnings.some((w) => w.code === "PARTIAL_RESULT")).toBe(
      true,
    );

    // 3. Invalid: E.11.011 already fixes pliego -> INVALID_DIMENSION
    let dimErr: AmigableError | null = null;
    try {
      await queryBudgetCross2D({
        entity: "E.11.011",
        year: 2026,
        by: ["pliego", "generica"],
        noCache: true,
        transport: tr,
      });
    } catch (e) {
      dimErr = e as AmigableError;
    }
    expect(dimErr?.code).toBe("INVALID_DIMENSION");

    // 4. Additivity mismatch -> TOTAL_MISMATCH (exit 5)
    breakSum = true;
    let sumErr: AmigableError | null = null;
    try {
      await queryBudgetCross2D({
        entity: "E.11",
        year: 2026,
        by: ["pliego", "generica"],
        noCache: true,
        transport: tr,
      });
    } catch (e) {
      sumErr = e as AmigableError;
    }
    expect(sumErr?.code).toBe("TOTAL_MISMATCH");
    expect(sumErr?.exitCode).toBe(5);
  });

  test("querySeriesByDimension flags LABEL_CHANGED & ENTITY_ABSENT_YEARS, and compareEntities flags ANCESTOR_OVERLAP", async () => {
    const tr = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (u) => {
        const s = String(u);
        if (s.includes("y=2023")) {
          // Empty year: 0 rows in table
          return new Response(makePage("31 de Diciembre de 2023", [], 0), {
            status: 200,
          });
        }
        if (s.includes("y=2024")) {
          return new Response(
            makePage("31 de Diciembre de 2024", [
              {
                code: "059",
                label: "OSCE",
                pia: "100.00",
                pim: "100.00",
                dev: "90.00",
              },
            ]),
            { status: 200 },
          );
        }
        return new Response(
          makePage("31 de Diciembre de 2025", [
            {
              code: "059",
              label: "OECE",
              pia: "120.00",
              pim: "120.00",
              dev: "110.00",
            },
          ]),
          { status: 200 },
        );
      },
    });

    const panel = await querySeriesByDimension({
      entity: "E.09",
      from: 2023,
      to: 2025,
      freq: "anual",
      by: "pliego",
      noCache: true,
      transport: tr,
    });
    expect(panel.data?.absent_years).toEqual([2023]);
    expect(panel.warnings.some((w) => w.code === "ENTITY_ABSENT_YEARS")).toBe(
      true,
    );
    expect(panel.warnings.some((w) => w.code === "LABEL_CHANGED")).toBe(true);
    expect(panel.data?.tidy_rows.length).toBe(2);

    // compareEntities with Sector E.01 + its Pliego E.01.001 -> ANCESTOR_OVERLAP warning
    const cmpTr = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async () =>
        new Response(
          makePage("02 de Diciembre de 2026", [
            {
              code: "5-2-3",
              label: "BIENES",
              pia: "100.00",
              pim: "100.00",
              dev: "80.00",
            },
          ]),
          { status: 200 },
        ),
    });
    const cmp = await compareEntities({
      entities: ["E.01", "E.01.001"],
      year: 2026,
      noCache: true,
      transport: cmpTr,
    });
    expect(cmp.warnings.some((w) => w.code === "ANCESTOR_OVERLAP")).toBe(true);
  });

  test("grouped queries auto-inject deterministic intermediate ancestry (M by region/departamento/municipalidad, R by pliego, E by region->ubicacion)", async () => {
    const { buildNavegarQuery, parseDimensionKey } = await import(
      "../../core/src/index.ts"
    );
    const cat = loadCatalog(2026);
    const m = resolveEntityOrThrow(cat, "M");
    const r = resolveEntityOrThrow(cat, "R");
    const minsa = resolveEntityOrThrow(cat, "E.11.011");

    const qMReg = buildNavegarQuery({
      year: 2026,
      entity: m,
      by: parseDimensionKey("region"),
    });
    expect(qMReg.url).toContain("1=M&37=M&5=&");

    const qMMuni = buildNavegarQuery({
      year: 2026,
      entity: m,
      by: "municipalidad",
    });
    expect(qMMuni.url).toContain("1=M&37=M&7=&");

    const qRGore = buildNavegarQuery({
      year: 2026,
      entity: r,
      by: "pliego",
    });
    expect(qRGore.url).toContain("1=R&2=99&3=&");

    const qNatReg = buildNavegarQuery({
      year: 2026,
      entity: minsa,
      by: parseDimensionKey("region"),
    });
    expect(qNatReg.url).toContain("1=E&2=11&3=011&21=&");

    // Even WITHOUT entity: by="municipalidad" + categoria="0068" auto-injects 1=M&37=M!
    const qMuniNoEntity = buildNavegarQuery({
      year: 2026,
      by: "municipalidad",
      filters: { categoria: "0068" },
      catalog: cat,
    });
    expect(qMuniNoEntity.url).toContain("1=M&37=M&30=0068&7=&");
  });

  test("v0.1.8 regressions: partial series marks truncated+pending_years+cursor, trimestre defaults to -devengado, meta_fisica alcance=meta_anual", async () => {
    // 1. Series with tight request budget stops cleanly, marks truncated:true, lists pending_years, and resumes via cursor
    const html2023 = makePage("31 de diciembre de 2023", [
      {
        code: "001",
        label: "001: PCM",
        pia: "100.00",
        pim: "100.00",
        dev: "90.00",
      },
    ]);
    const html2024 = makePage("31 de diciembre de 2024", [
      {
        code: "001",
        label: "001: PCM",
        pia: "120.00",
        pim: "120.00",
        dev: "110.00",
      },
    ]);
    const html2025 = makePage("31 de diciembre de 2025", [
      {
        code: "001",
        label: "001: PCM",
        pia: "140.00",
        pim: "140.00",
        dev: "130.00",
      },
    ]);

    const tSeries = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (u) => {
        const s = String(u);
        if (s.includes("y=2023"))
          return new Response(html2023, { status: 200 });
        if (s.includes("y=2024"))
          return new Response(html2024, { status: 200 });
        return new Response(html2025, { status: 200 });
      },
    });

    const p1 = await querySeriesByDimension({
      entity: "E.01",
      from: 2023,
      to: 2025,
      by: "pliego",
      transport: tSeries,
      noCache: true,
      budget: createFetchBudget({ isHttp: true, maxRequests: 2 }),
    });
    expect(p1.page.truncated).toBe(true);
    expect(p1.data?.actual_from).toBe(2023);
    expect(p1.data?.actual_to).toBe(2024);
    expect(p1.data?.pending_years).toEqual([2025]);
    expect(p1.page.next_cursor).toBeDefined();
    expect(p1.warnings.some((w) => w.code === "PARTIAL_RESULT")).toBe(true);

    // Resume via cursor -> fetches 2025 cleanly with truncated:false
    const p2 = await querySeriesByDimension({
      entity: "E.01",
      from: 2023,
      to: 2025,
      by: "pliego",
      cursor: p1.page.next_cursor ?? undefined,
      transport: tSeries,
      noCache: true,
      budget: createFetchBudget({ isHttp: true, maxRequests: 2 }),
    });
    expect(p2.page.truncated).toBe(false);
    expect(p2.data?.actual_from).toBe(2025);
    expect(p2.data?.actual_to).toBe(2025);
    expect(p2.data?.pending_years).toEqual([]);
    expect(p2.data?.tidy_rows.length).toBe(1);

    // 2. Trimestre filter: default sort is -devengado (not -pim) and explicit sort=pim is rejected
    const cat = loadCatalog(2026);
    const minsa = resolveEntityOrThrow(cat, "E.11.011");
    expect(() =>
      buildNavegarQuery({
        year: 2026,
        entity: minsa,
        by: "generica",
        filters: { trimestre: "3" },
        sortField: "pim",
      }),
    ).toThrow(/trimestre/i);

    let capturedTrimUrl = "";
    const tTrim = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (u) => {
        capturedTrimUrl = String(u);
        return new Response(
          makePage("04 de diciembre de 2026", [
            {
              code: "5-21",
              label: "5-21: PERSONAL",
              pia: "0.00",
              pim: "0.00",
              dev: "500.00",
            },
          ]),
          { status: 200 },
        );
      },
    });
    const trimRes = await queryBudget({
      entity: "E.11.011",
      year: 2026,
      by: "generica",
      filters: { trimestre: "3" },
      transport: tTrim,
      noCache: true,
    });
    expect(trimRes.query.sort).toBe("-devengado");
    expect(capturedTrimUrl).toContain("22=3");
    expect(capturedTrimUrl).toContain("of=col5&od=1");
  });

  test("v0.1.9 regressions: 196 MUNIS provinces, filters.provincia, ubigeo/provincia in rows, 1D series cursor, and empty Unidad de Medida parser guard", async () => {
    const cat = loadCatalog(2026);
    // 1. MUNIS.10.05 & 'huamalies' resolve cleanly
    const byId = searchEntities(cat, { query: "MUNIS.10.05" });
    expect(byId.exact_match?.id).toBe("MUNIS.10.05");
    expect(byId.exact_match?.params).toEqual({
      "1": "M",
      "37": "M",
      "5": "10",
      "6": "05",
    });
    const byName = searchEntities(cat, { query: "huamalies" });
    expect(byName.candidates.some((c) => c.id === "MUNIS.10.05")).toBe(true);

    // 2. filters.provincia builds exact 1=M&37=M&5=10&6=05&7= URL
    const qProv = buildNavegarQuery({
      year: 2026,
      by: "municipalidad",
      filters: { provincia: "huamalies" },
      catalog: cat,
    });
    expect(qProv.url).toContain("1=M&37=M&5=10&6=05&7=&");

    // 3. format:"rows" on municipalidades populates ubigeo, departamento, provincia
    const monzon = cat.entities.find(
      (e) =>
        e.kind === "municipalidad" &&
        e.departamento === "HUANUCO" &&
        e.nombre.includes("MONZON"),
    );
    expect(monzon).toBeDefined();
    const monzonUbigeo = monzon?.label_mef.slice(0, 6) ?? "";
    const muniHtml = makePage("03 de diciembre de 2026", [
      {
        code: monzon?.code ?? "",
        label: monzon?.label_mef ?? "",
        pia: "5000000.00",
        pim: "8000000.00",
        dev: "6000000.00",
      },
    ]);
    const tMuni = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async () => new Response(muniHtml, { status: 200 }),
    });
    const muniRows = await queryBudget({
      entity: "MUNIS.10.05",
      year: 2026,
      by: "municipalidad",
      format: "rows",
      transport: tMuni,
      noCache: true,
    });
    const tidy0 = (
      muniRows.data as { tidy_rows?: Array<Record<string, unknown>> } | null
    )?.tidy_rows?.[0];
    expect(tidy0?.ubigeo).toBe(monzonUbigeo);
    expect(tidy0?.departamento_code).toBe("10");
    expect(tidy0?.departamento).toBe("HUANUCO");
    expect(tidy0?.provincia_code).toBe("05");
    expect(tidy0?.provincia).toBe("HUAMALIES");

    // 4. 1D querySeries (without by) enforces budget, marks truncated + pending_years + next_cursor, and resumes
    const s2023 = makePage("31 de diciembre de 2023", [
      {
        code: "5-23",
        label: "5-23: BIENES",
        pia: "100.00",
        pim: "100.00",
        dev: "80.00",
      },
    ]);
    const s2024 = makePage("31 de diciembre de 2024", [
      {
        code: "5-23",
        label: "5-23: BIENES",
        pia: "120.00",
        pim: "120.00",
        dev: "90.00",
      },
    ]);
    const s2025 = makePage("31 de diciembre de 2025", [
      {
        code: "5-23",
        label: "5-23: BIENES",
        pia: "140.00",
        pim: "140.00",
        dev: "110.00",
      },
    ]);
    const t1d = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (u) => {
        const s = String(u);
        if (s.includes("y=2023")) return new Response(s2023, { status: 200 });
        if (s.includes("y=2024")) return new Response(s2024, { status: 200 });
        return new Response(s2025, { status: 200 });
      },
    });
    const ser1 = await querySeries({
      entity: "MUNI.300865",
      from: 2023,
      to: 2025,
      transport: t1d,
      noCache: true,
      budget: createFetchBudget({ isHttp: true, maxRequests: 2 }),
    });
    expect(ser1.page.truncated).toBe(true);
    expect(ser1.data?.actual_from).toBe(2023);
    expect(ser1.data?.actual_to).toBe(2024);
    expect(ser1.data?.pending_years).toEqual([2025]);
    expect(ser1.page.next_cursor).toBeDefined();

    const ser2 = await querySeries({
      entity: "MUNI.300865",
      from: 2023,
      to: 2025,
      cursor: ser1.page.next_cursor ?? undefined,
      transport: t1d,
      noCache: true,
      budget: createFetchBudget({ isHttp: true, maxRequests: 2 }),
    });
    expect(ser2.page.truncated).toBe(false);
    expect(ser2.data?.actual_from).toBe(2025);
    expect(ser2.data?.pending_years).toEqual([]);
    expect(ser2.data?.series.length).toBe(1);

    // 5. Empty Unidad de Medida in tr.More NEVER captures "Avance Físico: 0 (0.0 %)" AND blank td[1] recovers from aria-label
    const emptyUnitHtml = `<!doctype html><html><body>
      <span id="ctl00_CPH1_LblLastUpdate">Información actualizada al 03 de diciembre de 2026</span>
      <span id="ctl00_CPH1_Pager1_LblFirstRecord">1</span>
      <span id="ctl00_CPH1_Pager1_LblLastRecord">1</span>
      <span id="ctl00_CPH1_Pager1_LblItemCount">1</span>
      <table class="Data">
        <tr id="tr0">
          <td rowspan="2"><input type="radio" name="grp1" value="300025-41/0/91398/0/0/0/0/0" aria-label="LIMPIEZA DE CAUCES Y DEFENSAS, PIA: 0, PIM: 91,398"></td>
          <td>00001-300025: </td>
          <td>0</td><td>91,398</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0</td><td>0.0</td>
        </tr>
        <tr class="More">
          <td colspan="9">Cantidad: 0<br>Unidad de Medida: <br>Avance Físico: 0 (0.0 %)&nbsp;</td>
        </tr>
      </table>
    </body></html>`;
    const parsedEmpty = parseNavegarHtml(
      emptyUnitHtml,
      "https://example.test/empty-meta",
    );
    expect(parsedEmpty.rows[0]?.meta_fisica?.unidad_medida).toBeNull();
    expect(parsedEmpty.rows[0]?.meta_fisica?.cantidad).toBe(0);
    expect(parsedEmpty.rows[0]?.meta_fisica?.avance_fisico).toBe(0);
    expect(parsedEmpty.rows[0]?.label).toContain(
      "LIMPIEZA DE CAUCES Y DEFENSAS",
    );
    expect(
      (parsedEmpty.warnings ?? []).some(
        (w) => w.code === "META_FISICA_INCOMPLETA",
      ),
    ).toBe(true);
  });
});

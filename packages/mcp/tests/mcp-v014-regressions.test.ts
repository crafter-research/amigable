import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  MefTransport,
  loadCatalog,
  parseNavegarHtml,
  querySeries,
  recordEvidenceHtml,
  searchEntities,
} from "../../core/src/index.ts";
import { handleMcpWebRequest } from "../src/http.ts";
import { dispatchMcpRequest } from "../src/mcp-dispatch.ts";
import { MODERN_PROTOCOL_VERSION, McpSession } from "../src/mcp-session.ts";

const MODERN_META = {
  "io.modelcontextprotocol/protocolVersion": MODERN_PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
};

describe("v0.1.4 regressions: fuzzy typos, provias, aliases, Cusco ranking, historical UEs, MIDIS 2020, partial month, evidence, prompts, CORS", () => {
  test("typo-tolerant offline fuzzy fallback suggests exact targets without auto-selecting", () => {
    const cat = loadCatalog(2026);

    const r1 = searchEntities(cat, { query: "minsterio de salud" });
    expect(r1.exact_match).toBeNull();
    expect(r1.fuzzy_match).toBe(true);
    expect(r1.candidates.some((c) => c.id === "E.11.011")).toBe(true);

    const r2 = searchEntities(cat, { query: "mirafores" });
    expect(r2.exact_match).toBeNull();
    expect(r2.fuzzy_match).toBe(true);
    expect(r2.candidates.some((c) => c.id === "MUNI.301271")).toBe(true);

    const r3 = searchEntities(cat, { query: "gobierno regional de arequpa" });
    expect(r3.exact_match).toBeNull();
    expect(r3.fuzzy_match).toBe(true);
    expect(r3.candidates[0]?.id).toBe("R.99.443");
  });

  test("provias matches BOTH Provias Nacional (PRO VIAS) and Provias Descentralizado (never silent unique pick)", () => {
    const cat = loadCatalog(2026);
    const res = searchEntities(cat, { query: "provias" });
    expect(res.exact_match).toBeNull();
    const ids = res.candidates.map((c) => c.id);
    expect(ids).toContain("UE.1078");
    expect(ids).toContain("UE.1250");
  });

  test("key aliases (PRONIED, SERVIR, AGRORURAL, MINAGRI->MIDAGRI, OSCE->OECE) and municipalidad de cuzco ranking", () => {
    const cat = loadCatalog(2026);
    expect(searchEntities(cat, { query: "PRONIED" }).exact_match?.id).toBe(
      "UE.1253",
    );
    expect(searchEntities(cat, { query: "SERVIR" }).exact_match?.id).toBe(
      "E.01.023",
    );
    expect(searchEntities(cat, { query: "AGRORURAL" }).exact_match?.id).toBe(
      "UE.1296",
    );
    expect(
      searchEntities(cat, { query: "PROVIAS NACIONAL" }).exact_match?.id,
    ).toBe("UE.1078");
    expect(searchEntities(cat, { query: "minagri" }).exact_match?.id).toBe(
      "E.13.013",
    );
    expect(searchEntities(cat, { query: "osce" }).exact_match?.id).toBe(
      "E.09.059",
    );

    // "municipalidad de cuzco" must rank Municipalidad Provincial del Cuzco #1 (ahead of Megantoni)
    const cuscoMuni = searchEntities(cat, { query: "municipalidad de cuzco" });
    expect(cuscoMuni.candidates[0]?.id).toBe("MUNI.300684");
  });

  test("historical UEs (2016-2025) including Qali Warma UE.1456 -> PAE UE.1786 resolve offline with active_years", () => {
    const cat = loadCatalog(2026);
    const byId = searchEntities(cat, { query: "UE.1456" });
    expect(byId.exact_match?.id).toBe("UE.1456");
    expect(byId.exact_match?.historical).toBe(true);
    expect(byId.exact_match?.active_years).toEqual([2016, 2025]);
    expect(byId.exact_match?.replaced_by?.id).toBe("UE.1786");

    const byName = searchEntities(cat, { query: "qali warma" });
    expect(byName.exact_match?.id).toBe("UE.1456");
  });

  test("MIDIS 2020 blank PIA (Juntos/Pension 65) and PIM=0 blank execution (Progresa 1690) parse cleanly with BLANK_FIELD_ZERO warning", () => {
    const html = `<html><body>
      <span id="ctl00_CPH1_LblLastUpdate">Información actualizada al 31 de Diciembre de 2020.</span>
      <span id="ctl00_CPH1_Pager1_LblFirstRecord">1</span>
      <span id="ctl00_CPH1_Pager1_LblLastRecord">2</span>
      <span id="ctl00_CPH1_Pager1_LblItemCount">2</span>
      <table class="Data">
        <tr>
          <td><input type="radio" name="grp1" value="1428//2978224611/2962052743.65/2962036011.81/2962022022.81/2949930385.13/2962566194.52" /></td>
          <td>005-1428: JUNTOS</td>
          <td></td><td>2,978,224,611</td><td>2,962,566,195</td><td>2,962,052,744</td><td>2,962,036,012</td><td>2,962,022,023</td><td>2,949,930,385</td><td>99.5</td>
        </tr>
        <tr>
          <td><input type="radio" name="grp1" value="1690/1905583092/0/////" /></td>
          <td>009-1690: MIDIS - PROGRESA</td>
          <td>1,905,583,092</td><td>0</td><td></td><td></td><td></td><td></td><td></td><td>0.0</td>
        </tr>
      </table>
    </body></html>`;

    const parsed = parseNavegarHtml(html, "https://example.test/midis-2020");
    expect(parsed.rows.length).toBe(2);
    expect(parsed.rows[0]?.pia_c).toBe(0);
    expect(parsed.rows[0]?.pim_c).toBe(297822461100);
    expect(parsed.rows[1]?.pia_c).toBe(190558309200);
    expect(parsed.rows[1]?.pim_c).toBe(0);
    expect(parsed.rows[1]?.devengado_c).toBe(0);
    expect(parsed.warnings?.some((w) => w.code === "BLANK_FIELD_ZERO")).toBe(
      true,
    );
  });

  test("monthly series flags PARTIAL_MONTH_YOY when final month is in-progress vs full prior-year month", async () => {
    const mkMes = (asOf: string, decDev: string) => `<html><body>
      <span id="ctl00_CPH1_LblLastUpdate">Información actualizada al ${asOf}.</span>
      <span id="ctl00_CPH1_Pager1_LblFirstRecord">1</span>
      <span id="ctl00_CPH1_Pager1_LblLastRecord">1</span>
      <span id="ctl00_CPH1_Pager1_LblItemCount">1</span>
      <table class="Data"><tr>
        <td><input type="radio" name="grp1" value="12///${decDev}/${decDev}/${decDev}/${decDev}/${decDev}" /></td>
        <td>12: Diciembre</td><td></td><td></td><td>${Math.round(Number(decDev)).toLocaleString("en-US")}</td><td>${Math.round(Number(decDev)).toLocaleString("en-US")}</td><td>${Math.round(Number(decDev)).toLocaleString("en-US")}</td><td>${Math.round(Number(decDev)).toLocaleString("en-US")}</td><td>${Math.round(Number(decDev)).toLocaleString("en-US")}</td><td></td>
      </tr></table>
    </body></html>`;
    const mkParent = (asOf: string, dev: string) => `<html><body>
      <span id="ctl00_CPH1_LblLastUpdate">Información actualizada al ${asOf}.</span>
      <span id="ctl00_CPH1_Pager1_LblFirstRecord">1</span>
      <span id="ctl00_CPH1_Pager1_LblLastRecord">1</span>
      <span id="ctl00_CPH1_Pager1_LblItemCount">1</span>
      <table class="Data"><tr>
        <td><input type="radio" name="grp1" value="5-2-3/1000000/1000000/${dev}/${dev}/${dev}/${dev}/${dev}" /></td>
        <td>5-2-3: BIENES Y SERVICIOS</td><td>1,000,000</td><td>1,000,000</td><td>${Math.round(Number(dev)).toLocaleString("en-US")}</td><td>${Math.round(Number(dev)).toLocaleString("en-US")}</td><td>${Math.round(Number(dev)).toLocaleString("en-US")}</td><td>${Math.round(Number(dev)).toLocaleString("en-US")}</td><td>${Math.round(Number(dev)).toLocaleString("en-US")}</td><td>50.0</td>
      </tr></table>
    </body></html>`;

    const tr = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (u) => {
        const is2025 = String(u).includes("y=2025");
        const isMes = String(u).includes("23=&");
        const html = isMes
          ? mkMes(
              is2025 ? "31 de Diciembre de 2025" : "02 de Diciembre de 2026",
              is2025 ? "500000.00" : "25000.00",
            )
          : mkParent(
              is2025 ? "31 de Diciembre de 2025" : "02 de Diciembre de 2026",
              is2025 ? "500000.00" : "25000.00",
            );
        return new Response(html, { status: 200 });
      },
    });

    const res = await querySeries({
      entity: "E.11.011",
      from: 2025,
      to: 2026,
      freq: "mensual",
      noCache: true,
      transport: tr,
    });
    expect(res.warnings.some((w) => w.code === "PARTIAL_MONTH_YOY")).toBe(true);
  });

  test("MCP exposes outputSchema on all 11 tools (10 de consulta + submit_feedback), prompts/list+get, verifiable amigable://evidence/{sha256}, and CORS headers", async () => {
    const session = new McpSession();

    // 1. outputSchema on all 11 tools
    const list = await dispatchMcpRequest(session, "tools/list", {
      _meta: MODERN_META,
    });
    const tools = list.tools as Array<{
      name: string;
      outputSchema?: Record<string, unknown>;
    }>;
    expect(tools.length).toBe(11);
    for (const t of tools) {
      expect(t.outputSchema?.type).toBe("object");
    }

    // 2. prompts/list + prompts/get
    const pList = await dispatchMcpRequest(session, "prompts/list", {
      _meta: MODERN_META,
    });
    const prompts = pList.prompts as Array<{ name: string }>;
    expect(prompts.map((p) => p.name)).toEqual([
      "auditoria_entidad",
      "comparar_entidades",
      "investigar_obra_cui",
    ]);
    const pGet = await dispatchMcpRequest(session, "prompts/get", {
      name: "auditoria_entidad",
      arguments: { entidad: "MINSA", anio: "2026" },
      _meta: MODERN_META,
    });
    expect((pGet.messages as Array<unknown>).length).toBe(1);

    // 3. resources/templates/list + amigable://evidence/{sha256} hash verification
    const templates = await dispatchMcpRequest(
      session,
      "resources/templates/list",
      { _meta: MODERN_META },
    );
    expect(
      (templates.resourceTemplates as Array<{ uriTemplate: string }>)[0]
        ?.uriTemplate,
    ).toBe("amigable://evidence/{sha256}");

    const sampleHtml = "<html><body>MEF proof sample</body></html>";
    const hash = createHash("sha256").update(sampleHtml, "utf8").digest("hex");
    recordEvidenceHtml({
      body_sha256: hash,
      url: "https://apps5.mineco.gob.pe/test",
      portal_url: "https://apps5.mineco.gob.pe/portal",
      as_of: "2026-12-02",
      fetched_at: "2026-12-04T00:00:00Z",
      html: sampleHtml,
    });
    const ev = await dispatchMcpRequest(session, "resources/read", {
      uri: `amigable://evidence/${hash}`,
      _meta: MODERN_META,
    });
    const evText = (ev.contents as Array<{ text: string }>)[0]?.text ?? "";
    expect(createHash("sha256").update(evText, "utf8").digest("hex")).toBe(
      hash,
    );

    // 4. HTTP CORS headers on OPTIONS and POST
    const optRes = await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", { method: "OPTIONS" }),
    );
    expect(optRes.status).toBe(204);
    expect(optRes.headers.get("access-control-allow-origin")).toBe("*");
    expect(optRes.headers.get("access-control-allow-methods")).toContain(
      "POST",
    );
  });
});

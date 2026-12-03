import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type AmigableError,
  PACKAGE_ROOT,
  buildNavegarQuery,
  compareEntities,
  getBundledSkill,
  listBundledSkills,
  listCatalogDimension,
  loadCatalog,
  querySeries,
  resolveCategoriaFilter,
  resolveFuncionFilter,
} from "../src/index.ts";
import { MefTransport } from "../src/transport.ts";

function makeSyntheticPage(
  asOfText: string,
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
    av: string;
  }>,
): string {
  const trs = rows
    .map(
      (r) =>
        `<tr><td><input type="radio" name="grp1" value="${r.code}/${r.pia}/${r.pim}/${r.ca}/${r.cm}/${r.dev}/${r.gir}/${r.cert}" /></td><td>${r.label}</td><td>${r.pia ? Math.round(Number(r.pia)).toLocaleString("en-US") : ""}</td><td>${r.pim ? Math.round(Number(r.pim)).toLocaleString("en-US") : ""}</td><td>${Math.round(Number(r.cert)).toLocaleString("en-US")}</td><td>${Math.round(Number(r.ca)).toLocaleString("en-US")}</td><td>${Math.round(Number(r.cm)).toLocaleString("en-US")}</td><td>${Math.round(Number(r.dev)).toLocaleString("en-US")}</td><td>${Math.round(Number(r.gir)).toLocaleString("en-US")}</td><td>${r.av}</td></tr>`,
    )
    .join("");
  return `<html><body><span id="ctl00_CPH1_LblLastUpdate">Información actualizada al ${asOfText}.</span><span id="ctl00_CPH1_Pager1_LblFirstRecord">1</span><span id="ctl00_CPH1_Pager1_LblLastRecord">${rows.length}</span><span id="ctl00_CPH1_Pager1_LblItemCount">${rows.length}</span><table class="Data">${trs}</table></body></html>`;
}

describe("source feeds, offline dimensions, compare, series, and evergreen skills", () => {
  test("buildNavegarQuery routes diario vs mensual to their official MEF endpoints", () => {
    const diario = buildNavegarQuery({
      year: 2026,
      source: "diario",
      by: "nivel",
    });
    const mensual = buildNavegarQuery({
      year: 2026,
      source: "mensual",
      by: "nivel",
    });
    expect(diario.url).toContain("/transparencia/Navegador/Navegar_7.aspx");
    expect(diario.portal_url).toContain(
      "/transparencia/Navegador/default.aspx",
    );
    expect(mensual.url).toContain("/transparencia/mensual/Navegar_6.aspx");
    expect(mensual.portal_url).toContain("/transparencia/mensual/default.aspx");
  });

  test("offline catalog resolves categorias (91) and funciones (25) by text or code", () => {
    const catalog = loadCatalog(2026);
    expect(catalog.dimensions?.categorias.length).toBeGreaterThanOrEqual(80);
    expect(catalog.dimensions?.funciones.length).toBeGreaterThanOrEqual(20);

    expect(resolveCategoriaFilter("materno neonatal", catalog)).toBe("0002");
    expect(resolveCategoriaFilter("0002", catalog)).toBe("0002");
    expect(resolveFuncionFilter("transporte", catalog)).toBe("15");
    expect(resolveFuncionFilter("20", catalog)).toBe("20");

    // Ambiguous text in categorias throws AMBIGUOUS_ALIAS (exit 2)
    let amb: AmigableError | null = null;
    try {
      resolveCategoriaFilter("salud", catalog);
    } catch (e) {
      amb = e as AmigableError;
    }
    expect(amb?.code).toBe("AMBIGUOUS_ALIAS");
    expect(amb?.exitCode).toBe(2);

    const listRes = listCatalogDimension("categorias", 2026, "materno");
    expect(listRes.items.some((i) => i.code === "0002")).toBe(true);
  });

  test("compareEntities ranks entities by avance, builds shared-program matrix, and blocks MIXED_CUTOFF", async () => {
    const transport = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (input) => {
        const u = String(input);
        if (u.includes("2=11&3=011")) {
          return new Response(
            makeSyntheticPage("02 de diciembre de 2026", [
              {
                code: "0002",
                label: "0002: SALUD MATERNO NEONATAL",
                pia: "100.00",
                pim: "100.00",
                cert: "90.00",
                ca: "85.00",
                cm: "85.00",
                dev: "80.00",
                gir: "79.00",
                av: "80.0",
              },
              {
                code: "9001",
                label: "9001: ACCIONES CENTRALES",
                pia: "100.00",
                pim: "100.00",
                cert: "95.00",
                ca: "90.00",
                cm: "90.00",
                dev: "80.00",
                gir: "75.00",
                av: "80.0",
              },
            ]),
            { status: 200 },
          );
        }
        return new Response(
          makeSyntheticPage("02 de diciembre de 2026", [
            {
              code: "9001",
              label: "9001: ACCIONES CENTRALES",
              pia: "200.00",
              pim: "200.00",
              cert: "120.00",
              ca: "110.00",
              cm: "100.00",
              dev: "100.00",
              gir: "95.00",
              av: "50.0",
            },
          ]),
          { status: 200 },
        );
      },
    });

    const res = await compareEntities({
      entities: ["minedu", "minsa"],
      year: 2026,
      by: "categoria",
      sort: "-avance",
      noCache: true,
      transport,
    });
    expect(res.data?.comparison.length).toBe(2);
    expect(res.data?.comparison[0]?.entity.id).toBe("E.11.011"); // 80.0% > 50.0%
    expect(res.data?.comparison[0]?.rank).toBe(1);
    expect(res.data?.comparison[1]?.rank).toBe(2);
    // 9001 is shared by both entities so it ranks first in matrix
    expect(res.data?.matrix[0]?.code).toBe("9001");
    expect(res.data?.matrix[0]?.shared_count).toBe(2);

    // Now test MIXED_CUTOFF across compared entities -> exit 5
    const mixedTransport = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (input) => {
        const u = String(input);
        const dateStr = u.includes("2=11&3=011")
          ? "02 de diciembre de 2026"
          : "03 de diciembre de 2026";
        return new Response(
          makeSyntheticPage(dateStr, [
            {
              code: "5-2-3",
              label: "5-23: BIENES Y SERVICIOS",
              pia: "100.00",
              pim: "100.00",
              cert: "90.00",
              ca: "90.00",
              cm: "90.00",
              dev: "80.00",
              gir: "80.00",
              av: "80.0",
            },
          ]),
          { status: 200 },
        );
      },
    });
    let mixedErr: AmigableError | null = null;
    try {
      await compareEntities({
        entities: ["minsa", "minedu"],
        year: 2026,
        noCache: true,
        transport: mixedTransport,
      });
    } catch (e) {
      mixedErr = e as AmigableError;
    }
    expect(mixedErr?.code).toBe("MIXED_CUTOFF");
    expect(mixedErr?.exitCode).toBe(5);
  });

  test("querySeries builds annual YoY series and continuous monthly series with PAGE_CAP guard", async () => {
    const transport = new MefTransport({
      minIntervalMs: 0,
      fetchImpl: async (input) => {
        const u = String(input);
        const is2025 = u.includes("y=2025");
        if (u.includes("23=")) {
          return new Response(
            makeSyntheticPage(
              is2025 ? "31 de diciembre de 2025" : "02 de diciembre de 2026",
              [
                {
                  code: "1",
                  label: "'Enero",
                  pia: "",
                  pim: "",
                  cert: "50.00",
                  ca: "40.00",
                  cm: "40.00",
                  dev: is2025 ? "20.00" : "30.00",
                  gir: "20.00",
                  av: "",
                },
                {
                  code: "2",
                  label: "'Febrero",
                  pia: "",
                  pim: "",
                  cert: "50.00",
                  ca: "40.00",
                  cm: "40.00",
                  dev: is2025 ? "30.00" : "45.00",
                  gir: "30.00",
                  av: "",
                },
              ],
            ),
            { status: 200 },
          );
        }
        return new Response(
          makeSyntheticPage(
            is2025 ? "31 de diciembre de 2025" : "02 de diciembre de 2026",
            [
              {
                code: "5-2-3",
                label: "5-23: BIENES Y SERVICIOS",
                pia: is2025 ? "100.00" : "120.00",
                pim: is2025 ? "100.00" : "150.00",
                cert: "100.00",
                ca: "90.00",
                cm: "90.00",
                dev: is2025 ? "80.00" : "100.00",
                gir: "80.00",
                av: is2025 ? "80.0" : "66.7",
              },
            ],
          ),
          { status: 200 },
        );
      },
    });

    const ann = await querySeries({
      entity: "minsa",
      from: 2025,
      to: 2026,
      freq: "anual",
      noCache: true,
      transport,
    });
    expect(ann.data?.series.length).toBe(2);
    expect(ann.data?.series[1]?.yoy_pim_pct).toBe(50); // 100 -> 150 = +50%
    expect(ann.data?.series[1]?.yoy_devengado_pct).toBe(25); // 80 -> 100 = +25%
    expect(ann.warnings.some((w) => w.code === "YTD_VS_FULL_YEAR")).toBe(true);

    const mon = await querySeries({
      entity: "minsa",
      from: 2025,
      to: 2026,
      freq: "mensual",
      noCache: true,
      transport,
    });
    expect(mon.data?.series.map((p) => p.period)).toEqual([
      "2025-01",
      "2025-02",
      "2026-01",
      "2026-02",
    ]);
    expect(mon.data?.series[2]?.yoy_devengado_pct).toBe(50); // 20 -> 30 = +50%
    expect(mon.data?.series[3]?.acumulado_devengado).toBe("75.00");

    // Monthly series > 5 years throws PAGE_CAP
    let capErr: AmigableError | null = null;
    try {
      await querySeries({
        entity: "minsa",
        from: 2018,
        to: 2026,
        freq: "mensual",
        transport,
      });
    } catch (e) {
      capErr = e as AmigableError;
    }
    expect(capErr?.code).toBe("PAGE_CAP");
    expect(capErr?.exitCode).toBe(2);
  });

  test("evergreen binary skills (skills list / skills get core) and stub SKILL.md stay in sync", () => {
    const listed = listBundledSkills();
    expect(listed.map((s) => s.name)).toEqual([
      "core",
      "operario",
      "auditoria",
    ]);

    const core = getBundledSkill("core");
    expect(core.markdown).toContain("amigable core");
    expect(core.refs_included).toEqual([]);

    const withRef = getBundledSkill("core", { refs: ["trampas"] });
    expect(withRef.refs_included).toEqual(["trampas"]);
    expect(withRef.markdown).toContain("<!-- ref: methodology/trampas.md -->");

    const full = getBundledSkill("core", { full: true });
    expect(full.refs_included.length).toBe(4);

    // Verify SKILL.md is a short evergreen stub pointing to `amigable skills get core`
    const stub = readFileSync(
      join(PACKAGE_ROOT, "skills", "amigable", "SKILL.md"),
      "utf8",
    );
    expect(stub.split("\n").length).toBeLessThan(60);
    expect(stub).toContain("amigable skills get core");
  });
});

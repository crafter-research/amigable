import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderBudgetCsv } from "../../cli/src/format.ts";
import {
  AmigableError,
  type AmigableErrorCode,
  DiskCache,
  type ExitCode,
  MAX_SUPPORTED_YEAR,
  MefTransport,
  PACKAGE_ROOT,
  buildNavegarQuery,
  buildSummaryMetrics,
  computeExactRest,
  computePhaseGaps,
  formatCentavos,
  getAvance,
  loadCatalog,
  parseCentavos,
  parseLastUpdate,
  parseNavegarHtml,
  queryBudget,
  resolveEntityOrThrow,
  resolveFuenteAlias,
  resolveGenericaAlias,
  resolveRubroAlias,
  sanitizeLabel,
  searchEntities,
  sha256Hex,
  sumRawRows,
  validateAndBuildRawQuery,
  writeEvidenceArtifact,
} from "../src/index.ts";

function readFixture(name: string): string {
  return readFileSync(join(PACKAGE_ROOT, "fixtures", "html", name), "utf8");
}

function expectAmigableError(
  fn: () => unknown,
  code: AmigableErrorCode,
  exitCode: ExitCode,
): AmigableError {
  try {
    fn();
    throw new Error(`Expected AmigableError(${code}), got no error`);
  } catch (err) {
    expect(err).toBeInstanceOf(AmigableError);
    const qe = err as AmigableError;
    expect(qe.code).toBe(code);
    expect(qe.exitCode).toBe(exitCode);
    return qe;
  }
}

describe("money and centavos exactness", () => {
  test("parses exact centavos without float drift", () => {
    expect(parseCentavos("")).toBeNull();
    expect(parseCentavos("0")).toBe(0);
    expect(parseCentavos("285146328331.40")).toBe(28514632833140);
    expect(parseCentavos("123.5")).toBe(12350);
    expect(parseCentavos("-45.05")).toBe(-4505);
    expect(formatCentavos(28514632833140)).toBe("285146328331.40");
    expect(formatCentavos(-4505)).toBe("-45.05");
  });

  test("rejects malformed numeric payload with SCHEMA_DRIFT (exit 5)", () => {
    expectAmigableError(() => parseCentavos("12.345"), "SCHEMA_DRIFT", 5);
    expectAmigableError(() => parseCentavos("abc"), "SCHEMA_DRIFT", 5);
  });

  test("parses Spanish MEF cutoff date", () => {
    expect(parseLastUpdate("02 de diciembre de 2026.")).toBe("2026-12-02");
    expect(parseLastUpdate("9 de setiembre de 2025")).toBe("2025-09-09");
    expect(parseLastUpdate("invalido")).toBeNull();
  });
});

describe("parseNavegarHtml against real and mutated fixtures", () => {
  test("parses total-2026.html with exact Certificacion (not 81)", () => {
    const parsed = parseNavegarHtml(readFixture("total-2026.html"));
    expect(parsed.as_of).toBe("2026-12-02");
    expect(parsed.rows.length).toBe(1);
    const total = parsed.rows[0];
    expect(total).toBeDefined();
    expect(total?.pia_c).toBe(25756161914300);
    expect(total?.pim_c).toBe(30298924719200);
    expect(total?.certificacion_c).toBeGreaterThan(28000000000000);
  });

  test("parses minsa-generica.html and minsa-mes.html with exact monthly sum parity", () => {
    const gen = parseNavegarHtml(readFixture("minsa-generica.html"));
    const mes = parseNavegarHtml(readFixture("minsa-mes.html"));
    expect(gen.as_of).toBe(mes.as_of);
    const g521 = gen.rows.find((r) => r.code === "5-2-1");
    expect(g521?.pia_c).toBe(633444354500);
    expect(mes.rows.length).toBe(12);
    // PIA/PIM must be null (never 0) on Mes dimension
    expect(mes.rows[0]?.pia_c).toBeNull();
    expect(mes.rows[0]?.pim_c).toBeNull();
    // Leading Excel apostrophe stripped from label ("1: 'Enero" -> "1: Enero")
    expect(mes.rows[0]?.label).toBe("1: Enero");
    // Exact monthly flow sum == annual devengado to the centavo
    const genDev = sumRawRows(gen.rows).devengado_c;
    const mesDev = sumRawRows(mes.rows).devengado_c;
    expect(mesDev).toBe(genDev);
  });

  test("parses cusco-proyectos.html handling rowspan=2 and tr.More Invierte.pe SSI link", () => {
    const parsed = parseNavegarHtml(readFixture("cusco-proyectos.html"));
    expect(parsed.rows.length).toBeGreaterThan(0);
    const withCui = parsed.rows.filter((r) => r.cui !== null);
    expect(withCui.length).toBeGreaterThan(0);
    expect(withCui[0]?.ssi_url).toBe(
      `https://ofi5.mef.gob.pe/ssi/Ssi/Index?codigo=${withCui[0]?.cui}&tipo=2`,
    );
  });

  test("rejects ASP.NET HTTP-200 error pages (y=2011 on Navegar_7, of=col9) as UPSTREAM_SOFT_404 (exit 4)", () => {
    const err2011 = expectAmigableError(
      () => parseNavegarHtml(readFixture("y2011-navegar7.html")),
      "UPSTREAM_SOFT_404",
      4,
    );
    expect(err2011.message).toContain("Ha surgido un error");
    expectAmigableError(
      () => parseNavegarHtml(readFixture("of-col9.html")),
      "UPSTREAM_SOFT_404",
      4,
    );
  });

  test("detects soft-404 and Imperva block (exit 4)", () => {
    expectAmigableError(
      () => parseNavegarHtml(readFixture("soft-404.html")),
      "UPSTREAM_SOFT_404",
      4,
    );
    expectAmigableError(
      () => parseNavegarHtml(readFixture("imperva-403.html")),
      "UPSTREAM_BLOCKED",
      4,
    );
  });

  test("aborts with exit 5 on SCHEMA_DRIFT (7-field grp1) and PARSE_MISMATCH (altered visible td)", () => {
    expectAmigableError(
      () => parseNavegarHtml(readFixture("grp1-7campos.html")),
      "SCHEMA_DRIFT",
      5,
    );
    expectAmigableError(
      () => parseNavegarHtml(readFixture("td-alterado.html")),
      "PARSE_MISMATCH",
      5,
    );
  });
});

describe("query validation, aliases, and static guardrails", () => {
  test("blocks unsupported years, invalid sort, missing parent, unbounded projects, and incomplete ancestry", () => {
    expectAmigableError(
      () => buildNavegarQuery({ year: 2011 }),
      "UNSUPPORTED_YEAR",
      2,
    );
    expectAmigableError(
      () => buildNavegarQuery({ year: MAX_SUPPORTED_YEAR + 1 }),
      "UNSUPPORTED_YEAR",
      2,
    );
    expectAmigableError(
      () => buildNavegarQuery({ year: 2026, by: "subgenerica" }),
      "MISSING_PARENT_FILTER",
      2,
    );
    expectAmigableError(
      () => buildNavegarQuery({ year: 2026, by: "proyecto" }),
      "TOO_LARGE",
      2,
    );
    expectAmigableError(
      () => buildNavegarQuery({ year: 2026, by: "mes", sortField: "pim" }),
      "METRIC_NOT_AVAILABLE_FOR_DIMENSION",
      2,
    );
    expectAmigableError(
      () => buildNavegarQuery({ year: 2026, psize: 6000 }),
      "PAGE_CAP",
      2,
    );
    expectAmigableError(
      () => validateAndBuildRawQuery("0=&3=011&24=&y=2026"),
      "INCOMPLETE_ANCESTRY",
      2,
    );
    expectAmigableError(
      () => validateAndBuildRawQuery("0=&6=01&24=&y=2026"),
      "INCOMPLETE_ANCESTRY",
      2,
    );
    expectAmigableError(
      () => validateAndBuildRawQuery("0=&1=&y=2026&of=col9&od=1"),
      "INVALID_SORT",
      2,
    );
  });

  test("always emits _uhc=yes in canonical URL", () => {
    const q = buildNavegarQuery({ year: 2026, by: "nivel" });
    expect(q.url).toContain("_uhc=yes");
    expect(q.portal_url).toContain("default.aspx?");
  });

  test("resolves observed classifier aliases and flags ambiguous 2.4/2.5", () => {
    expect(resolveGenericaAlias("2.3")).toBe("5-2-3");
    expect(resolveGenericaAlias("2.6")).toBe("6-2-6");
    expect(resolveGenericaAlias("2.8")).toBe("7-2-8");
    expectAmigableError(
      () => resolveGenericaAlias("2.4"),
      "AMBIGUOUS_ALIAS",
      2,
    );
    expectAmigableError(
      () => resolveGenericaAlias("2.5"),
      "AMBIGUOUS_ALIAS",
      2,
    );
    expect(resolveFuenteAlias("RO")).toBe("1");
    expect(resolveFuenteAlias("RDR")).toBe("2");
    expect(resolveRubroAlias("FONCOMUN")).toBe("07");
    expect(resolveRubroAlias("CANON")).toBe("18");
  });

  test("CI invariant: zero .History selectors in core and zero Bun.* calls in packages/*/src", () => {
    const walkTs = (dir: string): string[] => {
      const files: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) files.push(...walkTs(full));
        else if (entry.name.endsWith(".ts")) files.push(full);
      }
      return files;
    };
    const coreDir = join(PACKAGE_ROOT, "packages", "core", "src");
    for (const file of walkTs(coreDir)) {
      const content = readFileSync(file, "utf8");
      expect(content.includes("table.History")).toBe(false);
      expect(content.includes(".History")).toBe(false);
      expect(content.includes("Bun.")).toBe(false);
    }
    for (const pkg of ["cli", "mcp"]) {
      const dir = join(PACKAGE_ROOT, "packages", pkg, "src");
      for (const file of walkTs(dir)) {
        const content = readFileSync(file, "utf8");
        expect(content.includes("Bun.")).toBe(false);
      }
    }
  });
});

describe("entity resolver on real bundled 2026 catalog", () => {
  const catalog = loadCatalog(2026);

  test("catalog has verified integrity and full counts", () => {
    expect(catalog.integrity.pliegos_parity_ok).toBe(true);
    expect(catalog.counts.pliegos_nacionales).toBe(177);
    expect(catalog.counts.municipalidades).toBe(1892);
  });

  test("resolves acronyms, exact IDs, UBIGEO, and CUZCO/CUSCO normalization", () => {
    expect(resolveEntityOrThrow(catalog, "minsa").id).toBe("E.11.011");
    expect(resolveEntityOrThrow(catalog, "E.11.011").params).toEqual({
      "1": "E",
      "2": "11",
      "3": "011",
    });
    expect(resolveEntityOrThrow(catalog, "150101").id).toBe("MUNI.301250");
    expect(
      resolveEntityOrThrow(catalog, "municipalidad provincial del cusco").id,
    ).toBe("MUNI.300684");
    expect(
      resolveEntityOrThrow(catalog, "municipalidad provincial del cusco")
        .params,
    ).toEqual({
      "1": "M",
      "37": "M",
      "5": "08",
      "6": "01",
      "7": "300684",
    });
  });

  test("returns ENTITY_NOT_IN_SOURCE for EsSalud and FONAFE companies", () => {
    expectAmigableError(
      () => resolveEntityOrThrow(catalog, "EsSalud"),
      "ENTITY_NOT_IN_SOURCE",
      2,
    );
    expectAmigableError(
      () => resolveEntityOrThrow(catalog, "Petroperu"),
      "ENTITY_NOT_IN_SOURCE",
      2,
    );
    expectAmigableError(
      () => resolveEntityOrThrow(catalog, "SEDAPAL"),
      "ENTITY_NOT_IN_SOURCE",
      2,
    );
  });

  test("returns typed 4-way territorial disambiguation for Cusco and Lima", () => {
    const cusco = searchEntities(catalog, { query: "cusco" });
    expect(cusco.exact_match).toBeNull();
    expect(cusco.territorial_disambiguation).toBe(true);
    const kinds = new Set(cusco.candidates.map((c) => c.kind));
    expect(kinds.has("gobierno_regional")).toBe(true);
    expect(kinds.has("municipalidad")).toBe(true);
    expect(kinds.has("agregado_municipal")).toBe(true);
    expect(kinds.has("territorio")).toBe(true);

    expectAmigableError(
      () => resolveEntityOrThrow(catalog, "cusco"),
      "AMBIGUOUS_ENTITY",
      2,
    );
    expectAmigableError(
      () => resolveEntityOrThrow(catalog, "san miguel"),
      "AMBIGUOUS_ENTITY",
      2,
    );
  });
});

describe("rules, exact rest, cache invalidation by as_of, and transport 403", () => {
  test("SECUENCIA_INVERTIDA never clamps negatives to zero and nulls cuello", () => {
    const res = computePhaseGaps({
      pim_c: 100000,
      certificacion_c: 120000, // negative por_certificar!
      comp_anual_c: 80000,
      comp_mensual_c: 70000,
      devengado_c: 60000,
      girado_c: 60000,
    });
    expect(res.secuencia_invertida).toBe(true);
    expect(res.fases.por_certificar).toBe("-200.00");
    expect(res.cuello).toBeNull();
  });

  test("computeExactRest sums back to parent totals to the centavo", () => {
    const parsed = parseNavegarHtml(readFixture("minsa-generica.html"));
    const parent = sumRawRows(parsed.rows);
    const shown = parsed.rows.slice(0, 3);
    const rest = computeExactRest(parent, shown, parsed.rows.length);
    const shownSum = sumRawRows(shown);
    expect(rest.rows_omitted).toBe(parsed.rows.length - 3);
    expect(shownSum.devengado_c + (parseCentavos(rest.devengado) ?? 0)).toBe(
      parent.devengado_c,
    );
    expect(parent.pim_c).not.toBeNull();
    expect((shownSum.pim_c ?? 0) + (parseCentavos(rest.pim ?? "0") ?? 0)).toBe(
      parent.pim_c ?? -1,
    );
    const sumMetrics = buildSummaryMetrics(parent);
    expect(sumMetrics.cuello).not.toBeNull();
  });

  test("DiskCache invalidates entries when as_of advances and evidence writes matching sha256", () => {
    const dir = mkdtempSync(join(tmpdir(), "amigable-test-"));
    try {
      const cache = new DiskCache(dir);
      const html = readFixture("total-2026.html");
      const hash = sha256Hex(html);
      cache.setPage({
        url: "https://example.test/q",
        as_of: "2026-12-01",
        fetched_at: "2026-12-02T00:00:00Z",
        body_sha256: hash,
        html,
      });
      expect(
        cache.getPage("https://example.test/q", "2026-12-01"),
      ).not.toBeNull();
      expect(cache.getPage("https://example.test/q", "2026-12-02")).toBeNull();

      const evDir = join(dir, "evidence");
      const saved = writeEvidenceArtifact(evDir, {
        command: "budget.get",
        url: "https://example.test/q",
        portal_url: "https://example.test/p",
        as_of: "2026-12-02",
        fetched_at: "2026-12-03T12:00:00Z",
        body_sha256: hash,
        html,
      });
      const receipt = JSON.parse(readFileSync(saved.receipt_path, "utf8"));
      expect(receipt.body_sha256).toBe(hash);
      expect(sha256Hex(readFileSync(saved.html_path, "utf8"))).toBe(hash);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("MefTransport fails loudly on HTTP 403 with zero retries", async () => {
    let calls = 0;
    const t = new MefTransport({
      minIntervalMs: 0,
      maxRetries: 2,
      fetchImpl: async () => {
        calls += 1;
        return new Response("Forbidden", { status: 403 });
      },
    });
    let caught: AmigableError | null = null;
    try {
      await t.fetchRawHtml(
        "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?0=&y=2026",
      );
    } catch (err) {
      caught = err as AmigableError;
    }
    expect(caught).toBeInstanceOf(AmigableError);
    expect(caught?.code).toBe("UPSTREAM_BLOCKED");
    expect(caught?.exitCode).toBe(4);
    expect(calls).toBe(1);
  });
});

function makeMinimalHtml(opts: {
  asOf?: string;
  rowsHtml: string;
  pagerHtml?: string;
}): string {
  const asOf = opts.asOf ?? "02 de diciembre de 2026.";
  return `<html><head><title>Consulta Amigable - Navegador</title></head><body>
    <span id="ctl00_CPH1_LblLastUpdate">${asOf}</span>
    <table class="Data">${opts.rowsHtml}</table>
    ${opts.pagerHtml ?? ""}
  </body></html>`;
}

function makeRowHtml(opts: {
  code: string;
  label: string;
  pia: string;
  pim: string;
  cert: string;
  ca: string;
  cm: string;
  dev: string;
  gir: string;
  tdDev?: string;
}): string {
  const radioVal = `${opts.code}/${opts.pia}/${opts.pim}/${opts.ca}/${opts.cm}/${opts.dev}/${opts.gir}/${opts.cert}`;
  const toTd = (s: string) => Math.round(Number(s)).toLocaleString("en-US");
  return `<tr>
    <td><input type="radio" name="grp1" value="${radioVal}"></td>
    <td>${opts.label}</td>
    <td>${toTd(opts.pia)}</td>
    <td>${toTd(opts.pim)}</td>
    <td>${toTd(opts.cert)}</td>
    <td>${toTd(opts.ca)}</td>
    <td>${toTd(opts.cm)}</td>
    <td>${opts.tdDev ?? toTd(opts.dev)}</td>
    <td>${toTd(opts.gir)}</td>
    <td>50.0</td>
  </tr>`;
}

describe("review regressions (parser strictness, pager, cutoffs, multi-page saldo, atomic evidence)", () => {
  test("cusco-proyectos.html parses real LblItemCount=124 and rejects truncated 9-of-10 page as INCOMPLETE_PAGINATION", () => {
    const html = readFixture("cusco-proyectos.html");
    const parsed = parseNavegarHtml(html);
    expect(parsed.returned_count).toBe(10);
    expect(parsed.total_records).toBe(124);

    // Drop the last data tr so 9 rows remain while pager claims 1 - 10 de 124
    const lastRadioIdx = html.lastIndexOf('name="grp1"');
    const trStart = html.lastIndexOf("<tr", lastRadioIdx);
    const trEnd = html.indexOf("</tr>", lastRadioIdx) + 5;
    const mutated = html.slice(0, trStart) + html.slice(trEnd);
    expectAmigableError(
      () => parseNavegarHtml(mutated),
      "INCOMPLETE_PAGINATION",
      5,
    );
  });

  test("rejects missing radio, unreadable td, empty non-PIA/PIM field, and enforces 99c pass vs 100c PARSE_MISMATCH", () => {
    // Missing radio in data row
    const noRadio = makeMinimalHtml({
      rowsHtml:
        "<tr><td></td><td>01: TEST</td><td>100</td><td>100</td><td>100</td><td>100</td><td>100</td><td>100</td><td>100</td><td>100.0</td></tr>",
    });
    expectAmigableError(() => parseNavegarHtml(noRadio), "SCHEMA_DRIFT", 5);

    // Unparseable visible td
    const badTd = makeMinimalHtml({
      rowsHtml: makeRowHtml({
        code: "A",
        label: "A: TEST",
        pia: "100",
        pim: "100",
        cert: "100",
        ca: "100",
        cm: "100",
        dev: "50",
        gir: "50",
        tdDev: "N/A",
      }),
    });
    expectAmigableError(() => parseNavegarHtml(badTd), "PARSE_MISMATCH", 5);

    // Empty required field (devengado = "") must NOT become 0
    const emptyDev = makeMinimalHtml({
      rowsHtml:
        '<tr><td><input type="radio" name="grp1" value="A/100/100/100/100//50/100"></td><td>A: TEST</td><td>100</td><td>100</td><td>100</td><td>100</td><td>100</td><td>0</td><td>50</td><td>0.0</td></tr>',
    });
    expectAmigableError(() => parseNavegarHtml(emptyDev), "SCHEMA_DRIFT", 5);

    // 99 centavos boundary passes (50.99 vs td 50 -> diff 99c < 100c)
    const diff99 = makeMinimalHtml({
      rowsHtml: makeRowHtml({
        code: "A",
        label: "A: TEST",
        pia: "100",
        pim: "100",
        cert: "100",
        ca: "100",
        cm: "100",
        dev: "50.99",
        gir: "50",
        tdDev: "50",
      }),
    });
    expect(parseNavegarHtml(diff99).rows.length).toBe(1);

    // 100 centavos boundary fails (51.00 vs td 50 -> diff 100c >= 100c)
    const diff100 = makeMinimalHtml({
      rowsHtml: makeRowHtml({
        code: "A",
        label: "A: TEST",
        pia: "100",
        pim: "100",
        cert: "100",
        ca: "100",
        cm: "100",
        dev: "51.00",
        gir: "50",
        tdDev: "50",
      }),
    });
    expectAmigableError(() => parseNavegarHtml(diff100), "PARSE_MISMATCH", 5);
  });

  test("strict query raw rejects incomplete municipal/pliego chains, duplicate keys, and multiple empty breakdowns", () => {
    expectAmigableError(
      () => validateAndBuildRawQuery("0=&6=01&24=&y=2026"),
      "INCOMPLETE_ANCESTRY",
      2,
    );
    expectAmigableError(
      () => validateAndBuildRawQuery("0=&5=08&24=&y=2026"),
      "INCOMPLETE_ANCESTRY",
      2,
    );
    expectAmigableError(
      () => validateAndBuildRawQuery("0=&1=M&2=11&3=011&24=&y=2026"),
      "INCOMPLETE_ANCESTRY",
      2,
    );
    expectAmigableError(
      () => validateAndBuildRawQuery("0=&1=E&1=R&y=2026"),
      "INVALID_PARAMS",
      2,
    );
    expectAmigableError(
      () => validateAndBuildRawQuery("0=&1=&24=&y=2026"),
      "INVALID_PARAMS",
      2,
    );
    expectAmigableError(
      () => validateAndBuildRawQuery("0=&1=&y=2026&cpage=0"),
      "INVALID_PARAMS",
      2,
    );
  });

  test("MefTransport validates expectedAsOf on fresh HTML (MIXED_CUTOFF exit 5)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "amigable-cutoff-"));
    try {
      const t = new MefTransport({
        minIntervalMs: 0,
        cache: new DiskCache(dir),
        fetchImpl: async () =>
          new Response(
            makeMinimalHtml({
              asOf: "03 de diciembre de 2026.",
              rowsHtml: makeRowHtml({
                code: "E",
                label: "E: NACIONAL",
                pia: "100",
                pim: "100",
                cert: "100",
                ca: "100",
                cm: "100",
                dev: "50",
                gir: "50",
              }),
            }),
            { status: 200 },
          ),
      });
      let caught: AmigableError | null = null;
      try {
        await t.fetchParsedPage(
          "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=&y=2026",
          {
            year: 2026,
            noCache: true,
            expectedAsOf: "2026-12-02",
          },
        );
      } catch (err) {
        caught = err as AmigableError;
      }
      expect(caught).toBeInstanceOf(AmigableError);
      expect(caught?.code).toBe("MIXED_CUTOFF");
      expect(caught?.exitCode).toBe(5);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("budget get --sort saldo paginates to page 2 and finds best saldo globally", async () => {
    const dir = mkdtempSync(join(tmpdir(), "amigable-page2-"));
    try {
      const p1 = makeMinimalHtml({
        rowsHtml: makeRowHtml({
          code: "2000001",
          label: "2000001: PROY A (ALTO PIM, CASI EJECUTADO)",
          pia: "1000",
          pim: "1000",
          cert: "950",
          ca: "950",
          cm: "950",
          dev: "950",
          gir: "950",
        }),
        pagerHtml:
          '<span id="ctl00_CPH1_Pager1_LblFirstRecord">1</span><span id="ctl00_CPH1_Pager1_LblLastRecord">1</span><span id="ctl00_CPH1_Pager1_LblItemCount">2</span>',
      });
      const p2 = makeMinimalHtml({
        rowsHtml: makeRowHtml({
          code: "2000002",
          label: "2000002: PROY B (MENOR PIM, CERO EJECUTADO = MAYOR SALDO)",
          pia: "800",
          pim: "800",
          cert: "0",
          ca: "0",
          cm: "0",
          dev: "0",
          gir: "0",
        }),
        pagerHtml:
          '<span id="ctl00_CPH1_Pager1_LblFirstRecord">2</span><span id="ctl00_CPH1_Pager1_LblLastRecord">2</span><span id="ctl00_CPH1_Pager1_LblItemCount">2</span>',
      });
      const genTotal = makeMinimalHtml({
        rowsHtml: makeRowHtml({
          code: "6-2-6",
          label: "6-26: ACTIVOS NO FINANCIEROS",
          pia: "1800",
          pim: "1800",
          cert: "950",
          ca: "950",
          cm: "950",
          dev: "950",
          gir: "950",
        }),
      });
      const t = new MefTransport({
        minIntervalMs: 0,
        cache: new DiskCache(dir),
        fetchImpl: async (url) => {
          if (url.includes("24="))
            return new Response(genTotal, { status: 200 });
          if (url.includes("cpage=2")) return new Response(p2, { status: 200 });
          return new Response(p1, { status: 200 });
        },
      });
      const res = await queryBudget({
        entity: "E.11.011",
        year: 2026,
        by: "proyecto",
        scope: "proyectos",
        sort: "-saldo",
        top: 1,
        noCache: true,
        transport: t,
      });
      expect(res.rows[0]?.code).toBe("2000002");
      expect(res.rows[0]?.fases.saldo_por_devengar).toBe("800.00");
      expect(res.page.total).toBe(2);
      expect(res.page.returned).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("avance --evidence-dir writes zero files if second read fails with PARSE_MISMATCH", async () => {
    const dir = mkdtempSync(join(tmpdir(), "amigable-ev-atomic-"));
    const evDir = join(dir, "evidence");
    try {
      const okHtml = readFixture("minsa-generica.html");
      const badHtml = readFixture("td-alterado.html");
      const t = new MefTransport({
        minIntervalMs: 0,
        cache: new DiskCache(dir),
        fetchImpl: async (url) => {
          if (url.includes("31="))
            return new Response(badHtml, { status: 200 });
          return new Response(okHtml, { status: 200 });
        },
      });
      let caught: AmigableError | null = null;
      try {
        await getAvance({
          entity: "minsa",
          year: 2026,
          evidenceDir: evDir,
          transport: t,
        });
      } catch (err) {
        caught = err as AmigableError;
      }
      expect(caught).toBeInstanceOf(AmigableError);
      expect(caught?.code).toBe("PARSE_MISMATCH");
      expect(caught?.exitCode).toBe(5);
      let exists = true;
      try {
        readdirSync(evDir);
      } catch {
        exists = false;
      }
      expect(exists).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("sanitizeLabel strips BiDi overrides and CSV guards formula triggers without altering negative amounts", () => {
    expect(sanitizeLabel("1: \u202e'Enero\u2066")).toBe("1: Enero");
    const csv = renderBudgetCsv({
      ok: true,
      schemaVersion: "1",
      command: "budget.get",
      query: {},
      entity: null,
      summary: null,
      rows: [
        {
          code: "A",
          alias: null,
          label: "=CMD|' /C calc'!A0",
          pia: "100.00",
          pim: "100.00",
          certificacion: "120.00",
          comp_anual: "80.00",
          comp_mensual: "80.00",
          devengado: "50.00",
          girado: "50.00",
          avance_pct: 50,
          pct_certificado: 120,
          pct_comprometido: 80,
          share_pim_pct: 100,
          fases: {
            por_certificar: "-20.00",
            certificado_sin_comprometer: "40.00",
            comp_anual_sin_mensual: "0.00",
            comprometido_sin_devengar: "30.00",
            devengado_sin_girar: "0.00",
            saldo_por_devengar: "50.00",
          },
          cuello: null,
          alertas: ["SECUENCIA_INVERTIDA"],
          cui: null,
          ssi_url: null,
        },
      ],
      page: { total: 1, returned: 1, truncated: false, rest: null },
      warnings: [],
      provenance: {
        source: "MEF Consulta Amigable (SIAF)",
        source_feed: "diario",
        label: "replica_oficial",
        unofficial: true,
        aviso: "no oficial",
        as_of: "2026-12-02",
        fetched_at: "2026-12-03T00:00:00Z",
        url: "https://apps5.mineco.gob.pe/x",
        portal_url: "https://apps5.mineco.gob.pe/p",
        page: "Navegar_7.aspx",
        body_sha256: "abc",
        cache: "miss",
        reglas_version: "2026.1",
        citation: "c",
      },
      nextSteps: [],
    });
    expect(csv).toContain(",'=CMD|' /C calc'!A0,");
    expect(csv).toContain(",-20.00,");
  });
});

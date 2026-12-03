import { afterEach, describe, expect, test } from "bun:test";
import { AmigableError } from "../../core/src/errors.ts";
import type { AmigableEnvelope } from "../../core/src/types.ts";
import { printBanner } from "../src/cligentic/foundation/banner.ts";
import { shouldColor } from "../src/cligentic/platform/detect.ts";
import {
  bold,
  ok,
  stripAnsi,
  visibleWidth,
  warn,
} from "../src/cligentic/platform/style.ts";
import {
  classifyExecutionPace,
  expectedLinearPacePct,
  projectFields,
  renderBudgetHuman,
  renderErrorHuman,
  renderProgressBar,
  renderTable,
} from "../src/format.ts";

const ORIGINAL_FORCE_COLOR = process.env.FORCE_COLOR;
const ORIGINAL_NO_COLOR = process.env.NO_COLOR;

afterEach(() => {
  process.env.FORCE_COLOR = ORIGINAL_FORCE_COLOR ?? "";
  process.env.NO_COLOR = ORIGINAL_NO_COLOR ?? "";
});

function sampleEnvelope(): AmigableEnvelope {
  return {
    ok: true,
    schemaVersion: "1",
    command: "budget.get",
    query: { entity: "E.11.011", year: 2026, by: "generica", ap: "ActProy" },
    entity: {
      id: "E.11.011",
      kind: "pliego",
      label_mef: "011: M. DE SALUD",
      nombre: "M. DE SALUD",
      params: { "1": "E", "2": "11", "3": "011" },
      resolved_from: "minsa",
      match: "alias",
    },
    summary: {
      pia: "11396612777.00",
      pim: "11864432368.00",
      certificacion: "11439753616.89",
      comp_anual: "11214975129.56",
      comp_mensual: "10770259072.13",
      devengado: "10266340407.88",
      girado: "10105179373.52",
      avance_pct: 86.5,
      pct_certificado: 96.4,
      pct_comprometido: 94.5,
      fases: {
        por_certificar: "424678751.11",
        certificado_sin_comprometer: "224778487.33",
        comp_anual_sin_mensual: "444716057.43",
        comprometido_sin_devengar: "503918664.25",
        devengado_sin_girar: "161161034.36",
        saldo_por_devengar: "1598091960.12",
      },
      cuello: "comprometido_sin_devengar",
      secuencia_invertida: false,
    },
    rows: [
      {
        code: "5-2-1",
        alias: "2.1",
        label: "5-21: PERSONAL Y OBLIGACIONES SOCIALES",
        pia: "6334443545.00",
        pim: "5250570615.00",
        certificacion: "5144775834.72",
        comp_anual: "5109221253.46",
        comp_mensual: "4709093434.25",
        devengado: "4705222136.45",
        girado: "4685185620.43",
        avance_pct: 89.6,
        pct_certificado: 98.0,
        pct_comprometido: 97.3,
        share_pim_pct: 44.3,
        fases: {
          por_certificar: "105794780.28",
          certificado_sin_comprometer: "35554581.26",
          comp_anual_sin_mensual: "400127819.21",
          comprometido_sin_devengar: "3871297.80",
          devengado_sin_girar: "20036516.02",
          saldo_por_devengar: "545348478.55",
        },
        cuello: "por_certificar",
        alertas: [],
        cui: null,
        ssi_url: null,
      },
      {
        code: "5-2-3",
        alias: "2.3",
        label: "5-23: BIENES Y SERVICIOS",
        pia: "2596098674.00",
        pim: "3682643237.00",
        certificacion: "3471889241.21",
        comp_anual: "3317600484.76",
        comp_mensual: "3286626816.38",
        devengado: "2000000000.00",
        girado: "1900000000.00",
        avance_pct: 54.3,
        pct_certificado: 94.3,
        pct_comprometido: 90.1,
        share_pim_pct: 31.0,
        fases: {
          por_certificar: "210753995.79",
          certificado_sin_comprometer: "154288756.45",
          comp_anual_sin_mensual: "30973668.38",
          comprometido_sin_devengar: "1286626816.38",
          devengado_sin_girar: "100000000.00",
          saldo_por_devengar: "1682643237.00",
        },
        cuello: "comprometido_sin_devengar",
        alertas: ["BAJO_PROMEDIO_ENTIDAD"],
        cui: null,
        ssi_url: null,
      },
    ],
    page: { total: 2, returned: 2, truncated: false, rest: null },
    warnings: [],
    provenance: {
      source: "MEF Consulta Amigable (SIAF)",
      source_feed: "diario",
      label: "calculo_derivado",
      unofficial: true,
      aviso: "No oficial",
      as_of: "2026-12-02",
      fetched_at: "2026-12-03T12:00:00Z",
      url: "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=E&2=11&3=011&24=&y=2026",
      portal_url:
        "https://apps5.mineco.gob.pe/transparencia/Navegador/default.aspx?y=2026&ap=ActProy&1=E&2=11&3=011&24=",
      page: "Navegar_7.aspx",
      body_sha256: "abc123",
      cache: "miss",
      reglas_version: "2026.1",
      citation: "MEF",
    },
    nextSteps: [
      {
        why: "Ver alertas",
        cli: "amigable project alerts --entity E.11.011 --year 2026",
      },
    ],
  };
}

describe("cli-build human output and cligentic blocks", () => {
  test("classifyExecutionPace calibrates against real calendar progress across months", () => {
    // Feb 15 (~12.6% of year): 15% execution is ahead of pace -> en_ritmo
    expect(expectedLinearPacePct("2026-02-15", 2026)).toBeCloseTo(12.6, 0);
    expect(classifyExecutionPace(15.0, "2026-02-15", 2026).bucket).toBe(
      "en_ritmo",
    );

    // Dec 2 (~92.1% of year): 86.5% is en_ritmo (ratio 0.94), 72% is moderado (ratio 0.78), 54% is rezagado (ratio 0.59)
    expect(classifyExecutionPace(86.5, "2026-12-02", 2026).bucket).toBe(
      "en_ritmo",
    );
    expect(classifyExecutionPace(72.0, "2026-12-02", 2026).bucket).toBe(
      "moderado",
    );
    expect(classifyExecutionPace(54.3, "2026-12-02", 2026).bucket).toBe(
      "rezagado",
    );
    expect(classifyExecutionPace(0, "2026-12-02", 2026).bucket).toBe("cero");
    expect(classifyExecutionPace(null, "2026-12-02", 2026).bucket).toBe("na");

    // Closed past year expects 100%
    expect(expectedLinearPacePct("2026-12-02", 2024)).toBe(100);
  });

  test("forced-color table keeps exact visibleWidth alignment across every row and uses 256-color codes", () => {
    process.env.NO_COLOR = "";
    process.env.FORCE_COLOR = "1";
    expect(shouldColor()).toBe(true);

    const tbl = renderTable(
      ["Item", "Monto", "Estado"],
      [
        [bold("A"), "100.0 M", ok("● 89.6%")],
        ["B largo", bold("2.5 MM"), warn("◔ 54.3%")],
      ],
      [false, true, true],
    );
    const lines = tbl.split("\n");
    expect(lines.length).toBe(4);
    // All lines must contain ANSI styling AND share identical visibleWidth!
    expect(tbl).toContain("\x1b[38;5;");
    const widths = lines.map((l) => visibleWidth(l));
    expect(new Set(widths).size).toBe(1);

    // Budget human output never uses danger red (38;5;203) on normal execution bars/tables
    const rendered = renderBudgetHuman(sampleEnvelope());
    expect(rendered).toContain("\x1b[38;5;114m"); // ok green
    expect(rendered).toContain("\x1b[38;5;214m"); // warn amber
    expect(rendered).not.toContain("\x1b[38;5;203m"); // red strictly reserved for errors!
    expect(rendered).toContain("en ritmo");
    expect(rendered).toContain("rezagado");
  });

  test("NO_COLOR disables all ANSI escapes while preserving distinct plain tags and waterfall text", () => {
    process.env.FORCE_COLOR = "1";
    process.env.NO_COLOR = "1";
    expect(shouldColor()).toBe(false);

    const rendered = renderBudgetHuman(sampleEnvelope());
    expect(rendered).not.toContain("\x1b[");
    expect(rendered).toBe(stripAnsi(rendered));
    expect(rendered).toContain("[ok]");
    expect(rendered).toContain("[rez]");
    expect(rendered).toContain("|-- Certificado");
    expect(rendered).toContain("|__ Girado");
    expect(renderProgressBar(50, 12)).toBe("[#####.....]");
  });

  test("renderErrorHuman formats 3 levels (danger error, muted code, plain message, runnable hint)", () => {
    process.env.NO_COLOR = "";
    process.env.FORCE_COLOR = "1";
    const err = new AmigableError({
      code: "ENTITY_NOT_IN_SOURCE",
      message: "EsSalud no está en Consulta Amigable.",
      exitCode: 2,
      nextSteps: [{ why: "Ver trampas", cli: "amigable methodology trampas" }],
    });
    const out = renderErrorHuman(err);
    expect(out).toContain("\x1b[38;5;203m"); // danger red for errors
    expect(out).toContain("[ENTITY_NOT_IN_SOURCE]");
    expect(out).toContain("amigable methodology trampas");
  });

  test("projectFields rejects unknown field names instead of returning empty ok object", () => {
    const data = { ok: true, summary: { pim: "100.00" } };
    expect(projectFields(data, "summary.pim")).toEqual({
      "summary.pim": "100.00",
    });
    let caught: AmigableError | null = null;
    try {
      projectFields(data, "summary.no_existe");
    } catch (err) {
      caught = err as AmigableError;
    }
    expect(caught).toBeInstanceOf(AmigableError);
    expect(caught?.code).toBe("INVALID_PARAMS");
    expect(caught?.exitCode).toBe(2);
  });

  test("printBanner writes strictly to stderr and respects NO_COLOR", () => {
    process.env.NO_COLOR = "1";
    const stderrChunks: string[] = [];
    const stdoutChunks: string[] = [];
    const origErr = process.stderr.write.bind(process.stderr);
    const origOut = process.stdout.write.bind(process.stdout);
    process.stderr.write = ((chunk: string) => {
      stderrChunks.push(String(chunk));
      return true;
    }) as typeof process.stderr.write;
    process.stdout.write = ((chunk: string) => {
      stdoutChunks.push(String(chunk));
      return true;
    }) as typeof process.stdout.write;
    try {
      printBanner({ name: "amigable", version: "0.1.0", tagline: "Test" });
    } finally {
      process.stderr.write = origErr;
      process.stdout.write = origOut;
    }
    expect(stdoutChunks.join("")).toBe("");
    const errOut = stderrChunks.join("");
    expect(errOut).toContain("amigable v0.1.0");
    expect(errOut).not.toContain("\x1b[");
  });
});

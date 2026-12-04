import { AmigableError } from "../../core/src/errors.ts";
import { formatCentavosHuman, parseCentavos } from "../../core/src/parse.ts";
import type {
  AmigableEnvelope,
  BottleneckPhase,
  CompareEntityEntry,
  CompareMatrixRow,
  DimensionKey,
  EnrichedBudgetRow,
  SeriesPoint,
  SummaryMetrics,
} from "../../core/src/types.ts";
import { shouldColor } from "./cligentic/platform/detect.ts";
import {
  bold,
  danger,
  faint,
  info,
  muted,
  ok,
  padStartVisible,
  padVisible,
  strong,
  truncateVisible,
  visibleWidth,
  warn,
} from "./cligentic/platform/style.ts";

export type PaceBucket = "en_ritmo" | "moderado" | "rezagado" | "cero" | "na";

export interface PaceState {
  bucket: PaceBucket;
  label: string;
  glyph: string;
  plainTag: string;
  expected_pct: number;
}

const PACE_META: Record<
  Exclude<PaceBucket, "na">,
  {
    label: string;
    glyph: string;
    plainTag: string;
    legend: string;
    styleFn: (t: string) => string;
  }
> = {
  en_ritmo: {
    label: "en ritmo",
    glyph: "●",
    plainTag: "[ok]",
    legend: ">= 90% del ritmo calendario",
    styleFn: ok,
  },
  moderado: {
    label: "moderado",
    glyph: "◐",
    plainTag: "[mod]",
    legend: "70-89% del ritmo calendario",
    styleFn: info,
  },
  rezagado: {
    label: "rezagado",
    glyph: "◔",
    plainTag: "[rez]",
    legend: "< 70% del ritmo calendario",
    styleFn: warn,
  },
  cero: {
    label: "sin ejec.",
    glyph: "○",
    plainTag: "[0%]",
    legend: "0.0% ejecutado",
    styleFn: muted,
  },
};

const BOTTLENECK_LABEL: Record<Exclude<BottleneckPhase, null>, string> = {
  por_certificar: "por certificar (requerimientos)",
  certificado_sin_comprometer: "sin comprometer (contratación)",
  comprometido_sin_devengar: "por devengar (conformidad / ejecución)",
};

const SHORT_MONTHS_ES = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

export function formatShortDateEs(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m || !m[1] || !m[2] || !m[3]) return isoDate;
  const mon = SHORT_MONTHS_ES[Number(m[2]) - 1] ?? m[2];
  return `${m[3]} ${mon} ${m[1]}`;
}

/**
 * Computes expected linear calendar execution pace (%) for a given cutoff date
 * and fiscal year. Closed past years expect 100%; the active year scales by day-of-year.
 */
export function expectedLinearPacePct(
  asOfIso: string,
  queryYear?: number,
): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOfIso);
  if (!m || !m[1] || !m[2] || !m[3]) return 100;
  const asOfYear = Number(m[1]);
  if (queryYear !== undefined && queryYear < asOfYear) return 100;
  const month = Number(m[2]);
  const day = Number(m[3]);
  const start = Date.UTC(asOfYear, 0, 1);
  const current = Date.UTC(asOfYear, month - 1, day);
  const nextYear = Date.UTC(asOfYear + 1, 0, 1);
  const daysInYear = Math.round((nextYear - start) / 86_400_000);
  const dayOfYear = Math.max(1, Math.round((current - start) / 86_400_000) + 1);
  return Math.min(100, Math.round((dayOfYear / daysInYear) * 1000) / 10);
}

/**
 * Named helper (with unit tests) calibrating execution pace against actual calendar progress
 * rather than arbitrary static cutoffs. Never uses red (`danger`) for normal budget buckets.
 */
export function classifyExecutionPace(
  avancePct: number | null,
  asOfIso: string,
  queryYear?: number,
): PaceState {
  const expected = expectedLinearPacePct(asOfIso, queryYear);
  if (avancePct === null) {
    return {
      bucket: "na",
      label: "n/a",
      glyph: "·",
      plainTag: "n/a",
      expected_pct: expected,
    };
  }
  if (avancePct <= 0) {
    const meta = PACE_META.cero;
    return {
      bucket: "cero",
      label: meta.label,
      glyph: meta.glyph,
      plainTag: meta.plainTag,
      expected_pct: expected,
    };
  }
  const ratio = expected > 0 ? avancePct / expected : 1;
  const bucket: Exclude<PaceBucket, "na" | "cero"> =
    ratio >= 0.9 ? "en_ritmo" : ratio >= 0.7 ? "moderado" : "rezagado";
  const meta = PACE_META[bucket];
  return {
    bucket,
    label: meta.label,
    glyph: meta.glyph,
    plainTag: meta.plainTag,
    expected_pct: expected,
  };
}

export function stylePace(text: string, bucket: PaceBucket): string {
  if (bucket === "na") return muted(text);
  return PACE_META[bucket].styleFn(text);
}

export function renderProgressBar(pct: number | null, width = 12): string {
  const color = shouldColor();
  if (pct === null) {
    return muted(
      color ? "░".repeat(width) : `[${".".repeat(Math.max(1, width - 2))}]`,
    );
  }
  const clamped = Math.max(0, Math.min(100, pct));
  if (!color) {
    const inner = Math.max(2, width - 2);
    const filled = Math.round((clamped / 100) * inner);
    return `[${"#".repeat(filled)}${".".repeat(inner - filled)}]`;
  }
  const filled = Math.round((clamped / 100) * width);
  return `${"█".repeat(filled)}${faint("░".repeat(width - filled))}`;
}

export function fmtMoney(dec: string | null, exact: boolean): string {
  if (dec === null) return "n/a";
  return formatCentavosHuman(parseCentavos(dec), exact);
}

export function escapeMdCell(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/[\r\n]+/g, " ");
}

export function renderTable(
  headers: string[],
  rows: string[][],
  rightAlign: boolean[],
): string {
  const widths = headers.map((h, idx) =>
    Math.max(visibleWidth(h), ...rows.map((r) => visibleWidth(r[idx] ?? ""))),
  );
  const headerLine = headers
    .map((h, i) => {
      const w = widths[i] ?? 0;
      const padded = rightAlign[i] ? padStartVisible(h, w) : padVisible(h, w);
      return bold(muted(padded));
    })
    .join("  ");
  const ruleChar = shouldColor() ? "─" : "-";
  const sepLine = faint(widths.map((w) => ruleChar.repeat(w)).join("  "));
  const body = rows.map((r) =>
    r
      .map((cell, i) => {
        const w = widths[i] ?? 0;
        return rightAlign[i] ? padStartVisible(cell, w) : padVisible(cell, w);
      })
      .join("  "),
  );
  return [headerLine, sepLine, ...body].join("\n");
}

function renderPhaseWaterfall(
  s: SummaryMetrics,
  asOfIso: string,
  queryYear: number | undefined,
  exact: boolean,
): string[] {
  const lines: string[] = [];
  const color = shouldColor();
  const branch = color ? "├─" : "|--";
  const lastBranch = color ? "└─" : "|__";
  const arrow = color ? "←" : "<-";

  const pace = classifyExecutionPace(s.avance_pct, asOfIso, queryYear);
  const bar = stylePace(renderProgressBar(s.avance_pct, 14), pace.bucket);
  const avStr = s.avance_pct !== null ? `${s.avance_pct.toFixed(1)}%` : "n/a";
  const paceBadge =
    pace.bucket === "na"
      ? muted("n/a")
      : stylePace(
          color
            ? `${pace.glyph} ${pace.label}`
            : `${pace.plainTag} ${pace.label}`,
          pace.bucket,
        );
  const expectedNote =
    queryYear !== undefined && pace.expected_pct < 100
      ? muted(
          `(esperado ~${Math.round(pace.expected_pct)}% al ${formatShortDateEs(asOfIso).slice(0, 6)})`,
        )
      : muted("(año cerrado)");

  lines.push(
    `  ${muted("Avance")}     ${bar}  ${bold(strong(avStr))}  ${paceBadge} ${expectedNote}`,
  );
  lines.push("");

  const giradoPct = (() => {
    const pimC = s.pim !== null ? parseCentavos(s.pim) : null;
    const girC = parseCentavos(s.girado) ?? 0;
    if (!pimC || pimC <= 0) return null;
    return Math.round((girC / pimC) * 1000) / 10;
  })();

  const fmtSoles = (val: string | null) =>
    `${muted("S/")} ${padStartVisible(fmtMoney(val, exact), 9)}`;
  const fmtPctCol = (p: number | null) =>
    padStartVisible(p !== null ? `(${p.toFixed(1)}%)` : "", 8);

  const gapNote = (
    phase: Exclude<BottleneckPhase, null>,
    label: string,
    val: string | null,
  ) => {
    const isBottleneck = s.cuello === phase;
    const base = `${padVisible(label, 16)} ${fmtSoles(val)}`;
    if (isBottleneck) {
      return `${warn(bold(base))}  ${warn(`${arrow} cuello: ${BOTTLENECK_LABEL[phase]}`)}`;
    }
    return muted(base);
  };

  const branchPad = color ? 15 : 16;
  lines.push(
    `  ${padVisible(bold(strong("PIM")), branchPad)} ${bold(strong(fmtSoles(s.pim)))}`,
  );
  lines.push(
    `  ${faint(branch)} ${padVisible("Certificado", 12)} ${fmtSoles(s.certificacion)} ${muted(fmtPctCol(s.pct_certificado))}   ${gapNote("por_certificar", "por certificar", s.fases.por_certificar)}`,
  );
  lines.push(
    `  ${faint(branch)} ${padVisible("Comp. Anual", 12)} ${fmtSoles(s.comp_anual)} ${muted(fmtPctCol(s.pct_comprometido))}   ${gapNote("certificado_sin_comprometer", "sin comprometer", s.fases.certificado_sin_comprometer)}`,
  );
  lines.push(
    `  ${faint(branch)} ${bold(padVisible("Devengado", 12))} ${bold(strong(fmtSoles(s.devengado)))} ${muted(fmtPctCol(s.avance_pct))}   ${gapNote("comprometido_sin_devengar", "por devengar", s.fases.saldo_por_devengar)}`,
  );
  lines.push(
    `  ${faint(lastBranch)} ${padVisible("Girado", 12)} ${fmtSoles(s.girado)} ${muted(fmtPctCol(giradoPct))}   ${muted(`${padVisible("por girar", 16)} ${fmtSoles(s.fases.devengado_sin_girar)}`)}`,
  );

  return lines;
}

function renderDerivedLegend(seenBuckets: Set<PaceBucket>): string | null {
  const ordered: Array<Exclude<PaceBucket, "na">> = [
    "en_ritmo",
    "moderado",
    "rezagado",
    "cero",
  ];
  const active = ordered.filter((b) => seenBuckets.has(b));
  if (active.length === 0) return null;
  const color = shouldColor();
  const items = active.map((b) => {
    const meta = PACE_META[b];
    const mark = meta.styleFn(color ? meta.glyph : meta.plainTag);
    return `${mark} ${muted(`${meta.label} (${meta.legend})`)}`;
  });
  return `  ${items.join("   ")}`;
}

export function renderBudgetHuman(
  env: AmigableEnvelope,
  opts: { exact?: boolean } = {},
): string {
  const exact = Boolean(opts.exact);
  const color = shouldColor();
  const lines: string[] = [];
  const queryYear =
    typeof env.query.year === "number" ? env.query.year : undefined;

  const headerTitle = env.entity
    ? `${bold(strong(env.entity.nombre))}  ${muted(env.entity.id)}`
    : env.command === "project.get"
      ? bold(strong(`PROYECTO CUI ${String(env.query.cui ?? "")}`))
      : bold(strong("TOTAL NACIONAL"));

  const scopeLabel =
    env.query.ap === "Proyecto"
      ? "Sólo Proyectos"
      : env.query.ap === "Actividad"
        ? "Sólo Actividades"
        : "Actividades y Proyectos";
  const unitHint = exact
    ? "soles exactos"
    : "cifras en millones (--exact para soles)";

  lines.push("");
  lines.push(`  ${headerTitle}`);
  lines.push(
    `  ${muted(`${String(env.query.year ?? "")} · SIAF al ${formatShortDateEs(env.provenance.as_of)} · ${scopeLabel} · ${unitHint}`)}`,
  );
  lines.push("");

  if (env.summary) {
    lines.push(
      ...renderPhaseWaterfall(
        env.summary,
        env.provenance.as_of,
        queryYear,
        exact,
      ),
    );
    lines.push("");
  }

  const seenBuckets = new Set<PaceBucket>();
  if (env.rows.length > 0) {
    // Identify row with highest actionable `saldo_por_devengar` so eye lands on the top priority
    let topSaldoIdx = -1;
    let topSaldoVal = -1;
    for (let i = 0; i < env.rows.length; i++) {
      const sVal = env.rows[i]?.fases.saldo_por_devengar;
      const c =
        sVal !== null && sVal !== undefined ? (parseCentavos(sVal) ?? 0) : 0;
      if (c > topSaldoVal) {
        topSaldoVal = c;
        topSaldoIdx = i;
      }
    }

    const mainCols = process.stdout.columns ?? 100;
    const maxConceptWidth = Math.min(42, Math.max(24, mainCols - 48));
    const tableRows = env.rows.map((r: EnrichedBudgetRow, idx: number) => {
      const prefix = r.alias ?? r.code;
      const cleanName = r.label.includes(":")
        ? r.label.slice(r.label.indexOf(":") + 1).trim()
        : r.label;
      const conceptRaw = prefix ? `${prefix} ${cleanName}` : cleanName;
      const concept = truncateVisible(conceptRaw, maxConceptWidth);
      const pace = classifyExecutionPace(
        r.avance_pct,
        env.provenance.as_of,
        queryYear,
      );
      seenBuckets.add(pace.bucket);

      const avText =
        r.avance_pct !== null ? `${r.avance_pct.toFixed(1)}%` : "n/a";
      const avCell =
        pace.bucket === "na"
          ? muted("n/a")
          : `${stylePace(color ? pace.glyph : pace.plainTag, pace.bucket)} ${stylePace(padStartVisible(avText, 6), pace.bucket)}`;

      const saldoRaw = fmtMoney(r.fases.saldo_por_devengar, exact);
      const saldoCell =
        idx === topSaldoIdx && topSaldoVal > 0
          ? bold(strong(saldoRaw))
          : saldoRaw;

      return [
        idx === topSaldoIdx && topSaldoVal > 0 ? bold(concept) : concept,
        fmtMoney(r.pim, exact),
        fmtMoney(r.devengado, exact),
        avCell,
        saldoCell,
      ];
    });

    if (env.page.rest) {
      const restPace = classifyExecutionPace(
        env.page.rest.avance_pct,
        env.provenance.as_of,
        queryYear,
      );
      const restAv =
        env.page.rest.avance_pct !== null
          ? `${env.page.rest.avance_pct.toFixed(1)}%`
          : "n/a";
      tableRows.push([
        muted(`Otros (${env.page.rest.rows_omitted} filas omitidas)`),
        muted(fmtMoney(env.page.rest.pim, exact)),
        muted(fmtMoney(env.page.rest.devengado, exact)),
        muted(restPace.bucket === "na" ? "n/a" : restAv),
        muted("-"),
      ]);
    }

    const tbl = renderTable(
      ["Concepto", "PIM", "Devengado", "Avance", "Por devengar"],
      tableRows,
      [false, true, true, true, true],
    );
    for (const line of tbl.split("\n")) {
      lines.push(`  ${line}`);
    }

    const legend = renderDerivedLegend(seenBuckets);
    if (legend) {
      lines.push("");
      lines.push(legend);
    }
    lines.push("");
  }

  if (env.compare && env.compare.months.length > 0) {
    lines.push(
      `  ${bold(strong(`Ritmo mensual acumulado vs ${env.compare.compare_year}`))}`,
    );
    const cmpRows = env.compare.months.map((m) => {
      const gap =
        m.brecha_pp !== null
          ? m.brecha_pp >= 0
            ? ok(`+${m.brecha_pp.toFixed(1)} pp`)
            : warn(`${m.brecha_pp.toFixed(1)} pp`)
          : muted("n/a");
      return [
        m.label,
        fmtMoney(m.current_devengado, exact),
        m.current_avance_pct !== null
          ? `${m.current_avance_pct.toFixed(1)}%`
          : "n/a",
        m.compare_avance_pct !== null
          ? `${m.compare_avance_pct.toFixed(1)}%`
          : "n/a",
        gap,
      ];
    });
    const cmpTbl = renderTable(
      [
        "Mes",
        `Dev. ${String(env.query.year)}`,
        `Acum ${String(env.query.year)}`,
        `Acum ${env.compare.compare_year}`,
        "Brecha",
      ],
      cmpRows,
      [false, true, true, true, true],
    );
    for (const line of cmpTbl.split("\n")) {
      lines.push(`  ${line}`);
    }
    lines.push("");
  }

  for (const w of env.warnings) {
    const glyph = color ? "▲" : "!";
    lines.push(
      `  ${warn(`${glyph} Aviso`)} ${muted(`[${w.code}]`)} ${w.message}`,
    );
  }
  if (env.warnings.length > 0) lines.push("");

  const webUrl = env.entity
    ? `https://amigable.crafter.ing/e/${encodeURIComponent(env.entity.id)}${
        typeof env.query.year === "number" &&
        env.query.year !== new Date().getUTCFullYear()
          ? `/${env.query.year}`
          : ""
      }`
    : "https://amigable.crafter.ing/cierre-2026";
  lines.push(`  ${muted("Web")}     ${info(webUrl)}`);
  lines.push(
    `  ${muted("Fuente")}  ${muted("MEF Consulta Amigable (no oficial)")}  ${faint(env.provenance.portal_url)}`,
  );
  if (env.nextSteps.length > 0) {
    const arrow = color ? "→" : "->";
    for (const step of env.nextSteps.slice(0, 2)) {
      if (step.cli) {
        lines.push(`  ${muted(`${arrow} ${step.cli}`)}`);
      }
    }
  }
  return lines.join("\n");
}

const HUMAN_ALERT_LABEL: Record<string, string> = {
  SIN_CERTIFICAR: "sin cert.",
  SIN_DEVENGADO: "sin dev.",
  BAJO_PROMEDIO_ENTIDAD: "bajo prom.",
  DEVENGADO_SIN_GIRAR: "sin girar",
  SECUENCIA_INVERTIDA: "sec. inv.",
};

export function renderTopProjectsHuman(
  rows: EnrichedBudgetRow[],
  asOfIso: string,
  queryYear: number | undefined,
  exact: boolean,
): string {
  const color = shouldColor();
  const cols = process.stdout.columns ?? 100;
  const maxNameWidth = Math.min(40, Math.max(22, cols - 48));
  const lines: string[] = [];
  lines.push("");
  lines.push(`  ${bold(strong("Top proyectos por saldo por devengar"))}`);
  const tblRows = rows.map((r) => {
    const name = r.label.includes(":")
      ? r.label.slice(r.label.indexOf(":") + 1).trim()
      : r.label;
    const pace = classifyExecutionPace(r.avance_pct, asOfIso, queryYear);
    const avStr = r.avance_pct !== null ? `${r.avance_pct.toFixed(1)}%` : "n/a";
    const avStyled =
      pace.bucket === "na"
        ? muted("n/a")
        : `${stylePace(color ? pace.glyph : pace.plainTag, pace.bucket)} ${stylePace(padStartVisible(avStr, 6), pace.bucket)}`;
    const humanAlerts = r.alertas.map((a) => HUMAN_ALERT_LABEL[a] ?? a);
    const alertText =
      humanAlerts.length > 0 ? warn(humanAlerts.join(", ")) : muted("-");
    return [
      info(r.cui ?? r.code),
      truncateVisible(name, maxNameWidth),
      avStyled,
      bold(fmtMoney(r.fases.saldo_por_devengar, exact)),
      alertText,
    ];
  });
  const tbl = renderTable(
    ["CUI", "Proyecto", "Avance", "Saldo", "Alertas"],
    tblRows,
    [false, false, true, true, false],
  );
  for (const line of tbl.split("\n")) {
    lines.push(`  ${line}`);
  }
  const topCui = rows[0]?.cui;
  if (topCui) {
    const arrow = color ? "→" : "->";
    lines.push(
      `  ${muted(`${arrow} amigable project get ${topCui}${queryYear ? ` --year ${queryYear}` : ""}`)}`,
    );
  }
  return lines.join("\n");
}

/**
 * Three-level semantic error rendering (human-output.md):
 *   danger("✗ Error") + muted("[CODE]") + plain message
 *   optional candidate table
 *   muted("→ <runnable command>") on its own line
 */
export function renderErrorHuman(err: AmigableError): string {
  const color = shouldColor();
  const cross = color ? "✗" : "x";
  const arrow = color ? "→" : "->";
  const lines: string[] = [];
  lines.push(
    `  ${danger(`${cross} Error`)} ${muted(`[${err.code}]`)} ${err.message}`,
  );

  if (
    err.details &&
    "candidates" in err.details &&
    Array.isArray(err.details.candidates)
  ) {
    const cands = err.details.candidates as Array<{
      id: string;
      kind: string;
      nombre: string;
      departamento?: string;
      pim_ref?: string;
    }>;
    if (cands.length > 0) {
      lines.push("");
      const tbl = renderTable(
        ["entity_id", "Tipo", "Entidad", "Dpto", "PIM ref"],
        cands.map((c) => [
          info(c.id),
          muted(c.kind),
          truncateVisible(c.nombre, 44),
          c.departamento ?? muted("-"),
          c.pim_ref ? fmtMoney(c.pim_ref, false) : muted("-"),
        ]),
        [false, false, false, false, true],
      );
      for (const l of tbl.split("\n")) {
        lines.push(`  ${l}`);
      }
    }
  }

  if (err.nextSteps.length > 0) {
    lines.push("");
    for (const step of err.nextSteps) {
      const cmdPart = step.cli ? `  ${step.cli}` : "";
      lines.push(`  ${muted(`${arrow} ${step.why}${cmdPart}`)}`);
    }
  }

  return lines.join("\n");
}

function csvEscape(val: string): string {
  if (/[",\r\n]/.test(val)) return `"${val.replace(/"/g, '""')}"`;
  return val;
}

function csvSafeText(val: string): string {
  const guarded = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
  return csvEscape(guarded);
}

export function renderBudgetCsv(env: AmigableEnvelope): string {
  const headers = [
    "code",
    "alias",
    "label",
    "pia",
    "pim",
    "certificacion",
    "comp_anual",
    "comp_mensual",
    "devengado",
    "girado",
    "avance_pct",
    "por_certificar",
    "saldo_por_devengar",
    "cuello",
    "alertas",
    "cui",
    "ssi_url",
    "as_of",
    "portal_url",
  ];
  const lines = [headers.join(",")];
  for (const r of env.rows) {
    lines.push(
      [
        csvSafeText(r.code),
        csvSafeText(r.alias ?? ""),
        csvSafeText(r.label),
        csvEscape(r.pia ?? ""),
        csvEscape(r.pim ?? ""),
        csvEscape(r.certificacion),
        csvEscape(r.comp_anual),
        csvEscape(r.comp_mensual),
        csvEscape(r.devengado),
        csvEscape(r.girado),
        csvEscape(r.avance_pct !== null ? String(r.avance_pct) : ""),
        csvEscape(r.fases.por_certificar ?? ""),
        csvEscape(r.fases.saldo_por_devengar ?? ""),
        csvSafeText(r.cuello ?? ""),
        csvSafeText(r.alertas.join("|")),
        csvSafeText(r.cui ?? ""),
        csvSafeText(r.ssi_url ?? ""),
        csvSafeText(env.provenance.as_of),
        csvSafeText(env.provenance.portal_url),
      ].join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

export function renderBudgetMarkdown(
  env: AmigableEnvelope,
  exact = false,
): string {
  const lines: string[] = [];
  const title = env.entity
    ? `${escapeMdCell(env.entity.nombre)} (${escapeMdCell(env.entity.id)})`
    : "Total Nacional";
  lines.push(`# ${title} (${String(env.query.year ?? "")})`);
  lines.push(
    `Corte SIAF: **${env.provenance.as_of}** | Alcance: \`${String(env.query.ap ?? "ActProy")}\``,
  );
  lines.push("");
  if (env.summary) {
    lines.push(
      `- PIM: S/ ${fmtMoney(env.summary.pim, exact)} | Certificado: S/ ${fmtMoney(env.summary.certificacion, exact)} | Devengado: S/ ${fmtMoney(env.summary.devengado, exact)} (${env.summary.avance_pct ?? "n/a"}%) | Por devengar: S/ ${fmtMoney(env.summary.fases.saldo_por_devengar, exact)}`,
    );
    lines.push("");
  }
  lines.push(
    "| Código | Concepto | PIM | Devengado | Avance % | Por devengar | Alertas |",
  );
  lines.push("|---|---|---:|---:|---:|---:|---|");
  for (const r of env.rows) {
    lines.push(
      `| ${escapeMdCell(r.alias ?? r.code)} | ${escapeMdCell(r.label)} | ${fmtMoney(r.pim, exact)} | ${fmtMoney(r.devengado, exact)} | ${r.avance_pct ?? "n/a"} | ${fmtMoney(r.fases.saldo_por_devengar, exact)} | ${escapeMdCell(r.alertas.join(", ") || "-")} |`,
    );
  }
  lines.push("");
  lines.push(`> ${env.provenance.citation}`);
  return `${lines.join("\n")}\n`;
}

/**
 * Validates every requested --fields path against the actual JSON object so an unknown
 * field name never returns an empty object under ok: true (testing.md guardrail).
 */
export function projectFields(obj: unknown, fields?: string): unknown {
  if (!fields || typeof obj !== "object" || obj === null) return obj;
  const requested = fields
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (requested.length === 0) return obj;

  const out: Record<string, unknown> = {};
  const missing: string[] = [];

  for (const rawPath of requested) {
    const parts = rawPath.split(".");
    let cur: unknown = obj;
    let found = true;
    for (const p of parts) {
      if (
        cur &&
        typeof cur === "object" &&
        p in (cur as Record<string, unknown>)
      ) {
        cur = (cur as Record<string, unknown>)[p];
      } else {
        found = false;
        break;
      }
    }
    if (!found) {
      missing.push(rawPath);
    } else {
      out[rawPath] = cur;
    }
  }

  if (missing.length > 0) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `Campos desconocidos en --fields: ${missing.join(", ")}.`,
      exitCode: 2,
      details: {
        unknown_fields: missing,
        available_top_level: Object.keys(obj as Record<string, unknown>),
      },
    });
  }

  return out;
}

export function renderCompareHuman(
  env: AmigableEnvelope<{
    comparison: CompareEntityEntry[];
    by: DimensionKey | null;
    matrix: CompareMatrixRow[];
  }>,
  opts: { exact?: boolean } = {},
): string {
  const exact = Boolean(opts.exact);
  const color = shouldColor();
  const lines: string[] = [""];
  const year = typeof env.query.year === "number" ? env.query.year : undefined;
  const comparison = env.data?.comparison ?? [];
  const matrix = env.data?.matrix ?? [];
  const byDim = env.data?.by ?? null;

  lines.push(
    `  ${bold(strong(`Comparativo de ${comparison.length} entidades`))}  ${muted(`${String(env.query.year ?? "")} · ${String(env.query.source ?? "diario")} · SIAF al ${formatShortDateEs(env.provenance.as_of)}`)}`,
  );
  lines.push("");

  const cols = process.stdout.columns ?? 100;
  const maxName = Math.min(34, Math.max(20, cols - 54));
  const seenBuckets = new Set<PaceBucket>();

  const tblRows = comparison.map((c) => {
    const pace = classifyExecutionPace(
      c.summary.avance_pct,
      env.provenance.as_of,
      year,
    );
    seenBuckets.add(pace.bucket);
    const avStr =
      c.summary.avance_pct !== null
        ? `${c.summary.avance_pct.toFixed(1)}%`
        : "n/a";
    const avCell =
      pace.bucket === "na"
        ? muted("n/a")
        : `${stylePace(color ? pace.glyph : pace.plainTag, pace.bucket)} ${stylePace(padStartVisible(avStr, 6), pace.bucket)}`;
    return [
      bold(`#${c.rank}`),
      truncateVisible(c.entity.nombre, maxName),
      fmtMoney(c.summary.pim, exact),
      fmtMoney(c.summary.devengado, exact),
      avCell,
      fmtMoney(c.summary.fases.saldo_por_devengar, exact),
    ];
  });

  const tbl = renderTable(
    ["#", "Entidad", "PIM", "Devengado", "Avance", "Saldo"],
    tblRows,
    [true, false, true, true, true, true],
  );
  for (const l of tbl.split("\n")) lines.push(`  ${l}`);

  const legend = renderDerivedLegend(seenBuckets);
  if (legend) {
    lines.push("");
    lines.push(legend);
  }

  if (byDim && matrix.length > 0) {
    lines.push("");
    lines.push(
      `  ${bold(strong(`Cruce por ${byDim} (top ${matrix.length} en común)`))}`,
    );
    const entityHeaders = comparison.map((c) =>
      truncateVisible(c.entity.id, 12),
    );
    const maxProg = Math.min(
      34,
      Math.max(18, cols - 14 - entityHeaders.length * 14),
    );
    const matRows = matrix.map((m) => {
      const cleanName = m.label.includes(":")
        ? m.label.slice(m.label.indexOf(":") + 1).trim()
        : m.label;
      const prefix = m.alias ?? m.code;
      const cells = comparison.map((c) => {
        const cell = m.by_entity[c.entity.id];
        if (!cell) return muted("-");
        const av =
          cell.avance_pct !== null ? `${cell.avance_pct.toFixed(0)}%` : "n/a";
        return `${fmtMoney(cell.pim, false)} (${av})`;
      });
      return [truncateVisible(`${prefix} ${cleanName}`, maxProg), ...cells];
    });
    const matTbl = renderTable([byDim, ...entityHeaders], matRows, [
      false,
      ...entityHeaders.map(() => true),
    ]);
    for (const l of matTbl.split("\n")) lines.push(`  ${l}`);
  }

  lines.push("");
  lines.push(
    `  ${muted("Fuente")}  ${muted(`MEF Consulta Amigable (${String(env.query.source ?? "diario")}, no oficial)`)}`,
  );
  const arrow = color ? "→" : "->";
  for (const step of env.nextSteps.slice(0, 2)) {
    if (step.cli) lines.push(`  ${muted(`${arrow} ${step.cli}`)}`);
  }
  lines.push("");
  return lines.join("\n");
}

export function renderCompareCsv(
  env: AmigableEnvelope<{
    comparison: CompareEntityEntry[];
    by: DimensionKey | null;
    matrix: CompareMatrixRow[];
  }>,
): string {
  const comparison = env.data?.comparison ?? [];
  const matrix = env.data?.matrix ?? [];
  const byDim = env.data?.by ?? null;

  if (byDim && matrix.length > 0) {
    const ids = comparison.map((c) => c.entity.id);
    const headers = [
      "code",
      "label",
      "shared_count",
      ...ids.flatMap((id) => [
        `${id}_pim`,
        `${id}_devengado`,
        `${id}_avance_pct`,
      ]),
      "as_of",
    ];
    const lines = [headers.join(",")];
    for (const m of matrix) {
      lines.push(
        [
          csvSafeText(m.code),
          csvSafeText(m.label),
          String(m.shared_count),
          ...ids.flatMap((id) => {
            const c = m.by_entity[id];
            return [
              csvEscape(c?.pim ?? ""),
              csvEscape(c?.devengado ?? ""),
              csvEscape(
                c?.avance_pct !== null && c?.avance_pct !== undefined
                  ? String(c.avance_pct)
                  : "",
              ),
            ];
          }),
          csvSafeText(env.provenance.as_of),
        ].join(","),
      );
    }
    return `\uFEFF${lines.join("\n")}\n`;
  }

  const headers = [
    "rank",
    "entity_id",
    "nombre",
    "pia",
    "pim",
    "certificacion",
    "comp_anual",
    "comp_mensual",
    "devengado",
    "girado",
    "avance_pct",
    "saldo_por_devengar",
    "cuello",
    "as_of",
    "portal_url",
  ];
  const lines = [headers.join(",")];
  for (const c of comparison) {
    lines.push(
      [
        String(c.rank),
        csvSafeText(c.entity.id),
        csvSafeText(c.entity.nombre),
        csvEscape(c.summary.pia ?? ""),
        csvEscape(c.summary.pim ?? ""),
        csvEscape(c.summary.certificacion),
        csvEscape(c.summary.comp_anual),
        csvEscape(c.summary.comp_mensual),
        csvEscape(c.summary.devengado),
        csvEscape(c.summary.girado),
        csvEscape(
          c.summary.avance_pct !== null ? String(c.summary.avance_pct) : "",
        ),
        csvEscape(c.summary.fases.saldo_por_devengar ?? ""),
        csvSafeText(c.summary.cuello ?? ""),
        csvSafeText(env.provenance.as_of),
        csvSafeText(c.portal_url),
      ].join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

export function renderSeriesHuman(
  env: AmigableEnvelope<{
    freq: "anual" | "mensual";
    from: number;
    to: number;
    series: SeriesPoint[];
  }>,
  opts: { exact?: boolean } = {},
): string {
  const exact = Boolean(opts.exact);
  const color = shouldColor();
  const lines: string[] = [""];
  const freq = env.data?.freq ?? "anual";
  const series = env.data?.series ?? [];
  const title = env.entity
    ? `${bold(strong(env.entity.nombre))}  ${muted(env.entity.id)}`
    : bold(strong("TOTAL NACIONAL"));

  lines.push(`  ${title}`);
  lines.push(
    `  ${muted(`Serie ${freq} ${env.data?.from}-${env.data?.to} · ${String(env.query.source ?? "diario")} · ${String(env.query.ap ?? "ActProy")} · ${exact ? "soles exactos" : "en millones"}`)}`,
  );
  lines.push("");

  const fmtDelta = (v: number | null): string => {
    if (v === null) return muted("-");
    return v >= 0 ? ok(`+${v.toFixed(1)}%`) : warn(`${v.toFixed(1)}%`);
  };

  if (freq === "anual") {
    const tblRows = series.map((pt) => [
      bold(pt.period),
      fmtMoney(pt.pia, exact),
      fmtMoney(pt.pim, exact),
      fmtMoney(pt.devengado, exact),
      pt.avance_pct !== null ? `${pt.avance_pct.toFixed(1)}%` : muted("n/a"),
      fmtDelta(pt.yoy_pim_pct),
      fmtDelta(pt.yoy_devengado_pct),
    ]);
    const tbl = renderTable(
      ["Año", "PIA", "PIM", "Devengado", "Avance", "YoY PIM", "YoY Dev."],
      tblRows,
      [false, true, true, true, true, true, true],
    );
    for (const l of tbl.split("\n")) lines.push(`  ${l}`);
  } else {
    const tblRows = series.map((pt) => [
      bold(pt.period),
      fmtMoney(pt.devengado, exact),
      fmtMoney(pt.acumulado_devengado, exact),
      pt.avance_acumulado_pct !== null
        ? `${pt.avance_acumulado_pct.toFixed(1)}%`
        : muted("n/a"),
      fmtDelta(pt.yoy_devengado_pct),
    ]);
    const tbl = renderTable(
      ["Periodo", "Devengado mes", "Acumulado año", "Avance acum.", "YoY mes"],
      tblRows,
      [false, true, true, true, true],
    );
    for (const l of tbl.split("\n")) lines.push(`  ${l}`);
  }

  lines.push("");
  for (const w of env.warnings) {
    const glyph = color ? "▲" : "!";
    lines.push(
      `  ${warn(`${glyph} Aviso`)} ${muted(`[${w.code}]`)} ${w.message}`,
    );
  }
  lines.push(
    `  ${muted("Fuente")}  ${muted(`MEF Consulta Amigable (${String(env.query.source ?? "diario")}, no oficial)`)}`,
  );
  const arrow = color ? "→" : "->";
  for (const step of env.nextSteps.slice(0, 1)) {
    if (step.cli) lines.push(`  ${muted(`${arrow} ${step.cli}`)}`);
  }
  lines.push("");
  return lines.join("\n");
}

export function renderSeriesCsv(
  env: AmigableEnvelope<{
    freq: "anual" | "mensual";
    from: number;
    to: number;
    series: SeriesPoint[];
  }>,
): string {
  const series = env.data?.series ?? [];
  const headers = [
    "period",
    "year",
    "mes",
    "label",
    "pia",
    "pim",
    "certificacion",
    "comp_anual",
    "comp_mensual",
    "devengado",
    "girado",
    "avance_pct",
    "saldo_por_devengar",
    "acumulado_devengado",
    "avance_acumulado_pct",
    "yoy_pim_pct",
    "yoy_devengado_pct",
    "as_of",
    "portal_url",
  ];
  const lines = [headers.join(",")];
  for (const pt of series) {
    lines.push(
      [
        csvSafeText(pt.period),
        String(pt.year),
        pt.mes !== null ? String(pt.mes) : "",
        csvSafeText(pt.label),
        csvEscape(pt.pia ?? ""),
        csvEscape(pt.pim ?? ""),
        csvEscape(pt.certificacion),
        csvEscape(pt.comp_anual),
        csvEscape(pt.comp_mensual),
        csvEscape(pt.devengado),
        csvEscape(pt.girado),
        csvEscape(pt.avance_pct !== null ? String(pt.avance_pct) : ""),
        csvEscape(pt.saldo_por_devengar ?? ""),
        csvEscape(pt.acumulado_devengado ?? ""),
        csvEscape(
          pt.avance_acumulado_pct !== null
            ? String(pt.avance_acumulado_pct)
            : "",
        ),
        csvEscape(pt.yoy_pim_pct !== null ? String(pt.yoy_pim_pct) : ""),
        csvEscape(
          pt.yoy_devengado_pct !== null ? String(pt.yoy_devengado_pct) : "",
        ),
        csvSafeText(pt.as_of),
        csvSafeText(pt.portal_url),
      ].join(","),
    );
  }
  return `\uFEFF${lines.join("\n")}\n`;
}

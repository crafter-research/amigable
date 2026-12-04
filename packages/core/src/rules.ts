import { GENERICA_DISPLAY_ALIAS, REGLAS_VERSION } from "./dimensions.ts";
import { formatCentavos } from "./parse.ts";
import type {
  AlertCode,
  BottleneckPhase,
  DimensionKey,
  EnrichedBudgetRow,
  PageRestSummary,
  PhaseGaps,
  RawBudgetRow,
  SummaryMetrics,
  WarningItem,
} from "./types.ts";

function round1(num: number): number {
  return Math.round(num * 10) / 10;
}

export function calcPct(
  numeratorC: number,
  denominatorC: number | null,
): number | null {
  if (denominatorC === null || denominatorC <= 0) return null;
  return round1((numeratorC / denominatorC) * 100);
}

export function computePhaseGaps(row: {
  pim_c: number | null;
  certificacion_c: number;
  comp_anual_c: number;
  comp_mensual_c: number;
  devengado_c: number;
  girado_c: number;
}): {
  fases: PhaseGaps;
  cuello: BottleneckPhase;
  secuencia_invertida: boolean;
  saldo_por_devengar_c: number | null;
} {
  const porCertC = row.pim_c !== null ? row.pim_c - row.certificacion_c : null;
  const certSinCompC = row.certificacion_c - row.comp_anual_c;
  const compAnualSinMensualC = row.comp_anual_c - row.comp_mensual_c;
  const compSinDevC = row.comp_mensual_c - row.devengado_c;
  const devSinGirC = row.devengado_c - row.girado_c;
  const saldoDevC = row.pim_c !== null ? row.pim_c - row.devengado_c : null;

  const secuenciaInvertida =
    (porCertC !== null && porCertC < 0) ||
    certSinCompC < 0 ||
    compSinDevC < 0 ||
    devSinGirC < 0;

  let cuello: BottleneckPhase = null;
  if (!secuenciaInvertida && row.pim_c !== null && row.pim_c > 0) {
    const candidates: Array<{
      phase: Exclude<BottleneckPhase, null>;
      val: number;
    }> = [
      { phase: "por_certificar", val: porCertC ?? 0 },
      { phase: "certificado_sin_comprometer", val: certSinCompC },
      { phase: "comprometido_sin_devengar", val: compSinDevC },
    ];
    candidates.sort((a, b) => b.val - a.val);
    const top = candidates[0];
    if (top && top.val > 0) {
      cuello = top.phase;
    }
  }

  return {
    fases: {
      por_certificar: porCertC !== null ? formatCentavos(porCertC) : null,
      certificado_sin_comprometer: formatCentavos(certSinCompC),
      comp_anual_sin_mensual: formatCentavos(compAnualSinMensualC),
      comprometido_sin_devengar: formatCentavos(compSinDevC),
      devengado_sin_girar: formatCentavos(devSinGirC),
      saldo_por_devengar: saldoDevC !== null ? formatCentavos(saldoDevC) : null,
    },
    cuello,
    secuencia_invertida: secuenciaInvertida,
    saldo_por_devengar_c: saldoDevC,
  };
}

export function evaluateRowAlerts(
  row: RawBudgetRow,
  secuenciaInvertida: boolean,
  entityAvgAvancePct: number | null,
): AlertCode[] {
  const alerts: AlertCode[] = [];
  if (secuenciaInvertida) alerts.push("SECUENCIA_INVERTIDA");
  if (row.pim_c !== null && row.pim_c > 0) {
    if (row.certificacion_c === 0) alerts.push("SIN_CERTIFICAR");
    if (row.devengado_c === 0) alerts.push("SIN_DEVENGADO");
    const av = calcPct(row.devengado_c, row.pim_c);
    if (
      av !== null &&
      entityAvgAvancePct !== null &&
      entityAvgAvancePct > 0 &&
      av < entityAvgAvancePct
    ) {
      alerts.push("BAJO_PROMEDIO_ENTIDAD");
    }
  }
  if (
    row.devengado_c > 0 &&
    (row.devengado_c - row.girado_c) / row.devengado_c > 0.3
  ) {
    alerts.push("DEVENGADO_SIN_GIRAR");
  }
  return alerts;
}

export function enrichRow(
  row: RawBudgetRow,
  opts: {
    by?: DimensionKey | null;
    totalPimC: number | null;
    entityAvgAvancePct?: number | null;
    warnings: WarningItem[];
  },
): EnrichedBudgetRow {
  const { fases, cuello, secuencia_invertida } = computePhaseGaps(row);
  const avancePct = calcPct(row.devengado_c, row.pim_c);

  if (
    avancePct !== null &&
    row.avance_visible !== null &&
    Math.abs(avancePct - row.avance_visible) > 0.15
  ) {
    opts.warnings.push({
      code: "AVANCE_DRIFT",
      message: `Avance calculado (${avancePct}%) difiere del visible (${row.avance_visible}%) en "${row.code}".`,
      details: {
        code: row.code,
        computed: avancePct,
        visible: row.avance_visible,
      },
    });
  }

  const alertas = evaluateRowAlerts(
    row,
    secuencia_invertida,
    opts.entityAvgAvancePct ?? null,
  );
  const alias =
    opts.by === "generica" ? (GENERICA_DISPLAY_ALIAS[row.code] ?? null) : null;

  return {
    code: row.code,
    alias,
    label: row.label,
    pia: row.pia_c !== null ? formatCentavos(row.pia_c) : null,
    pim: row.pim_c !== null ? formatCentavos(row.pim_c) : null,
    certificacion: formatCentavos(row.certificacion_c),
    comp_anual: formatCentavos(row.comp_anual_c),
    comp_mensual: formatCentavos(row.comp_mensual_c),
    devengado: formatCentavos(row.devengado_c),
    girado: formatCentavos(row.girado_c),
    avance_pct: avancePct,
    pct_certificado: calcPct(row.certificacion_c, row.pim_c),
    pct_comprometido: calcPct(row.comp_anual_c, row.pim_c),
    share_pim_pct:
      row.pim_c !== null ? calcPct(row.pim_c, opts.totalPimC) : null,
    fases,
    cuello,
    alertas,
    cui: row.cui,
    ssi_url: row.ssi_url,
    ...(row.meta_fisica ? { meta_fisica: row.meta_fisica } : {}),
  };
}

export function sumRawRows(rows: RawBudgetRow[]): {
  pia_c: number | null;
  pim_c: number | null;
  certificacion_c: number;
  comp_anual_c: number;
  comp_mensual_c: number;
  devengado_c: number;
  girado_c: number;
} {
  let hasPia = false;
  let hasPim = false;
  let pia_c = 0;
  let pim_c = 0;
  let certificacion_c = 0;
  let comp_anual_c = 0;
  let comp_mensual_c = 0;
  let devengado_c = 0;
  let girado_c = 0;

  for (const r of rows) {
    if (r.pia_c !== null) {
      hasPia = true;
      pia_c += r.pia_c;
    }
    if (r.pim_c !== null) {
      hasPim = true;
      pim_c += r.pim_c;
    }
    certificacion_c += r.certificacion_c;
    comp_anual_c += r.comp_anual_c;
    comp_mensual_c += r.comp_mensual_c;
    devengado_c += r.devengado_c;
    girado_c += r.girado_c;
  }

  return {
    pia_c: hasPia ? pia_c : null,
    pim_c: hasPim ? pim_c : null,
    certificacion_c,
    comp_anual_c,
    comp_mensual_c,
    devengado_c,
    girado_c,
  };
}

export function buildSummaryMetrics(totals: {
  pia_c: number | null;
  pim_c: number | null;
  certificacion_c: number;
  comp_anual_c: number;
  comp_mensual_c: number;
  devengado_c: number;
  girado_c: number;
}): SummaryMetrics {
  const { fases, cuello, secuencia_invertida } = computePhaseGaps(totals);
  return {
    pia: totals.pia_c !== null ? formatCentavos(totals.pia_c) : null,
    pim: totals.pim_c !== null ? formatCentavos(totals.pim_c) : null,
    certificacion: formatCentavos(totals.certificacion_c),
    comp_anual: formatCentavos(totals.comp_anual_c),
    comp_mensual: formatCentavos(totals.comp_mensual_c),
    devengado: formatCentavos(totals.devengado_c),
    girado: formatCentavos(totals.girado_c),
    avance_pct: calcPct(totals.devengado_c, totals.pim_c),
    pct_certificado: calcPct(totals.certificacion_c, totals.pim_c),
    pct_comprometido: calcPct(totals.comp_anual_c, totals.pim_c),
    fases,
    cuello,
    secuencia_invertida,
  };
}

export function computeExactRest(
  parentTotals: {
    pia_c: number | null;
    pim_c: number | null;
    certificacion_c: number;
    comp_anual_c: number;
    comp_mensual_c: number;
    devengado_c: number;
    girado_c: number;
  },
  shownRows: RawBudgetRow[],
  totalCount: number,
): PageRestSummary {
  const shown = sumRawRows(shownRows);
  const piaRest =
    parentTotals.pia_c !== null && shown.pia_c !== null
      ? parentTotals.pia_c - shown.pia_c
      : null;
  const pimRest =
    parentTotals.pim_c !== null && shown.pim_c !== null
      ? parentTotals.pim_c - shown.pim_c
      : null;
  const certRest = parentTotals.certificacion_c - shown.certificacion_c;
  const caRest = parentTotals.comp_anual_c - shown.comp_anual_c;
  const cmRest = parentTotals.comp_mensual_c - shown.comp_mensual_c;
  const devRest = parentTotals.devengado_c - shown.devengado_c;
  const girRest = parentTotals.girado_c - shown.girado_c;
  return {
    rows_omitted: Math.max(0, totalCount - shownRows.length),
    pia: piaRest !== null ? formatCentavos(piaRest) : null,
    pim: pimRest !== null ? formatCentavos(pimRest) : null,
    certificacion: formatCentavos(certRest),
    comp_anual: formatCentavos(caRest),
    comp_mensual: formatCentavos(cmRest),
    devengado: formatCentavos(devRest),
    girado: formatCentavos(girRest),
    avance_pct: calcPct(devRest, pimRest),
  };
}

export function getReglasVersion(): string {
  return REGLAS_VERSION;
}

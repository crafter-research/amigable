export interface PhaseGapsLike {
  por_certificar: string | null;
  certificado_sin_comprometer: string;
  comp_anual_sin_mensual: string;
  comprometido_sin_devengar: string;
  devengado_sin_girar: string;
  saldo_por_devengar: string | null;
}

export interface SummaryLike {
  pia: string | null;
  pim: string | null;
  certificacion: string;
  comp_anual: string;
  comp_mensual: string;
  devengado: string;
  girado: string;
  avance_pct: number | null;
  pct_certificado: number | null;
  pct_comprometido: number | null;
  fases: PhaseGapsLike;
  cuello: string | null;
}

const MESES_CORTOS = [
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

/** "2026-12-02" -> "2 dic 2026" */
export function fmtFechaCorte(iso: string, includeYear = true): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const mes = MESES_CORTOS[monthIdx] ?? m[2];
  return includeYear ? `${day} ${mes} ${year}` : `${day} ${mes}`;
}

/** Days remaining from ISO cutoff date until Dec 31 of the same fiscal year. */
export function diasRestantes(iso: string): number | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const current = Date.UTC(y, Number(m[2]) - 1, Number(m[3]));
  const endOfYear = Date.UTC(y, 11, 31);
  return Math.max(0, Math.round((endOfYear - current) / 86_400_000));
}

export function dayOfYear(iso: string): number | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const current = Date.UTC(y, Number(m[2]) - 1, Number(m[3]));
  const start = Date.UTC(y, 0, 1);
  return Math.max(1, Math.round((current - start) / 86_400_000) + 1);
}

export function fmtPp(delta: number | null | undefined): string {
  if (delta === null || delta === undefined || !Number.isFinite(delta))
    return "-";
  const rounded = Math.round(delta * 10) / 10;
  return `${rounded >= 0 ? "+" : ""}${rounded.toFixed(1)} pp`;
}

export interface CierreMetrics {
  dias: number;
  transcurridos: number;
  ritmoNecesarioStr: string;
  ritmoAnualStr: string;
  multiplicador: number;
}

export function cierreMetrics(
  summary: Pick<SummaryLike, "pim" | "devengado" | "fases"> | null | undefined,
  asOf: string,
): CierreMetrics | null {
  if (!summary?.pim || !summary.fases.saldo_por_devengar) return null;
  const dias = diasRestantes(asOf);
  const transcurridos = dayOfYear(asOf);
  if (!dias || dias <= 0 || !transcurridos || transcurridos <= 0) return null;
  const saldo = Number(summary.fases.saldo_por_devengar);
  const devengado = Number(summary.devengado);
  if (!Number.isFinite(saldo) || !Number.isFinite(devengado) || devengado <= 0)
    return null;
  const ritmoNecesario = saldo / dias;
  const ritmoAnual = devengado / transcurridos;
  if (!Number.isFinite(ritmoNecesario) || !Number.isFinite(ritmoAnual) || ritmoAnual <= 0)
    return null;
  return {
    dias,
    transcurridos,
    ritmoNecesarioStr: fmtMilMillones(ritmoNecesario.toFixed(2)),
    ritmoAnualStr: fmtMilMillones(ritmoAnual.toFixed(2)),
    multiplicador: Math.round((ritmoNecesario / ritmoAnual) * 10) / 10,
  };
}

/** Exact Peruvian-safe compact unit (NEVER uses ambiguous "MM"): "S/ 303.0 mil M" / "S/ 58.6 mil millones" / "S/ 11.9 mil M" / "S/ 245.3 M" */
export function fmtMilMillones(
  dec: string | null | undefined,
  opts: { long?: boolean; decimals?: number } = {},
): string {
  if (dec === null || dec === undefined || dec === "") return "-";
  const n = Number(dec);
  if (!Number.isFinite(n)) return dec;
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  const d = opts.decimals ?? 1;
  if (abs >= 1e9) {
    const unit = opts.long ? "mil millones" : "mil M";
    return `${sign}S/ ${(abs / 1e9).toFixed(d)} ${unit}`;
  }
  if (abs >= 1e6) {
    const unit = opts.long ? "millones" : "M";
    return `${sign}S/ ${(abs / 1e6).toFixed(d)} ${unit}`;
  }
  if (abs >= 1e3) {
    return `${sign}S/ ${(abs / 1e3).toFixed(d)} mil`;
  }
  return `${sign}S/ ${abs.toFixed(2)}`;
}

/** Pure number in millions for table cells when column header declares "(S/ millones)": "173,790" or "245.4" */
export function fmtMillonesCelda(dec: string | null | undefined): string {
  if (dec === null || dec === undefined || dec === "") return "-";
  const n = Number(dec);
  if (!Number.isFinite(n)) return dec;
  const millions = n / 1e6;
  const abs = Math.abs(millions);
  if (abs >= 100) {
    return Math.round(millions).toLocaleString("en-US");
  }
  if (abs >= 1) {
    return millions.toLocaleString("en-US", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  }
  return millions.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Exact soles to the centavo: "S/ 11,864,432,368.00" */
export function fmtExacto(
  dec: string | null | undefined,
  withSymbol = true,
): string {
  if (dec === null || dec === undefined || dec === "") return "-";
  const n = Number(dec);
  if (!Number.isFinite(n)) return dec;
  const formatted = n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return withSymbol ? `S/ ${formatted}` : formatted;
}

export function fmtPct(pct: number | null | undefined, decimals = 1): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return "n/a";
  return `${pct.toFixed(decimals)}%`;
}

export interface PipelineSegment {
  key:
    | "girado"
    | "devengado_sin_girar"
    | "comprometido_sin_devengar"
    | "comp_anual_sin_mensual"
    | "certificado_sin_comprometer"
    | "por_certificar";
  label: string;
  group: "gastado" | "pendiente";
  amount: number;
  amountStr: string;
  pct: number;
}

export interface PipelineResult {
  valid: boolean;
  reason?: string;
  pim: number;
  segments: PipelineSegment[];
}

/**
 * Computes the 6 exhaustive, mutually-exclusive SIAF segments summing to PIM.
 * Fail-closed invariant: if PIM or por_certificar is null, any segment is negative,
 * or |sum(segments) - PIM| >= S/ 1.00, returns { valid: false } so UI hides the bar cleanly.
 */
export function pipelineSegments(summary: SummaryLike | null | undefined): PipelineResult {
  if (!summary || summary.pim === null || summary.fases.por_certificar === null) {
    return { valid: false, reason: "Sin PIM o corte mensual", pim: 0, segments: [] };
  }
  const pim = Number(summary.pim);
  if (!Number.isFinite(pim) || pim <= 0) {
    return { valid: false, reason: "PIM igual a cero", pim: 0, segments: [] };
  }

  const raw: Array<Omit<PipelineSegment, "pct">> = [
    {
      key: "girado",
      label: "Girado",
      group: "gastado",
      amount: Number(summary.girado),
      amountStr: summary.girado,
    },
    {
      key: "devengado_sin_girar",
      label: "Devengado por girar",
      group: "gastado",
      amount: Number(summary.fases.devengado_sin_girar),
      amountStr: summary.fases.devengado_sin_girar,
    },
    {
      key: "comprometido_sin_devengar",
      label: "Comprometido sin devengar",
      group: "pendiente",
      amount: Number(summary.fases.comprometido_sin_devengar),
      amountStr: summary.fases.comprometido_sin_devengar,
    },
    {
      key: "comp_anual_sin_mensual",
      label: "Comp. anual sin mensual",
      group: "pendiente",
      amount: Number(summary.fases.comp_anual_sin_mensual),
      amountStr: summary.fases.comp_anual_sin_mensual,
    },
    {
      key: "certificado_sin_comprometer",
      label: "Certificado sin comprometer",
      group: "pendiente",
      amount: Number(summary.fases.certificado_sin_comprometer),
      amountStr: summary.fases.certificado_sin_comprometer,
    },
    {
      key: "por_certificar",
      label: "Por certificar",
      group: "pendiente",
      amount: Number(summary.fases.por_certificar),
      amountStr: summary.fases.por_certificar,
    },
  ];

  let total = 0;
  for (const seg of raw) {
    if (!Number.isFinite(seg.amount) || seg.amount < -0.01) {
      return {
        valid: false,
        reason: "Secuencia invertida en una fase SIAF",
        pim,
        segments: [],
      };
    }
    total += seg.amount;
  }

  if (Math.abs(total - pim) >= 1.0) {
    return {
      valid: false,
      reason: "Suma de segmentos difiere del PIM",
      pim,
      segments: [],
    };
  }

  return {
    valid: true,
    pim,
    segments: raw.map((seg) => ({
      ...seg,
      amount: Math.max(0, seg.amount),
      pct: (Math.max(0, seg.amount) / pim) * 100,
    })),
  };
}

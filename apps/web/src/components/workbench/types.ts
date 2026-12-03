import type { SummaryLike } from "@/lib/format";

export interface EntityItem {
  id: string;
  nombre: string;
  kind: string;
  departamento: string | null;
  aliases: string[];
}

export interface BudgetRow {
  code: string;
  alias: string | null;
  label: string;
  pia: string | null;
  pim: string | null;
  certificacion: string;
  comp_anual: string;
  comp_mensual: string;
  devengado: string;
  girado: string;
  avance_pct: number | null;
  fases: SummaryLike["fases"];
  cuello: string | null;
  alertas: string[];
}

export interface BudgetEnvelope {
  entity: { id: string; nombre: string; kind: string } | null;
  summary: SummaryLike | null;
  rows: BudgetRow[];
  provenance: {
    as_of: string;
    source_feed: string;
    page: string;
    portal_url: string;
    body_sha256: string;
  };
}

export interface ComparePayload {
  provenance: { as_of: string; portal_url: string };
  data: {
    comparison: Array<{
      rank: number;
      entity: { id: string; nombre: string };
      summary: SummaryLike;
      portal_url: string;
    }>;
    by: string | null;
    matrix: Array<{
      code: string;
      label: string;
      shared_count: number;
      by_entity: Record<
        string,
        {
          pim: string | null;
          devengado: string;
          avance_pct: number | null;
        } | null
      >;
    }>;
  };
}

export interface SeriesPoint {
  period: string;
  year: number;
  pia: string | null;
  pim: string | null;
  devengado: string;
  avance_pct: number | null;
  yoy_pim_pct: number | null;
  yoy_devengado_pct: number | null;
}

export interface SeriesPayload {
  entity: { id: string; nombre: string } | null;
  provenance: { as_of: string; portal_url: string };
  warnings: Array<{ code: string; message: string }>;
  data: {
    freq: string;
    from: number;
    to: number;
    series: SeriesPoint[];
  };
}

export const KIND_LABELS: Record<string, string> = {
  nivel: "Nivel de gobierno",
  sector: "Sector nacional",
  pliego: "Pliego nacional",
  gobierno_regional: "Gobierno Regional",
  ejecutora: "Unidad ejecutora",
  municipalidad: "Municipalidad",
  mancomunidad: "Mancomunidad",
  agregado_municipal: "Agregado municipal",
  territorio: "Territorio",
};

export function shortEntityName(name: string, max = 18): string {
  const clean = name
    .replace(/^MINISTERIO DE\s+/i, "M. ")
    .replace(/^M\.\s*DE\s+/i, "M. ")
    .replace(/^GOBIERNO REGIONAL\s+(DEL\s+DEPARTAMENTO\s+DE\s+)?/i, "GORE ")
    .replace(/^MUNICIPALIDAD PROVINCIAL\s+(DE|DEL)\s+/i, "MP ")
    .replace(/^MUNICIPALIDAD METROPOLITANA DE\s+/i, "MML ")
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function cleanRowLabel(label: string): string {
  return label.includes(":") ? label.slice(label.indexOf(":") + 1).trim() : label;
}

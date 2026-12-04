import type { SummaryLike } from "@/lib/format";

export interface EntityItem {
  id: string;
  nombre: string;
  kind: string;
  departamento: string | null;
  ruc: string | null;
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
    citation?: string;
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

export interface SsiProjectFicha {
  cui: string;
  nombre: string;
  tipo_formato: string | null;
  marco: string | null;
  situacion: string | null;
  estado: string | null;
  sector: string | null;
  entidad: string | null;
  funcion: string | null;
  programa: string | null;
  subprograma: string | null;
  uei: string | null;
  uf: string | null;
  opmi: string | null;
  modalidad_ejecucion: string | null;
  beneficiarios: number | null;
  monto_viable: string | null;
  costo_actualizado: string | null;
  devengado_acumulado: string | null;
  variacion_costo_pct: number | null;
  avance_financiero_acum_pct: number | null;
  avance_fisico_pct: number | null;
  brecha_financiero_fisico_pp: number | null;
  fecha_registro: string | null;
  fecha_viabilidad: string | null;
  fecha_inicio_ejecucion: string | null;
  fecha_fin_ejecucion: string | null;
  fecha_ult_act_f12b: string | null;
  tiene_expediente_tecnico: boolean | null;
  cierre_registrado: boolean | null;
  ssi_url: string;
}

export interface ProjectDetailPayload {
  ok: true;
  query: { cui: string; year: number };
  summary: SummaryLike | null;
  warnings: Array<{ code: string; message: string }>;
  provenance: { as_of: string; portal_url: string };
  data: {
    cui: string;
    ssi_url: string;
    ssi: SsiProjectFicha | null;
    por_nivel: BudgetRow[];
    ejecutoras: Array<{ nivel: string; row: BudgetRow }>;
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

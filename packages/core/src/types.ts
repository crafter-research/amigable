import type { NextStep } from "./errors.ts";

export type ExactDecimalString = string;

export type DimensionKey =
  | "nivel"
  | "sector"
  | "pliego"
  | "ejecutora"
  | "subtipo_local"
  | "departamento"
  | "provincia"
  | "municipalidad"
  | "mancomunidad"
  | "categoria"
  | "proyecto"
  | "actividad_obra"
  | "meta"
  | "funcion"
  | "division"
  | "grupo_funcional"
  | "fuente"
  | "rubro"
  | "tipo_recurso"
  | "generica"
  | "subgenerica"
  | "subgenerica_detalle"
  | "especifica"
  | "especifica_detalle"
  | "ubicacion"
  | "trimestre"
  | "mes";

export type ScopeKind = "todo" | "actividades" | "proyectos";

export type SourceFeed = "diario" | "mensual";

export type ApParam = "ActProy" | "Actividad" | "Proyecto";

export type SortField =
  | "pia"
  | "pim"
  | "certificacion"
  | "comp_anual"
  | "comp_mensual"
  | "devengado"
  | "girado"
  | "avance"
  | "saldo";

export type SortOrder = "asc" | "desc";

export interface MetaFisica {
  alcance: "meta_anual";
  cantidad: number | null;
  unidad_medida: string | null;
  avance_fisico: number | null;
  avance_fisico_pct: number | null;
  nota: string;
}

export interface RawBudgetRow {
  code: string;
  label: string;
  pia_c: number | null;
  pim_c: number | null;
  certificacion_c: number;
  comp_anual_c: number;
  comp_mensual_c: number;
  devengado_c: number;
  girado_c: number;
  avance_visible: number | null;
  cui: string | null;
  ssi_url: string | null;
  meta_fisica?: MetaFisica | null;
}

export interface ParsedPage {
  as_of: string;
  as_of_raw: string;
  rows: RawBudgetRow[];
  total_records: number;
  returned_count: number;
  page_size: number | null;
  current_page: number | null;
  warnings?: WarningItem[];
}

export interface PhaseGaps {
  por_certificar: ExactDecimalString | null;
  certificado_sin_comprometer: ExactDecimalString;
  comp_anual_sin_mensual: ExactDecimalString;
  comprometido_sin_devengar: ExactDecimalString;
  devengado_sin_girar: ExactDecimalString;
  saldo_por_devengar: ExactDecimalString | null;
}

export type BottleneckPhase =
  | "por_certificar"
  | "certificado_sin_comprometer"
  | "comprometido_sin_devengar"
  | null;

export type AlertCode =
  | "SIN_CERTIFICAR"
  | "SIN_DEVENGADO"
  | "BAJO_PROMEDIO_ENTIDAD"
  | "DEVENGADO_SIN_GIRAR"
  | "SECUENCIA_INVERTIDA";

export interface EnrichedBudgetRow {
  code: string;
  alias: string | null;
  label: string;
  pia: ExactDecimalString | null;
  pim: ExactDecimalString | null;
  certificacion: ExactDecimalString;
  comp_anual: ExactDecimalString;
  comp_mensual: ExactDecimalString;
  devengado: ExactDecimalString;
  girado: ExactDecimalString;
  avance_pct: number | null;
  pct_certificado: number | null;
  pct_comprometido: number | null;
  share_pim_pct: number | null;
  fases: PhaseGaps;
  cuello: BottleneckPhase;
  alertas: AlertCode[];
  cui: string | null;
  ssi_url: string | null;
  meta_fisica?: MetaFisica | null;
}

export interface SummaryMetrics {
  pia: ExactDecimalString | null;
  pim: ExactDecimalString | null;
  certificacion: ExactDecimalString;
  comp_anual: ExactDecimalString;
  comp_mensual: ExactDecimalString;
  devengado: ExactDecimalString;
  girado: ExactDecimalString;
  avance_pct: number | null;
  pct_certificado: number | null;
  pct_comprometido: number | null;
  fases: PhaseGaps;
  cuello: BottleneckPhase;
  secuencia_invertida: boolean;
}

export type EntityKind =
  | "nivel"
  | "sector"
  | "pliego"
  | "gobierno_regional"
  | "ejecutora"
  | "municipalidad"
  | "mancomunidad"
  | "agregado_municipal"
  | "provincia_municipal"
  | "territorio";

export interface CatalogEntity {
  id: string;
  kind: EntityKind;
  code: string;
  label_mef: string;
  nombre: string;
  params: Record<string, string>;
  aliases?: string[];
  nivel?: "E" | "R" | "M";
  sector?: string;
  pliego?: string;
  sec_ejec?: string;
  ubigeo?: string;
  departamento_code?: string;
  departamento?: string;
  provincia_code?: string;
  provincia?: string;
  ruc?: string;
  pim_ref?: ExactDecimalString;
  historical?: boolean;
  active_years?: [number, number];
  replaced_by?: { id: string; note: string };
  historical_aliases?: string[];
}

export interface CatalogDimItem {
  code: string;
  nombre: string;
  label_mef: string;
}

export interface CatalogSnapshot {
  schema_version: "1";
  year: number;
  built_at: string;
  as_of: string;
  source_url: string;
  counts: {
    sectores_nacionales: number;
    pliegos_nacionales: number;
    ejecutoras_nacionales: number;
    pliegos_regionales: number;
    ejecutoras_regionales: number;
    ejecutoras_historicas?: number;
    municipalidades: number;
    mancomunidades: number;
    departamentos: number;
    provincias_municipales?: number;
    categorias?: number;
    funciones?: number;
  };
  integrity: {
    pliegos_sum_pim_by_sector_c: number;
    pliegos_sum_pim_flat_c: number;
    pliegos_parity_ok: boolean;
  };
  dimensions?: {
    categorias: CatalogDimItem[];
    funciones: CatalogDimItem[];
  };
  ruc_source?: string;
  ruc_matched_count?: number;
  entities: CatalogEntity[];
}

export interface EntityHierarchy {
  nivel: "E" | "R" | "M" | null;
  sector?: { id: string; code: string; nombre: string } | null;
  pliego?: { id: string; code: string; nombre: string } | null;
}

export interface ResolvedEntity {
  id: string;
  kind: EntityKind;
  label_mef: string;
  nombre: string;
  params: Record<string, string>;
  departamento?: string;
  provincia?: string;
  ruc?: string;
  hierarchy?: EntityHierarchy;
  historical?: boolean;
  active_years?: [number, number];
  replaced_by?: { id: string; note: string };
  resolved_from: string;
  match: "exact_id" | "sec_ejec" | "ubigeo" | "ruc" | "alias" | "unique_search";
}

export interface EntityCandidate {
  id: string;
  kind: EntityKind;
  label_mef: string;
  nombre: string;
  departamento?: string;
  provincia?: string;
  ruc?: string;
  hierarchy?: EntityHierarchy;
  historical?: boolean;
  active_years?: [number, number];
  replaced_by?: { id: string; note: string };
  pim_ref?: ExactDecimalString;
  cli: string;
}

export interface WarningItem {
  code:
    | "SECUENCIA_INVERTIDA"
    | "TOTAL_MISMATCH"
    | "AVANCE_DRIFT"
    | "YTD_VS_FULL_YEAR"
    | "PARTIAL_MONTH_YOY"
    | "BLANK_FIELD_ZERO"
    | "META_FISICA_INCOMPLETA"
    | "HISTORICAL_ENTITY"
    | "LABEL_CHANGED"
    | "ENTITY_ABSENT_YEARS"
    | "ANCESTOR_OVERLAP"
    | "PARTIAL_RESULT"
    | "CATALOG_STALE"
    | "RAW_QUERY"
    | "REST_UNAVAILABLE"
    | "NO_BUDGET_IN_YEAR"
    | "SSI_UNAVAILABLE";
  message: string;
  details?: Record<string, unknown>;
}

export interface PageRestSummary {
  rows_omitted: number;
  pia: ExactDecimalString | null;
  pim: ExactDecimalString | null;
  certificacion: ExactDecimalString;
  comp_anual: ExactDecimalString;
  comp_mensual: ExactDecimalString;
  devengado: ExactDecimalString;
  girado: ExactDecimalString;
  avance_pct: number | null;
}

export interface PageInfo {
  total: number;
  returned: number;
  truncated: boolean;
  rest: PageRestSummary | null;
  rest_reason?: string;
  next_cursor?: string | null;
}

export interface TidyBudgetRow {
  year: number;
  period?: string;
  mes?: number | null;
  as_of: string;
  nivel: string | null;
  sector: string | null;
  pliego: string | null;
  ejecutora: string | null;
  municipalidad: string | null;
  ubigeo?: string | null;
  departamento_code?: string | null;
  departamento?: string | null;
  provincia_code?: string | null;
  provincia?: string | null;
  dim: string;
  code: string;
  label: string;
  b_dim?: string;
  b_code?: string;
  b_label?: string;
  pia: ExactDecimalString | null;
  pim: ExactDecimalString | null;
  pim_anual?: ExactDecimalString | null;
  certificacion: ExactDecimalString | null;
  comp_anual: ExactDecimalString | null;
  comp_mensual: ExactDecimalString | null;
  devengado: ExactDecimalString | null;
  girado: ExactDecimalString | null;
  cantidad?: number | null;
  unidad_medida?: string | null;
  avance_fisico?: number | null;
  avance_fisico_pct?: number | null;
}

export interface ExportDescriptor {
  uri: string;
  id: string;
  mime_type: "text/csv";
  row_count: number;
  columns: string[];
  csv_sha256: string;
  size_bytes: number;
  expires_at: string;
  preview: Array<Record<string, unknown>>;
}

export interface QueryProvenance {
  source: "MEF Consulta Amigable (SIAF)";
  source_feed: SourceFeed;
  moneda?: "PEN_nominal";
  label: "replica_oficial" | "calculo_derivado";
  unofficial: true;
  aviso: string;
  as_of: string;
  fetched_at: string;
  url: string;
  portal_url: string;
  page: "Navegar_7.aspx" | "mensual/Navegar_6.aspx";
  body_sha256: string;
  cache: "hit" | "miss" | "bypass";
  reglas_version: string;
  citation: string;
}

export interface CompareEntityEntry {
  rank: number;
  entity: ResolvedEntity;
  summary: SummaryMetrics;
  portal_url: string;
}

export interface CompareMatrixCell {
  entity_id: string;
  pim: ExactDecimalString | null;
  devengado: ExactDecimalString;
  avance_pct: number | null;
  saldo_por_devengar: ExactDecimalString | null;
}

export interface CompareMatrixRow {
  code: string;
  alias: string | null;
  label: string;
  shared_count: number;
  total_pim: ExactDecimalString;
  total_devengado: ExactDecimalString;
  by_entity: Record<string, CompareMatrixCell | null>;
}

export interface SeriesPoint {
  period: string;
  year: number;
  mes: number | null;
  label: string;
  as_of: string;
  pia: ExactDecimalString | null;
  pim: ExactDecimalString | null;
  certificacion: ExactDecimalString;
  comp_anual: ExactDecimalString;
  comp_mensual: ExactDecimalString;
  devengado: ExactDecimalString;
  girado: ExactDecimalString;
  avance_pct: number | null;
  saldo_por_devengar: ExactDecimalString | null;
  acumulado_devengado: ExactDecimalString | null;
  avance_acumulado_pct: number | null;
  yoy_pim_pct: number | null;
  yoy_devengado_pct: number | null;
  portal_url: string;
}

export interface QueryFilters {
  funcion?: string;
  division?: string;
  grupo_funcional?: string;
  categoria?: string;
  proyecto?: string;
  fuente?: string;
  rubro?: string;
  generica?: string;
  subgenerica?: string;
  subgenerica_detalle?: string;
  especifica?: string;
  ubicacion?: string;
  provincia?: string;
  trimestre?: string;
}

export interface CompareMonthPoint {
  mes: number;
  label: string;
  current_devengado: ExactDecimalString;
  current_acumulado: ExactDecimalString;
  current_avance_pct: number | null;
  compare_devengado: ExactDecimalString | null;
  compare_acumulado: ExactDecimalString | null;
  compare_avance_pct: number | null;
  brecha_pp: number | null;
}

export interface CompareSummary {
  compare_year: number;
  compare_as_of: string;
  compare_pim: ExactDecimalString | null;
  current_pim: ExactDecimalString | null;
  months: CompareMonthPoint[];
}

export interface AmigableEnvelope<TData = Record<string, unknown>> {
  ok: true;
  schemaVersion: "1";
  command: string;
  query: Record<string, unknown>;
  entity: ResolvedEntity | null;
  summary: SummaryMetrics | null;
  rows: EnrichedBudgetRow[];
  data?: TData;
  compare?: CompareSummary | null;
  page: PageInfo;
  warnings: WarningItem[];
  provenance: QueryProvenance;
  nextSteps: NextStep[];
}

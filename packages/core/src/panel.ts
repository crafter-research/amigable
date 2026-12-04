import { loadCatalog } from "./catalog.ts";
import {
  DEFAULT_YEAR,
  DIMENSIONS,
  MAX_PSIZE,
  MAX_SUPPORTED_YEAR,
  MIN_SUPPORTED_YEAR,
  parseDimensionKey,
  validateYear,
} from "./dimensions.ts";
import { AmigableError } from "./errors.ts";
import {
  canonicalQueryHash,
  decodeAndValidateCursor,
  encodeCursor,
  saveCsvExport,
} from "./export-store.ts";
import { formatCentavos } from "./parse.ts";
import { buildFilterParams, buildNavegarQuery } from "./query.ts";
import { resolveEntityOrThrow } from "./resolver.ts";
import { buildSummaryMetrics, sumRawRows } from "./rules.ts";
import {
  assertSameCutoff,
  fetchParentTotals,
  makeProvenance,
} from "./service.ts";
import {
  type FetchPageResult,
  type MefTransport,
  defaultTransport,
} from "./transport.ts";
import type {
  AmigableEnvelope,
  CatalogEntity,
  CatalogSnapshot,
  DimensionKey,
  ExportDescriptor,
  QueryFilters,
  RawBudgetRow,
  ResolvedEntity,
  ScopeKind,
  SourceFeed,
  TidyBudgetRow,
  WarningItem,
} from "./types.ts";

export interface FetchBudget {
  isHttp: boolean;
  maxRequests: number;
  maxDurationMs: number;
  maxOuterPerCall: number;
  requestsUsed: number;
  startedAtMs: number;
  canSpend: (needed?: number) => boolean;
  spend: (count?: number) => void;
}

export function createFetchBudget(overrides?: {
  isHttp?: boolean;
  maxRequests?: number;
  maxDurationMs?: number;
  maxOuterPerCall?: number;
}): FetchBudget {
  const isHttp = overrides?.isHttp ?? process.env.VERCEL === "1";
  const maxRequests = overrides?.maxRequests ?? (isHttp ? 22 : 120);
  const maxDurationMs =
    overrides?.maxDurationMs ?? (isHttp ? 24_000 : Number.POSITIVE_INFINITY);
  const maxOuterPerCall = overrides?.maxOuterPerCall ?? (isHttp ? 20 : 60);
  const budget: FetchBudget = {
    isHttp,
    maxRequests,
    maxDurationMs,
    maxOuterPerCall,
    requestsUsed: 0,
    startedAtMs: Date.now(),
    canSpend(needed = 1) {
      if (this.requestsUsed + needed > this.maxRequests) return false;
      if (Date.now() - this.startedAtMs >= this.maxDurationMs) return false;
      return true;
    },
    spend(count = 1) {
      this.requestsUsed += count;
    },
  };
  return budget;
}

export function stripCodePrefix(label: string, code: string): string {
  const trimmed = label.trim();
  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return trimmed
    .replace(new RegExp(`^\\d+-${escaped}:\\s*`), "")
    .replace(new RegExp(`^${escaped}:\\s*`), "")
    .trim();
}

export function extractHierarchyCols(
  entity: ResolvedEntity | null,
  assignments: Array<{ dim: DimensionKey; code: string }>,
): {
  nivel: string | null;
  sector: string | null;
  pliego: string | null;
  ejecutora: string | null;
  municipalidad: string | null;
} {
  const p = entity?.params ?? {};
  const cols = {
    nivel: p["1"] ?? null,
    sector: p["2"] ?? null,
    pliego: p["3"] ?? null,
    ejecutora: p["4"] ?? null,
    municipalidad: p["7"] ?? null,
  };
  for (const a of assignments) {
    if (a.dim === "nivel") cols.nivel = a.code;
    else if (a.dim === "sector") cols.sector = a.code;
    else if (a.dim === "pliego") cols.pliego = a.code;
    else if (a.dim === "ejecutora") cols.ejecutora = a.code;
    else if (a.dim === "municipalidad") cols.municipalidad = a.code;
  }
  return cols;
}

const muniCatalogIndexCache = new WeakMap<
  CatalogSnapshot,
  Map<string, CatalogEntity>
>();

function getMuniByCode(
  catalog: CatalogSnapshot | null | undefined,
  code: string,
): CatalogEntity | undefined {
  if (!catalog) return undefined;
  let map = muniCatalogIndexCache.get(catalog);
  if (!map) {
    map = new Map<string, CatalogEntity>();
    for (const e of catalog.entities) {
      if (e.kind === "municipalidad") {
        map.set(e.code, e);
      }
    }
    muniCatalogIndexCache.set(catalog, map);
  }
  return map.get(code);
}

function extractMunicipalGeoCols(
  entity: ResolvedEntity | null,
  dim: DimensionKey,
  code: string,
  label: string,
  outer: { dim: DimensionKey; code: string; label: string } | undefined,
  catalog: CatalogSnapshot | null | undefined,
): Partial<
  Pick<
    TidyBudgetRow,
    | "ubigeo"
    | "departamento_code"
    | "departamento"
    | "provincia_code"
    | "provincia"
  >
> {
  const muniCode =
    dim === "municipalidad"
      ? code
      : outer?.dim === "municipalidad"
        ? outer.code
        : entity?.kind === "municipalidad"
          ? (entity.params["7"] ?? null)
          : null;
  if (!muniCode) return {};
  const muniLabel =
    dim === "municipalidad"
      ? label
      : outer?.dim === "municipalidad"
        ? outer.label
        : (entity?.label_mef ?? "");
  const catEnt = getMuniByCode(catalog, muniCode);
  const ubigeoMatch =
    /^(\d{6})-\d+:/.exec(muniLabel) ??
    /^(\d{6})-\d+:/.exec(catEnt?.label_mef ?? "");
  const ubigeo = ubigeoMatch?.[1] ?? null;
  const departamento_code =
    catEnt?.departamento_code ?? (ubigeo ? ubigeo.slice(0, 2) : null);
  const provincia_code =
    catEnt?.provincia_code ?? (ubigeo ? ubigeo.slice(2, 4) : null);
  return {
    ubigeo,
    departamento_code,
    departamento: catEnt?.departamento ?? null,
    provincia_code,
    provincia: catEnt?.provincia ?? null,
  };
}

export function toTidyRow(
  raw: RawBudgetRow,
  ctx: {
    year: number;
    asOf: string;
    entity: ResolvedEntity | null;
    dim: DimensionKey;
    period?: string;
    mes?: number | null;
    pimAnual?: string | null;
    outer?: { dim: DimensionKey; code: string; label: string };
    catalog?: CatalogSnapshot | null;
  },
): TidyBudgetRow {
  const assignments: Array<{ dim: DimensionKey; code: string }> = ctx.outer
    ? [
        { dim: ctx.outer.dim, code: ctx.outer.code },
        { dim: ctx.dim, code: raw.code },
      ]
    : [{ dim: ctx.dim, code: raw.code }];
  const hier = extractHierarchyCols(ctx.entity, assignments);

  // Build municipal geo metadata (ubigeo, departamento, provincia) from label_mef prefix (`100506-300865:`) + catalog
  const muniGeo = extractMunicipalGeoCols(
    ctx.entity,
    ctx.dim,
    raw.code,
    raw.label,
    ctx.outer,
    ctx.catalog,
  );

  if (ctx.outer) {
    return {
      year: ctx.year,
      as_of: ctx.asOf,
      ...hier,
      ...muniGeo,
      dim: ctx.outer.dim,
      code: ctx.outer.code,
      label: stripCodePrefix(ctx.outer.label, ctx.outer.code),
      b_dim: ctx.dim,
      b_code: raw.code,
      b_label: stripCodePrefix(raw.label, raw.code),
      pia: raw.pia_c !== null ? formatCentavos(raw.pia_c) : null,
      pim: raw.pim_c !== null ? formatCentavos(raw.pim_c) : null,
      certificacion: formatCentavos(raw.certificacion_c),
      comp_anual: formatCentavos(raw.comp_anual_c),
      comp_mensual: formatCentavos(raw.comp_mensual_c),
      devengado: formatCentavos(raw.devengado_c),
      girado: formatCentavos(raw.girado_c),
      ...(raw.meta_fisica
        ? {
            cantidad: raw.meta_fisica.cantidad,
            unidad_medida: raw.meta_fisica.unidad_medida,
            avance_fisico: raw.meta_fisica.avance_fisico,
            avance_fisico_pct: raw.meta_fisica.avance_fisico_pct,
          }
        : {}),
    };
  }

  return {
    year: ctx.year,
    ...(ctx.period !== undefined ? { period: ctx.period } : {}),
    ...(ctx.mes !== undefined ? { mes: ctx.mes } : {}),
    as_of: ctx.asOf,
    ...hier,
    ...muniGeo,
    dim: ctx.dim,
    code: raw.code,
    label: stripCodePrefix(raw.label, raw.code),
    pia: raw.pia_c !== null ? formatCentavos(raw.pia_c) : null,
    pim: raw.pim_c !== null ? formatCentavos(raw.pim_c) : null,
    ...(ctx.pimAnual !== undefined ? { pim_anual: ctx.pimAnual } : {}),
    certificacion: formatCentavos(raw.certificacion_c),
    comp_anual: formatCentavos(raw.comp_anual_c),
    comp_mensual: formatCentavos(raw.comp_mensual_c),
    devengado: formatCentavos(raw.devengado_c),
    girado: formatCentavos(raw.girado_c),
    ...(raw.meta_fisica
      ? {
          cantidad: raw.meta_fisica.cantidad,
          unidad_medida: raw.meta_fisica.unidad_medida,
          avance_fisico: raw.meta_fisica.avance_fisico,
          avance_fisico_pct: raw.meta_fisica.avance_fisico_pct,
        }
      : {}),
  };
}

export const TIDY_1D_COLUMNS = [
  "year",
  "as_of",
  "nivel",
  "sector",
  "pliego",
  "ejecutora",
  "municipalidad",
  "dim",
  "code",
  "label",
  "pia",
  "pim",
  "certificacion",
  "comp_anual",
  "comp_mensual",
  "devengado",
  "girado",
];

export const TIDY_MUNI_COLUMNS = [
  "year",
  "as_of",
  "nivel",
  "sector",
  "pliego",
  "ejecutora",
  "municipalidad",
  "ubigeo",
  "departamento_code",
  "departamento",
  "provincia_code",
  "provincia",
  "dim",
  "code",
  "label",
  "pia",
  "pim",
  "certificacion",
  "comp_anual",
  "comp_mensual",
  "devengado",
  "girado",
];

export const TIDY_META_COLUMNS = [
  ...TIDY_1D_COLUMNS,
  "cantidad",
  "unidad_medida",
  "avance_fisico",
  "avance_fisico_pct",
];

export const TIDY_SERIES_MONTHLY_COLUMNS = [
  "year",
  "period",
  "mes",
  "as_of",
  "nivel",
  "sector",
  "pliego",
  "ejecutora",
  "municipalidad",
  "dim",
  "code",
  "label",
  "pim_anual",
  "certificacion",
  "comp_anual",
  "comp_mensual",
  "devengado",
  "girado",
];

export const TIDY_CROSS_2D_COLUMNS = [
  "year",
  "as_of",
  "nivel",
  "sector",
  "pliego",
  "ejecutora",
  "municipalidad",
  "dim",
  "code",
  "label",
  "b_dim",
  "b_code",
  "b_label",
  "pia",
  "pim",
  "certificacion",
  "comp_anual",
  "comp_mensual",
  "devengado",
  "girado",
];

export const TIDY_CROSS_META_COLUMNS = [
  ...TIDY_CROSS_2D_COLUMNS,
  "cantidad",
  "unidad_medida",
  "avance_fisico",
  "avance_fisico_pct",
];

const ALLOWED_CROSS_OUTER = new Set<DimensionKey>([
  "nivel",
  "sector",
  "pliego",
  "ejecutora",
  "departamento",
  "provincia",
  "generica",
  "fuente",
  "rubro",
  "funcion",
  "categoria",
  "ubicacion",
  "mes",
  "trimestre",
]);

export interface QueryBudgetCrossInput {
  entity?: string;
  year?: number;
  source?: SourceFeed;
  by: [string, string];
  filters?: QueryFilters;
  scope?: ScopeKind;
  cursor?: string;
  limit?: number;
  output?: "inline" | "resource";
  noCache?: boolean;
  onProgress?: (msg: string) => void;
  transport?: MefTransport;
  budget?: FetchBudget;
}

export async function queryBudgetCross2D(input: QueryBudgetCrossInput): Promise<
  AmigableEnvelope<{
    format: "rows";
    cross: [DimensionKey, DimensionKey];
    tidy_rows: TidyBudgetRow[];
    outer_total: number;
    outer_processed: number;
    export?: ExportDescriptor;
  }>
> {
  const transport = input.transport ?? defaultTransport;
  const budget = input.budget ?? createFetchBudget();
  const year = input.year ?? DEFAULT_YEAR;
  const source: SourceFeed = input.source ?? "diario";
  const scope: ScopeKind = input.scope ?? "todo";
  validateYear(year);

  const dimA = parseDimensionKey(input.by[0]);
  const dimB = parseDimensionKey(input.by[1]);
  if (dimA === dimB) {
    throw new AmigableError({
      code: "INVALID_DIMENSION",
      message: `Los dos ejes de cruce no pueden ser iguales ("${dimA}").`,
      exitCode: 2,
    });
  }
  if (!ALLOWED_CROSS_OUTER.has(dimA)) {
    throw new AmigableError({
      code: "INVALID_DIMENSION",
      message: `La dimensión exterior "${dimA}" tiene cardinalidad demasiado alta para cruce 2D. Usa como primer eje: sector, pliego, ejecutora, generica, fuente, rubro, funcion, categoria, ubicacion o mes.`,
      exitCode: 2,
      details: { outer_dim: dimA, inner_dim: dimB },
    });
  }

  const rawEntity =
    input.entity?.trim() || process.env.AMIGABLE_ENTITY?.trim() || undefined;
  const catalog = loadCatalog(year, transport);
  const resolvedEntity = rawEntity
    ? resolveEntityOrThrow(catalog, rawEntity)
    : null;

  const resolvedFilters = buildFilterParams(input.filters, catalog);
  const normalizedForHash = {
    op: "cross2d",
    entity: resolvedEntity?.id ?? null,
    year,
    source,
    scope,
    by: [dimA, dimB],
    filters: resolvedFilters,
  };
  const qh = canonicalQueryHash(normalizedForHash);
  const outerLim = Math.min(
    Math.max(input.limit ?? budget.maxOuterPerCall, 1),
    budget.maxOuterPerCall,
  );
  const decodedCursor = input.cursor
    ? decodeAndValidateCursor(input.cursor, qh, input.limit)
    : null;
  const outerOffset = decodedCursor?.off ?? 0;

  // Validate outer query upfront (will also catch INVALID_DIMENSION if dimA is already fixed!)
  const outerBuilt = buildNavegarQuery({
    year,
    source,
    scope,
    entity: resolvedEntity,
    by: dimA,
    filters: input.filters,
    catalog,
    cpage: 1,
    psize: MAX_PSIZE,
  });

  // Also validate dimB is not already fixed by entity/filters
  const fixedCodes = new Set<string>([
    ...Object.keys(resolvedEntity?.params ?? {}),
    ...Object.keys(resolvedFilters),
  ]);
  if (fixedCodes.has(DIMENSIONS[dimB].mefCode)) {
    throw new AmigableError({
      code: "INVALID_DIMENSION",
      message: `La dimensión interior "${dimB}" (${DIMENSIONS[dimB].mefCode}=) ya está fijada por la entidad o los filtros.`,
      exitCode: 2,
    });
  }

  const warnings: WarningItem[] = [];
  let outerRes: FetchPageResult;
  try {
    budget.spend(1);
    outerRes = await transport.fetchParsedPage(outerBuilt.url, {
      year,
      source,
      portalUrl: outerBuilt.portal_url,
      noCache: input.noCache,
      expectedAsOf: decodedCursor?.as_of,
    });
  } catch (err) {
    if (
      decodedCursor &&
      err instanceof AmigableError &&
      err.code === "MIXED_CUTOFF"
    ) {
      throw new AmigableError({
        code: "CURSOR_STALE",
        message: `El corte SIAF cambió desde que se emitió el cursor (esperado ${decodedCursor.as_of}). Reinicia la consulta sin cursor para obtener un panel consistente.`,
        exitCode: 5,
        details: { expected_as_of: decodedCursor.as_of },
      });
    }
    throw err;
  }

  if (outerRes.parsed.rows.length < outerRes.parsed.total_records) {
    throw new AmigableError({
      code: "INCOMPLETE_PAGINATION",
      message: `El eje exterior "${dimA}" devolvió ${outerRes.parsed.rows.length} de ${outerRes.parsed.total_records} filas (> ${MAX_PSIZE}). Invierte los ejes o aplica un filtro.`,
      exitCode: 5,
    });
  }

  const outerRows = outerRes.parsed.rows;
  const expectedAsOf = outerRes.parsed.as_of;
  const outerCodeKey = DIMENSIONS[dimA].mefCode;
  const slice = outerRows.slice(outerOffset, outerOffset + outerLim);

  const tidyRows: TidyBudgetRow[] = [];
  const sourceHashes = [outerRes.body_sha256];
  let processedInThisCall = 0;
  let stoppedByBudget = false;

  for (const aRow of slice) {
    if (!budget.canSpend(1)) {
      stoppedByBudget = true;
      break;
    }
    input.onProgress?.(
      `Cruce ${dimA} x ${dimB}: ${outerOffset + processedInThisCall + 1}/${outerRows.length} (${aRow.code})...`,
    );
    const innerBuilt = buildNavegarQuery({
      year,
      source,
      scope,
      entity: resolvedEntity,
      by: dimB,
      filters: input.filters,
      extraParams: { [outerCodeKey]: aRow.code },
      catalog,
      cpage: 1,
      psize: MAX_PSIZE,
    });

    budget.spend(1);
    const innerRes = await transport.fetchParsedPage(innerBuilt.url, {
      year,
      source,
      portalUrl: innerBuilt.portal_url,
      noCache: input.noCache,
      expectedAsOf,
    });
    assertSameCutoff(expectedAsOf, innerRes.parsed.as_of, `cross_${aRow.code}`);
    sourceHashes.push(innerRes.body_sha256);

    if (innerRes.parsed.rows.length < innerRes.parsed.total_records) {
      throw new AmigableError({
        code: "INCOMPLETE_PAGINATION",
        message: `El eje interior "${dimB}" para ${dimA}="${aRow.code}" devolvió ${innerRes.parsed.rows.length} de ${innerRes.parsed.total_records} filas (> ${MAX_PSIZE}).`,
        exitCode: 5,
      });
    }

    // Additivity parity check per outer cell: sum(B) must equal A within 100 centavos (S/ 1.00)
    const innerSum = sumRawRows(innerRes.parsed.rows);
    if (Math.abs(innerSum.devengado_c - aRow.devengado_c) >= 100) {
      throw new AmigableError({
        code: "TOTAL_MISMATCH",
        message: `Suma de celdas "${dimB}" para ${dimA}="${aRow.code}" (${formatCentavos(innerSum.devengado_c)}) difiere del total de la fila padre (${formatCentavos(aRow.devengado_c)}).`,
        exitCode: 5,
        details: {
          outer_dim: dimA,
          outer_code: aRow.code,
          inner_devengado: formatCentavos(innerSum.devengado_c),
          outer_devengado: formatCentavos(aRow.devengado_c),
        },
      });
    }
    if (
      aRow.pim_c !== null &&
      innerSum.pim_c !== null &&
      Math.abs(innerSum.pim_c - aRow.pim_c) >= 100
    ) {
      throw new AmigableError({
        code: "TOTAL_MISMATCH",
        message: `Suma de PIM en "${dimB}" para ${dimA}="${aRow.code}" (${formatCentavos(innerSum.pim_c)}) difiere del PIM padre (${formatCentavos(aRow.pim_c)}).`,
        exitCode: 5,
        details: {
          outer_dim: dimA,
          outer_code: aRow.code,
          inner_pim: formatCentavos(innerSum.pim_c),
          outer_pim: formatCentavos(aRow.pim_c),
        },
      });
    }

    for (const bRow of innerRes.parsed.rows) {
      tidyRows.push(
        toTidyRow(bRow, {
          year,
          asOf: expectedAsOf,
          entity: resolvedEntity,
          dim: dimB,
          outer: { dim: dimA, code: aRow.code, label: aRow.label },
        }),
      );
    }
    processedInThisCall++;
  }

  const nextOffset = outerOffset + processedInThisCall;
  const hasMore = nextOffset < outerRows.length;
  const nextCursor = hasMore
    ? encodeCursor({
        v: 1,
        qh,
        as_of: expectedAsOf,
        off: nextOffset,
        lim: outerLim,
      })
    : null;

  if (hasMore) {
    warnings.push({
      code: "PARTIAL_RESULT",
      message: `${stoppedByBudget ? "Se alcanzó el presupuesto de tiempo/peticiones de esta llamada" : `Se procesaron ${processedInThisCall} de ${outerRows.length} valores de "${dimA}"`}. Continúa con cursor="${nextCursor}" o invierte los ejes a ["${dimB}", "${dimA}"] si "${dimB}" tiene menos valores.`,
      details: {
        outer_total: outerRows.length,
        outer_processed: nextOffset,
        next_cursor: nextCursor,
        suggested_swap: [dimB, dimA],
      },
    });
  }

  const summary = DIMENSIONS[dimA].piaPimNull
    ? null
    : buildSummaryMetrics(sumRawRows(outerRows));

  let exportDesc: ExportDescriptor | undefined;
  const shouldExport = input.output === "resource" || tidyRows.length > 200;
  if (shouldExport) {
    exportDesc = saveCsvExport({
      queryHash: `${qh}:off=${outerOffset}:n=${processedInThisCall}`,
      asOf: expectedAsOf,
      formatTag: "cross2d_rows",
      columns:
        dimB === "meta" ? TIDY_CROSS_META_COLUMNS : TIDY_CROSS_2D_COLUMNS,
      rows: tidyRows as unknown as Array<Record<string, unknown>>,
      sourceSha256s: sourceHashes,
    });
  }

  return {
    ok: true,
    schemaVersion: "1",
    command: "budget.cross",
    query: {
      entity: resolvedEntity?.id ?? null,
      year,
      source,
      scope,
      by: [dimA, dimB],
      filters: input.filters ?? {},
      format: "rows",
      output: shouldExport ? "resource" : "inline",
    },
    entity: resolvedEntity,
    summary,
    rows: [],
    data: {
      format: "rows",
      cross: [dimA, dimB],
      tidy_rows: shouldExport ? tidyRows.slice(0, 10) : tidyRows,
      outer_total: outerRows.length,
      outer_processed: nextOffset,
      ...(exportDesc ? { export: exportDesc } : {}),
    },
    page: {
      total: tidyRows.length,
      returned: shouldExport ? Math.min(10, tidyRows.length) : tidyRows.length,
      truncated: hasMore || shouldExport,
      rest: null,
      next_cursor: nextCursor,
    },
    warnings,
    provenance: makeProvenance(
      outerRes,
      outerBuilt.portal_url,
      "calculo_derivado",
      source,
    ),
    nextSteps: nextCursor
      ? [
          {
            why: `Continuar con los siguientes valores de "${dimA}" (${nextOffset}/${outerRows.length})`,
            mcp: {
              tool: "query_budget",
              arguments: {
                ...(resolvedEntity ? { entity: resolvedEntity.id } : {}),
                year,
                by: [dimA, dimB],
                cursor: nextCursor,
              },
            },
          },
        ]
      : [],
  };
}

export interface QuerySeriesByDimInput {
  entity?: string;
  from?: number;
  to?: number;
  freq?: "anual" | "mensual";
  source?: SourceFeed;
  by: string;
  filters?: QueryFilters;
  scope?: ScopeKind;
  cursor?: string;
  output?: "inline" | "resource";
  noCache?: boolean;
  onProgress?: (msg: string) => void;
  transport?: MefTransport;
  budget?: FetchBudget;
}

export async function querySeriesByDimension(
  input: QuerySeriesByDimInput,
): Promise<
  AmigableEnvelope<{
    freq: "anual" | "mensual";
    from: number;
    to: number;
    actual_from: number;
    actual_to: number;
    by: DimensionKey;
    format: "rows";
    tidy_rows: TidyBudgetRow[];
    label_changes: Array<{ code: string; labels: string[] }>;
    absent_years: number[];
    pending_years: number[];
    export?: ExportDescriptor;
  }>
> {
  const transport = input.transport ?? defaultTransport;
  const budget = input.budget ?? createFetchBudget();
  const freq = input.freq ?? "anual";
  const source: SourceFeed = input.source ?? "diario";
  const scope: ScopeKind = input.scope ?? "todo";
  const to = input.to ?? DEFAULT_YEAR;
  const from =
    input.from ??
    (freq === "mensual" ? to : Math.max(MIN_SUPPORTED_YEAR, to - 5));

  validateYear(from);
  validateYear(to);
  if (from > to) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `from (${from}) no puede ser mayor que to (${to}).`,
      exitCode: 2,
    });
  }
  const byKey = parseDimensionKey(input.by);
  if (byKey === "mes" || byKey === "trimestre") {
    throw new AmigableError({
      code: "INVALID_DIMENSION",
      message: `No uses by="${byKey}" en query_series; usa freq="mensual" para desglose mensual.`,
      exitCode: 2,
    });
  }

  const span = to - from + 1;
  const maxMonthlyYears = budget.isHttp ? 1 : 3;
  if (freq === "mensual" && span > maxMonthlyYears) {
    throw new AmigableError({
      code: "BUDGET_EXCEEDED",
      message: `query_series mensual con by="${byKey}" admite máximo ${maxMonthlyYears} año(s) por llamada en modo ${budget.isHttp ? "HTTP remoto" : "local/stdio"} (solicitados ${span}: ${from}-${to}). Divide el rango o usa CLI/MCP local.`,
      exitCode: 2,
      details: { from, to, max_years: maxMonthlyYears, is_http: budget.isHttp },
    });
  }
  if (span > MAX_SUPPORTED_YEAR - MIN_SUPPORTED_YEAR + 1) {
    throw new AmigableError({
      code: "UNSUPPORTED_YEAR",
      message: `Rango fuera de ${MIN_SUPPORTED_YEAR}-${MAX_SUPPORTED_YEAR}.`,
      exitCode: 2,
    });
  }

  const rawEntity =
    input.entity?.trim() || process.env.AMIGABLE_ENTITY?.trim() || undefined;
  const catalog = loadCatalog(to, transport);
  const resolvedEntity = rawEntity
    ? resolveEntityOrThrow(catalog, rawEntity)
    : null;

  const warnings: WarningItem[] = [];
  const absentYears: number[] = [];
  const pendingYears: number[] = [];
  const coveredYears: number[] = [];
  const labelsByCode = new Map<string, Set<string>>();
  const tidyRows: TidyBudgetRow[] = [];
  const sourceHashes: string[] = [];
  let lastRes: FetchPageResult | null = null;
  let lastPortalUrl = "";

  const qh = canonicalQueryHash({
    op: "series_by",
    entity: resolvedEntity?.id ?? null,
    from,
    to,
    freq,
    source,
    scope,
    by: byKey,
    filters: buildFilterParams(input.filters, catalog),
  });
  const decodedCursor = input.cursor
    ? decodeAndValidateCursor(input.cursor, qh)
    : null;
  const startYear = decodedCursor ? from + decodedCursor.off : from;

  if (resolvedEntity?.historical) {
    const range = resolvedEntity.active_years
      ? `${resolvedEntity.active_years[0]}-${resolvedEntity.active_years[1]}`
      : "años anteriores";
    warnings.push({
      code: "HISTORICAL_ENTITY",
      message: `${resolvedEntity.nombre} (${resolvedEntity.id}) es una entidad histórica (activa ${range}).${resolvedEntity.replaced_by ? ` Reemplazada por ${resolvedEntity.replaced_by.id}.` : ""}`,
    });
  }

  for (let yr = startYear; yr <= to; yr++) {
    if (!budget.canSpend(1)) {
      for (let rem = yr; rem <= to; rem++) pendingYears.push(rem);
      break;
    }

    if (freq === "anual") {
      input.onProgress?.(
        `Serie anual por ${byKey}: año ${yr} (${yr - from + 1}/${span})...`,
      );
      const built = buildNavegarQuery({
        year: yr,
        source,
        scope,
        entity: resolvedEntity,
        by: byKey,
        filters: input.filters,
        catalog,
        cpage: 1,
        psize: MAX_PSIZE,
      });
      budget.spend(1);
      let res: FetchPageResult;
      try {
        res = await transport.fetchParsedPage(built.url, {
          year: yr,
          source,
          portalUrl: built.portal_url,
          noCache: input.noCache,
        });
      } catch (err) {
        if (err instanceof AmigableError && err.code === "EMPTY_RESULT") {
          absentYears.push(yr);
          coveredYears.push(yr);
          continue;
        }
        throw err;
      }
      if (res.parsed.rows.length === 0) {
        absentYears.push(yr);
        coveredYears.push(yr);
        continue;
      }
      if (res.parsed.rows.length < res.parsed.total_records) {
        throw new AmigableError({
          code: "INCOMPLETE_PAGINATION",
          message: `El desglose by="${byKey}" en ${yr} devolvió ${res.parsed.rows.length} de ${res.parsed.total_records} filas (> ${MAX_PSIZE}).`,
          exitCode: 5,
        });
      }
      lastRes = res;
      lastPortalUrl = built.portal_url;
      sourceHashes.push(res.body_sha256);
      coveredYears.push(yr);

      for (const r of res.parsed.rows) {
        const cleanLbl = stripCodePrefix(r.label, r.code);
        const set = labelsByCode.get(r.code) ?? new Set<string>();
        set.add(cleanLbl);
        labelsByCode.set(r.code, set);
        tidyRows.push(
          toTidyRow(r, {
            year: yr,
            period: String(yr),
            asOf: res.parsed.as_of,
            entity: resolvedEntity,
            dim: byKey,
            catalog,
          }),
        );
      }
    } else {
      // Monthly series with `by`: iterate each active month in `yr` and break down by `byKey`
      input.onProgress?.(`Serie mensual por ${byKey}: meses de ${yr}...`);
      const mesListBuilt = buildNavegarQuery({
        year: yr,
        source,
        scope,
        entity: resolvedEntity,
        by: "mes",
        filters: input.filters,
        catalog,
        cpage: 1,
        psize: 20,
      });
      budget.spend(1);
      const mesListRes = await transport.fetchParsedPage(mesListBuilt.url, {
        year: yr,
        source,
        portalUrl: mesListBuilt.portal_url,
        noCache: input.noCache,
      });
      if (mesListRes.parsed.rows.length === 0) {
        absentYears.push(yr);
        continue;
      }
      // Also fetch annual parent PIM once so monthly rows carry explicit `pim_anual`
      let pimAnualStr: string | null = null;
      if (budget.canSpend(1)) {
        budget.spend(1);
        const annParent = await fetchParentTotals(transport, {
          year: yr,
          source,
          scope,
          entity: resolvedEntity,
          filters: input.filters,
          catalog,
          noCache: input.noCache,
          expectedAsOf: mesListRes.parsed.as_of,
        });
        pimAnualStr =
          annParent.totals.pim_c !== null
            ? formatCentavos(annParent.totals.pim_c)
            : null;
      }

      const sortedMonths = [...mesListRes.parsed.rows].sort(
        (a, b) => Number(a.code) - Number(b.code),
      );
      for (const mRow of sortedMonths) {
        if (!budget.canSpend(1)) {
          warnings.push({
            code: "PARTIAL_RESULT",
            message: `Presupuesto de tiempo/peticiones alcanzado en ${yr}-${mRow.code.padStart(2, "0")}.`,
          });
          break;
        }
        const mNum = Number(mRow.code);
        const period = `${yr}-${String(mNum).padStart(2, "0")}`;
        const mBuilt = buildNavegarQuery({
          year: yr,
          source,
          scope,
          entity: resolvedEntity,
          by: byKey,
          filters: input.filters,
          extraParams: { "23": mRow.code },
          catalog,
          cpage: 1,
          psize: MAX_PSIZE,
        });
        budget.spend(1);
        const mRes = await transport.fetchParsedPage(mBuilt.url, {
          year: yr,
          source,
          portalUrl: mBuilt.portal_url,
          noCache: input.noCache,
          expectedAsOf: mesListRes.parsed.as_of,
        });
        lastRes = mRes;
        lastPortalUrl = mBuilt.portal_url;
        sourceHashes.push(mRes.body_sha256);

        for (const r of mRes.parsed.rows) {
          const cleanLbl = stripCodePrefix(r.label, r.code);
          const set = labelsByCode.get(r.code) ?? new Set<string>();
          set.add(cleanLbl);
          labelsByCode.set(r.code, set);
          tidyRows.push(
            toTidyRow(r, {
              year: yr,
              period,
              mes: mNum,
              asOf: mRes.parsed.as_of,
              entity: resolvedEntity,
              dim: byKey,
              pimAnual: pimAnualStr,
            }),
          );
        }
      }
      coveredYears.push(yr);
    }
  }

  if (!lastRes || tidyRows.length === 0) {
    throw new AmigableError({
      code: "EMPTY_RESULT",
      message: `La serie ${from}-${to} por "${byKey}" no devolvió filas.`,
      exitCode: 3,
    });
  }

  if (absentYears.length > 0) {
    warnings.push({
      code: "ENTITY_ABSENT_YEARS",
      message: `Sin registro presupuestal en MEF para los años: ${absentYears.join(", ")} (omitidos del panel en lugar de rellenar con 0).`,
      details: { absent_years: absentYears },
    });
  }

  const labelChanges: Array<{ code: string; labels: string[] }> = [];
  for (const [code, set] of labelsByCode) {
    if (set.size > 1) {
      labelChanges.push({ code, labels: [...set] });
    }
  }
  if (labelChanges.length > 0) {
    warnings.push({
      code: "LABEL_CHANGED",
      message: `${labelChanges.length} código(s) cambiaron de denominación entre ${from} y ${to} (ej. "${labelChanges[0]?.code}": ${labelChanges[0]?.labels.join(" -> ")}). Agrupa siempre por \`code\`, no por \`label\`.`,
      details: { changes: labelChanges.slice(0, 10) },
    });
  }

  const actualFrom = coveredYears[0] ?? startYear;
  const actualTo = coveredYears[coveredYears.length - 1] ?? startYear;
  const hasPendingYears = pendingYears.length > 0;
  const nextCursor = hasPendingYears
    ? encodeCursor({
        v: 1,
        qh,
        as_of: lastRes.parsed.as_of,
        off: (pendingYears[0] ?? to) - from,
        lim: span,
      })
    : null;

  if (hasPendingYears) {
    warnings.push({
      code: "PARTIAL_RESULT",
      message: `Serie truncada por presupuesto de tiempo/peticiones: cubiertos ${actualFrom}-${actualTo} de ${from}-${to}; años pendientes: ${pendingYears.join(", ")}. Continúa con cursor="${nextCursor}" o divide el rango.`,
      details: {
        covered: [actualFrom, actualTo],
        pending_years: pendingYears,
        next_cursor: nextCursor,
      },
    });
  }

  if (
    to === DEFAULT_YEAR &&
    actualTo === DEFAULT_YEAR &&
    from < to &&
    freq === "anual"
  ) {
    warnings.push({
      code: "YTD_VS_FULL_YEAR",
      message: `${to} corresponde a ejecución parcial al corte ${lastRes.parsed.as_of}, mientras los años anteriores son ejercicios cerrados.`,
    });
  }

  const columns =
    freq === "mensual"
      ? TIDY_SERIES_MONTHLY_COLUMNS
      : byKey === "meta"
        ? TIDY_META_COLUMNS
        : byKey === "municipalidad"
          ? TIDY_MUNI_COLUMNS
          : TIDY_1D_COLUMNS;
  const shouldExport = input.output === "resource" || tidyRows.length > 200;
  let exportDesc: ExportDescriptor | undefined;
  if (shouldExport) {
    exportDesc = saveCsvExport({
      queryHash: `${qh}:from=${actualFrom}:to=${actualTo}`,
      asOf: lastRes.parsed.as_of,
      formatTag: `series_${freq}_${byKey}`,
      columns,
      rows: tidyRows as unknown as Array<Record<string, unknown>>,
      sourceSha256s: sourceHashes,
    });
  }

  return {
    ok: true,
    schemaVersion: "1",
    command: "budget.series",
    query: {
      entity: resolvedEntity?.id ?? null,
      from,
      to,
      actual_from: actualFrom,
      actual_to: actualTo,
      freq,
      source,
      scope,
      by: byKey,
      filters: input.filters ?? {},
      format: "rows",
      output: shouldExport ? "resource" : "inline",
    },
    entity: resolvedEntity,
    summary: null,
    rows: [],
    data: {
      freq,
      from,
      to,
      actual_from: actualFrom,
      actual_to: actualTo,
      by: byKey,
      format: "rows",
      tidy_rows: shouldExport ? tidyRows.slice(0, 10) : tidyRows,
      label_changes: labelChanges,
      absent_years: absentYears,
      pending_years: pendingYears,
      ...(exportDesc ? { export: exportDesc } : {}),
    },
    page: {
      total: tidyRows.length,
      returned: shouldExport ? Math.min(10, tidyRows.length) : tidyRows.length,
      truncated: hasPendingYears || shouldExport,
      rest: null,
      ...(nextCursor ? { next_cursor: nextCursor } : {}),
    },
    warnings,
    provenance: makeProvenance(
      lastRes,
      lastPortalUrl,
      "calculo_derivado",
      source,
    ),
    nextSteps: nextCursor
      ? [
          {
            why: `Continuar con los años pendientes (${pendingYears.join(", ")})`,
            mcp: {
              tool: "query_series",
              arguments: {
                ...(resolvedEntity ? { entity: resolvedEntity.id } : {}),
                from,
                to,
                freq,
                by: byKey,
                cursor: nextCursor,
              },
            },
          },
        ]
      : [],
  };
}

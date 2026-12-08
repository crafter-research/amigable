import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writeEvidenceArtifact } from "./cache.ts";
import { PACKAGE_ROOT, loadCatalog } from "./catalog.ts";
import {
  DEFAULT_YEAR,
  DIMENSIONS,
  MAX_PAGES_PER_CALL,
  MAX_PSIZE,
  MAX_SUPPORTED_YEAR,
  MIN_SUPPORTED_YEAR,
  REGLAS_VERSION,
  parseDimensionKey,
  parseSortSpec,
  scopeToAp,
  validateYear,
} from "./dimensions.ts";
import { AmigableError, type NextStep } from "./errors.ts";
import {
  canonicalQueryHash,
  decodeAndValidateCursor,
  encodeCursor,
  saveCsvExport,
} from "./export-store.ts";
import {
  TIDY_1D_COLUMNS,
  TIDY_META_COLUMNS,
  TIDY_MUNI_COLUMNS,
  toTidyRow,
} from "./panel.ts";
import { formatCentavos } from "./parse.ts";
import {
  buildFilterParams,
  buildNavegarQuery,
  pathsForSource,
  serializeCanonicalParams,
  validateAndBuildRawQuery,
} from "./query.ts";
import { resolveEntityOrThrow, searchEntities } from "./resolver.ts";
import {
  buildSummaryMetrics,
  calcPct,
  computeExactRest,
  enrichRow,
  sumRawRows,
} from "./rules.ts";
import { type SsiProjectFicha, fetchSsiProjectFicha } from "./ssi.ts";
import {
  type FetchPageResult,
  type MefTransport,
  defaultTransport,
} from "./transport.ts";
import type {
  AmigableEnvelope,
  CatalogSnapshot,
  CompareMonthPoint,
  CompareSummary,
  DimensionKey,
  EnrichedBudgetRow,
  PageInfo,
  QueryFilters,
  QueryProvenance,
  RawBudgetRow,
  ResolvedEntity,
  ScopeKind,
  SourceFeed,
  SummaryMetrics,
  WarningItem,
} from "./types.ts";

const DISCLAIMER =
  "Proyecto independiente y no oficial de Crafter Research. Cifras consultadas en vivo desde MEF Consulta Amigable (SIAF); no sustituyen reportes oficiales del MEF.";

export const METHODOLOGY_DOCS = [
  "ejecucion",
  "trampas",
  "reglas",
  "dimensiones",
] as const;
export type MethodologyId = (typeof METHODOLOGY_DOCS)[number];

export function getMethodologyDoc(id?: string): {
  id: string;
  available: readonly string[];
  markdown: string;
} {
  const chosen = (id?.trim().toLowerCase() || "ejecucion") as MethodologyId;
  if (!METHODOLOGY_DOCS.includes(chosen)) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `Documento metodológico desconocido: "${id}". Disponibles: ${METHODOLOGY_DOCS.join(", ")}.`,
      exitCode: 2,
      details: { available: METHODOLOGY_DOCS },
    });
  }
  const filePath = join(PACKAGE_ROOT, "methodology", `${chosen}.md`);
  if (!existsSync(filePath)) {
    throw new AmigableError({
      code: "INTERNAL_ERROR",
      message: `Archivo metodológico no encontrado: ${filePath}`,
      exitCode: 1,
    });
  }
  return {
    id: chosen,
    available: METHODOLOGY_DOCS,
    markdown: readFileSync(filePath, "utf8"),
  };
}

export function makeProvenance(
  res: FetchPageResult,
  portalUrl: string,
  label: "replica_oficial" | "calculo_derivado" = "replica_oficial",
  sourceFeed: SourceFeed = "diario",
): QueryProvenance {
  const { pageLabel } = pathsForSource(sourceFeed);
  return {
    source: "MEF Consulta Amigable (SIAF)",
    source_feed: sourceFeed,
    moneda: "PEN_nominal",
    label,
    unofficial: true,
    aviso: DISCLAIMER,
    as_of: res.parsed.as_of,
    fetched_at: res.fetched_at,
    url: res.url,
    portal_url: portalUrl,
    page: pageLabel,
    body_sha256: res.body_sha256,
    cache: res.cache,
    reglas_version: REGLAS_VERSION,
    citation: `MEF Consulta Amigable (${sourceFeed}, SIAF), corte al ${res.parsed.as_of}. Fuente (no oficial vía amigable): ${portalUrl}`,
  };
}

export function assertSameCutoff(
  asOfA: string,
  asOfB: string,
  context: string,
): void {
  if (asOfA !== asOfB) {
    throw new AmigableError({
      code: "MIXED_CUTOFF",
      message: `Corte inconsistente (${context}): ${asOfA} vs ${asOfB}. No se combinan cifras de distintos días de corte.`,
      exitCode: 5,
      retryable: true,
      details: { as_of_a: asOfA, as_of_b: asOfB, context },
    });
  }
}

export async function fetchParentTotals(
  transport: MefTransport,
  opts: {
    year: number;
    source?: SourceFeed;
    scope: ScopeKind;
    entity: ResolvedEntity | null;
    filters?: QueryFilters;
    catalog?: CatalogSnapshot | null;
    noCache?: boolean;
    expectedAsOf?: string;
  },
): Promise<{
  totals: {
    pia_c: number | null;
    pim_c: number | null;
    certificacion_c: number;
    comp_anual_c: number;
    comp_mensual_c: number;
    devengado_c: number;
    girado_c: number;
  };
  pageRes: FetchPageResult;
  portalUrl: string;
}> {
  const source: SourceFeed = opts.source ?? "diario";
  const hasFilters = Boolean(
    opts.filters && Object.values(opts.filters).some(Boolean),
  );
  if (!opts.entity && !hasFilters) {
    const built = buildNavegarQuery({
      year: opts.year,
      source,
      scope: opts.scope,
      cpage: 1,
      psize: 10,
    });
    const pageRes = await transport.fetchParsedPage(built.url, {
      year: opts.year,
      source,
      portalUrl: built.portal_url,
      noCache: opts.noCache,
      expectedAsOf: opts.expectedAsOf,
    });
    const row = pageRes.parsed.rows[0];
    if (!row) {
      throw new AmigableError({
        code: "EMPTY_RESULT",
        message: `El portal MEF no devolvió fila TOTAL para el año ${opts.year}.`,
        exitCode: 3,
      });
    }
    return {
      totals: {
        pia_c: row.pia_c,
        pim_c: row.pim_c,
        certificacion_c: row.certificacion_c,
        comp_anual_c: row.comp_anual_c,
        comp_mensual_c: row.comp_mensual_c,
        devengado_c: row.devengado_c,
        girado_c: row.girado_c,
      },
      pageRes,
      portalUrl: built.portal_url,
    };
  }

  // Choose the first low-cardinality summary dimension (with non-null PIA/PIM)
  // that is NOT already fixed by entity params or filters (avoids duplicate keys like 14=1&14=).
  const fixedCodes = new Set<string>([
    ...Object.keys(opts.entity?.params ?? {}),
    ...Object.keys(buildFilterParams(opts.filters, opts.catalog)),
  ]);
  const summaryCandidates: DimensionKey[] = [
    "generica",
    "fuente",
    "rubro",
    "funcion",
    "categoria",
  ];
  const summaryBy = summaryCandidates.find(
    (dimKey) => !fixedCodes.has(DIMENSIONS[dimKey].mefCode),
  );
  if (!summaryBy) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message:
        "Todos los ejes de resumen (generica, fuente, rubro, funcion, categoria) ya están filtrados simultáneamente; quita al menos un filtro para calcular totales padre.",
      exitCode: 2,
      details: { fixed_codes: [...fixedCodes] },
    });
  }
  const built = buildNavegarQuery({
    year: opts.year,
    source,
    scope: opts.scope,
    entity: opts.entity,
    by: summaryBy,
    filters: opts.filters,
    catalog: opts.catalog,
    cpage: 1,
    psize: 100,
  });
  const pageRes = await transport.fetchParsedPage(built.url, {
    year: opts.year,
    source,
    portalUrl: built.portal_url,
    noCache: opts.noCache,
    expectedAsOf: opts.expectedAsOf,
  });
  if (pageRes.parsed.rows.length < pageRes.parsed.total_records) {
    throw new AmigableError({
      code: "INCOMPLETE_PAGINATION",
      message: `El resumen padre (${summaryBy}) devolvió ${pageRes.parsed.rows.length} de ${pageRes.parsed.total_records} filas; no se puede sumar un subtotal incompleto.`,
      exitCode: 5,
      details: {
        summary_by: summaryBy,
        returned: pageRes.parsed.rows.length,
        total_records: pageRes.parsed.total_records,
      },
    });
  }
  return {
    totals: sumRawRows(pageRes.parsed.rows),
    pageRes,
    portalUrl: built.portal_url,
  };
}

export interface QueryBudgetInput {
  entity?: string;
  year?: number;
  source?: SourceFeed;
  by?: string;
  filters?: QueryFilters;
  scope?: ScopeKind;
  sort?: string;
  top?: number | "all";
  cursor?: string;
  format?: "full" | "rows";
  output?: "inline" | "resource";
  minPim?: number;
  avanceMax?: number;
  compareYear?: number;
  noCache?: boolean;
  evidenceDir?: string;
  onProgress?: (msg: string) => void;
  transport?: MefTransport;
}

export async function queryBudget(
  input: QueryBudgetInput,
): Promise<AmigableEnvelope> {
  const transport = input.transport ?? defaultTransport;
  const year = input.year ?? DEFAULT_YEAR;
  const source: SourceFeed = input.source ?? "diario";
  validateYear(year);
  if (input.compareYear !== undefined) {
    validateYear(input.compareYear);
  }

  const scope: ScopeKind = input.scope ?? "todo";
  const wantAll = input.top === "all";
  const requestedNumericTop: number | undefined =
    typeof input.top === "number" ? input.top : undefined;
  const topNum: number = wantAll
    ? MAX_PSIZE * MAX_PAGES_PER_CALL
    : (requestedNumericTop ?? 20);
  if (
    !wantAll &&
    (!Number.isInteger(topNum) || topNum < 1 || topNum > MAX_PSIZE)
  ) {
    throw new AmigableError({
      code: "PAGE_CAP",
      message: `--top debe estar entre 1 y ${MAX_PSIZE} o "all" (recibido ${String(input.top)}).`,
      exitCode: 2,
      details: { top: input.top, max: MAX_PSIZE },
    });
  }

  const rawEntity =
    input.entity?.trim() || process.env.AMIGABLE_ENTITY?.trim() || undefined;
  const catalog = loadCatalog(year, transport);
  const resolvedEntity = rawEntity
    ? resolveEntityOrThrow(catalog, rawEntity)
    : null;

  const byKey: DimensionKey | null = input.by
    ? parseDimensionKey(input.by)
    : resolvedEntity
      ? "generica"
      : "nivel";
  const hasNullPimDimension =
    byKey === "mes" ||
    byKey === "trimestre" ||
    Boolean(input.filters?.trimestre);
  const sortSpec = input.sort
    ? parseSortSpec(input.sort)
    : hasNullPimDimension
      ? { field: "devengado" as const, order: "desc" as const }
      : { field: "pim" as const, order: "desc" as const };

  const formatMode: "full" | "rows" = input.format ?? "full";
  const outputMode: "inline" | "resource" = input.output ?? "inline";
  const resolvedFilterParams = buildFilterParams(input.filters, catalog);
  const qh = canonicalQueryHash({
    op: "budget_get",
    entity: resolvedEntity?.id ?? null,
    year,
    source,
    scope,
    by: byKey,
    filters: resolvedFilterParams,
    sort: `${sortSpec.order === "desc" ? "-" : "+"}${sortSpec.field}`,
    format: formatMode,
    minPim: input.minPim ?? null,
    avanceMax: input.avanceMax ?? null,
  });

  const decodedCursor = input.cursor
    ? decodeAndValidateCursor(input.cursor, qh, requestedNumericTop)
    : null;
  const offset = decodedCursor?.off ?? 0;
  const pageLim = decodedCursor?.lim ?? topNum;

  const forceFresh = Boolean(input.noCache || input.evidenceDir);

  // If client-side filtering, sort="saldo", top="all", or cursor pagination beyond page 1 is requested,
  // use MAX_PSIZE rows per page to retrieve full slices cleanly.
  const needsLargerWindow =
    wantAll ||
    offset + pageLim > 50 ||
    sortSpec.field === "saldo" ||
    input.minPim !== undefined ||
    input.avanceMax !== undefined;
  const psize = needsLargerWindow
    ? MAX_PSIZE
    : Math.min(Math.max(pageLim, 50), MAX_PSIZE);

  // On mes/trimestre, keep chronological order (no server `of`) unless caller explicitly passed `--sort`.
  const serverSortField =
    !input.sort && (byKey === "mes" || byKey === "trimestre")
      ? undefined
      : sortSpec.field === "saldo"
        ? "pim"
        : sortSpec.field;

  const built = buildNavegarQuery({
    year,
    source,
    scope,
    entity: resolvedEntity,
    by: byKey,
    filters: input.filters,
    catalog,
    sortField: serverSortField,
    sortOrder: sortSpec.order,
    cpage: 1,
    psize,
  });

  const executeOnce = async (bypassCache: boolean) => {
    const warnings: WarningItem[] = [];
    if (resolvedEntity?.historical) {
      const range = resolvedEntity.active_years
        ? `${resolvedEntity.active_years[0]}-${resolvedEntity.active_years[1]}`
        : "años anteriores";
      const repl = resolvedEntity.replaced_by
        ? ` Reemplazada por ${resolvedEntity.replaced_by.id}: ${resolvedEntity.replaced_by.note}`
        : "";
      warnings.push({
        code: "HISTORICAL_ENTITY",
        message: `${resolvedEntity.nombre} (${resolvedEntity.id}) es una entidad histórica (activa en MEF ${range}).${repl}`,
        details: {
          id: resolvedEntity.id,
          active_years: resolvedEntity.active_years ?? null,
          replaced_by: resolvedEntity.replaced_by ?? null,
        },
      });
    }
    let mainRes: FetchPageResult;
    try {
      mainRes = await transport.fetchParsedPage(built.url, {
        year,
        source,
        portalUrl: built.portal_url,
        noCache: bypassCache,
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
          message: `El corte SIAF cambió desde que se emitió el cursor (esperado ${decodedCursor.as_of}). Reinicia la consulta sin cursor.`,
          exitCode: 5,
          details: { expected_as_of: decodedCursor.as_of },
        });
      }
      throw err;
    }
    // Fail-closed guard: if MEF silently falls back to a prior fiscal year for a not-yet-live year
    const asOfYear = Number(mainRes.parsed.as_of.slice(0, 4));
    if (Number.isFinite(asOfYear) && asOfYear < year) {
      throw new AmigableError({
        code: "UNSUPPORTED_YEAR",
        message: `El año fiscal ${year} aún no está publicado en MEF Consulta Amigable (el portal respondió con corte ${mainRes.parsed.as_of}).`,
        exitCode: 2,
        details: { requested_year: year, portal_as_of: mainRes.parsed.as_of },
      });
    }
    if (mainRes.parsed.warnings?.length) {
      warnings.push(...mainRes.parsed.warnings);
    }

    if (mainRes.parsed.rows.length === 0) {
      throw new AmigableError({
        code: "EMPTY_RESULT",
        message: `La consulta devolvió 0 filas para ${resolvedEntity ? resolvedEntity.nombre : "Total Nacional"} (${year}, by=${byKey}).`,
        exitCode: 3,
        details: {
          url: built.url,
          portal_url: built.portal_url,
          as_of: mainRes.parsed.as_of,
        },
      });
    }

    let rawRows = [...mainRes.parsed.rows];
    const totalFromServer = mainRes.parsed.total_records;
    const needsFullUniverse =
      wantAll ||
      offset + pageLim > rawRows.length ||
      sortSpec.field === "saldo" ||
      input.minPim !== undefined ||
      input.avanceMax !== undefined;

    // For global client-side ranking (`--sort saldo` / `project alerts`) or client filters,
    // paginate with the SAME as_of across all pages up to MAX_PAGES_PER_CALL (5 pages = 5,000 rows).
    // If more rows remain beyond the cap, fail loudly instead of silently ranking a partial slice!
    if (needsFullUniverse && rawRows.length < totalFromServer) {
      const actualPageSize = Math.max(1, mainRes.parsed.rows.length);
      const totalPagesNeeded = Math.ceil(totalFromServer / actualPageSize);
      if (totalPagesNeeded > MAX_PAGES_PER_CALL) {
        throw new AmigableError({
          code: "PAGE_CAP",
          message: `El ordenamiento global por "${sortSpec.field}" / filtros cliente requiere ${totalPagesNeeded} páginas (${totalFromServer} filas), superando el límite de ${MAX_PAGES_PER_CALL} páginas (${MAX_PAGES_PER_CALL * MAX_PSIZE} filas). Filtra por categoría/función o usa --sort pim.`,
          exitCode: 2,
          details: {
            total_records: totalFromServer,
            pages_needed: totalPagesNeeded,
            max_pages: MAX_PAGES_PER_CALL,
          },
          nextSteps: [
            {
              why: "Ordenar en el servidor por PIM descendente (1 sola página)",
              cli: `amigable budget get${resolvedEntity ? ` --entity ${resolvedEntity.id}` : ""} --year ${year} --by ${byKey} --sort -pim --top ${wantAll ? 50 : pageLim}`,
            },
          ],
        });
      }
      const seenCodes = new Set(rawRows.map((r) => r.code));
      for (let pg = 2; pg <= totalPagesNeeded; pg++) {
        input.onProgress?.(
          `Descargando página ${pg}/${totalPagesNeeded} (${rawRows.length}/${totalFromServer} filas)...`,
        );
        const nextBuilt = buildNavegarQuery({
          year,
          source,
          scope,
          entity: resolvedEntity,
          by: byKey,
          filters: input.filters,
          catalog,
          sortField: serverSortField,
          sortOrder: sortSpec.order,
          cpage: pg,
          psize,
        });
        const nextRes = await transport.fetchParsedPage(nextBuilt.url, {
          year,
          source,
          portalUrl: nextBuilt.portal_url,
          noCache: bypassCache,
          expectedAsOf: mainRes.parsed.as_of,
        });
        assertSameCutoff(
          mainRes.parsed.as_of,
          nextRes.parsed.as_of,
          `pagination_page_${pg}`,
        );
        for (const row of nextRes.parsed.rows) {
          if (!seenCodes.has(row.code)) {
            seenCodes.add(row.code);
            rawRows.push(row);
          }
        }
      }
      if (rawRows.length < totalFromServer) {
        throw new AmigableError({
          code: "INCOMPLETE_PAGINATION",
          message: `Se recolectaron ${rawRows.length} filas únicas tras paginar ${totalPagesNeeded} páginas, pero el portal declaró ${totalFromServer}.`,
          exitCode: 5,
          details: { collected: rawRows.length, declared: totalFromServer },
        });
      }
    }

    const isServerTruncated = rawRows.length < totalFromServer;
    // Preserve full server universe before applying client-side filters (`minPim`/`avanceMax`)
    // so summary & exact rest come directly from all rows whenever `!isServerTruncated`.
    const allServerRows = rawRows;

    // Client-side filters (when requested)
    if (input.minPim !== undefined) {
      const minC = Math.round(input.minPim * 100);
      rawRows = rawRows.filter((r) => (r.pim_c ?? 0) >= minC);
    }
    if (input.avanceMax !== undefined) {
      const maxAv = input.avanceMax;
      rawRows = rawRows.filter((r) => {
        const av = calcPct(r.devengado_c, r.pim_c);
        return av !== null && av <= maxAv;
      });
    }

    // Client-side sort for `saldo` (PIM - Devengado)
    if (sortSpec.field === "saldo") {
      rawRows.sort((a, b) => {
        const sa = (a.pim_c ?? 0) - a.devengado_c;
        const sb = (b.pim_c ?? 0) - b.devengado_c;
        return sortSpec.order === "asc" ? sa - sb : sb - sa;
      });
    }

    const totalCandidateCount =
      input.minPim !== undefined || input.avanceMax !== undefined
        ? rawRows.length
        : Math.max(totalFromServer, rawRows.length);
    const slicedRaw = wantAll
      ? rawRows
      : rawRows.slice(offset, offset + pageLim);
    const isTruncated =
      isServerTruncated || offset + slicedRaw.length < rawRows.length;
    const nextCursor =
      !wantAll && offset + slicedRaw.length < totalCandidateCount
        ? encodeCursor({
            v: 1,
            qh,
            as_of: mainRes.parsed.as_of,
            off: offset + slicedRaw.length,
            lim: pageLim,
          })
        : null;

    // Obtain authoritative parent totals:
    // - Whenever we already have the complete server universe (`!isServerTruncated`) and the
    //   breakdown includes PIA/PIM (`!piaPimNull`), sum `allServerRows` directly (exact to the centavo,
    //   zero extra HTTP hop, immune to filter/breakdown parent drift).
    // - Only fetch `fetchParentTotals` when server truncated rows or the breakdown omits PIA/PIM (mes/trimestre).
    let parentTotals: {
      pia_c: number | null;
      pim_c: number | null;
      certificacion_c: number;
      comp_anual_c: number;
      comp_mensual_c: number;
      devengado_c: number;
      girado_c: number;
    };

    const needsParentFetch = isServerTruncated || DIMENSIONS[byKey].piaPimNull;

    if (needsParentFetch) {
      const parent = await fetchParentTotals(transport, {
        year,
        source,
        scope,
        entity: resolvedEntity,
        filters: input.filters,
        catalog,
        noCache: bypassCache,
        expectedAsOf: mainRes.parsed.as_of,
      });
      assertSameCutoff(
        mainRes.parsed.as_of,
        parent.pageRes.parsed.as_of,
        "parent_summary",
      );
      parentTotals = parent.totals;

      // Verify monthly sum parity against annual devengado when `by === "mes"` and all months returned
      if (
        byKey === "mes" &&
        !isServerTruncated &&
        input.minPim === undefined &&
        input.avanceMax === undefined
      ) {
        const mesSum = sumRawRows(allServerRows);
        if (Math.abs(mesSum.devengado_c - parentTotals.devengado_c) >= 100) {
          warnings.push({
            code: "TOTAL_MISMATCH",
            message: `Suma mensual de devengado (${formatCentavos(mesSum.devengado_c)}) difiere del devengado anual (${formatCentavos(parentTotals.devengado_c)}).`,
          });
        }
      }
    } else {
      parentTotals = sumRawRows(allServerRows);
    }

    const summary: SummaryMetrics = buildSummaryMetrics(parentTotals);
    if (summary.secuencia_invertida) {
      warnings.push({
        code: "SECUENCIA_INVERTIDA",
        message:
          "El resumen presenta al menos una fase presupuestal con saldo negativo (rebajas o anulaciones). No se recorta a cero y cuello se deja en null.",
      });
    }

    const enrichedRows: EnrichedBudgetRow[] = slicedRaw.map((r) =>
      enrichRow(r, {
        by: byKey,
        totalPimC: parentTotals.pim_c,
        entityAvgAvancePct: summary.avance_pct,
        warnings,
      }),
    );

    if (enrichedRows.some((r) => r.alertas.includes("SECUENCIA_INVERTIDA"))) {
      if (!warnings.some((w) => w.code === "SECUENCIA_INVERTIDA")) {
        warnings.push({
          code: "SECUENCIA_INVERTIDA",
          message:
            "Una o más filas presentan secuencia invertida entre fases (saldo negativo sin recortar a cero).",
        });
      }
    }

    // Exact `page.rest` when truncated (only when no client filter altered the universe)
    let pageInfo: PageInfo;
    if (
      isTruncated &&
      input.minPim === undefined &&
      input.avanceMax === undefined &&
      !DIMENSIONS[byKey].piaPimNull
    ) {
      const shownSum = sumRawRows(slicedRaw);
      if (
        !summary.secuencia_invertida &&
        ((parentTotals.pim_c !== null &&
          shownSum.pim_c !== null &&
          parentTotals.pim_c + 100 < shownSum.pim_c) ||
          parentTotals.devengado_c + 100 < shownSum.devengado_c)
      ) {
        throw new AmigableError({
          code: "TOTAL_MISMATCH",
          message: `Inconsistencia en totales: el total padre (PIM ${parentTotals.pim_c !== null ? formatCentavos(parentTotals.pim_c) : "null"}, devengado ${formatCentavos(parentTotals.devengado_c)}) es menor que la suma de las filas mostradas (PIM ${shownSum.pim_c !== null ? formatCentavos(shownSum.pim_c) : "null"}, devengado ${formatCentavos(shownSum.devengado_c)}). Se aborta para no devolver un resto negativo.`,
          exitCode: 5,
          details: {
            parent_pim_c: parentTotals.pim_c,
            shown_pim_c: shownSum.pim_c,
            parent_devengado_c: parentTotals.devengado_c,
            shown_devengado_c: shownSum.devengado_c,
          },
        });
      }
      pageInfo = {
        total: totalCandidateCount,
        returned: enrichedRows.length,
        truncated: true,
        rest:
          offset === 0
            ? computeExactRest(parentTotals, slicedRaw, totalCandidateCount)
            : null,
        ...(nextCursor ? { next_cursor: nextCursor } : {}),
      };
    } else {
      pageInfo = {
        total: totalCandidateCount,
        returned: enrichedRows.length,
        truncated: isTruncated,
        rest: null,
        ...(nextCursor ? { next_cursor: nextCursor } : {}),
        ...(isTruncated
          ? {
              rest_reason:
                "Filtro cliente activo o dimensión temporal sin PIM; no se agrega resto.",
            }
          : {}),
      };
    }

    // Optional inter-annual monthly comparison (`--compare-year`)
    let compare: CompareSummary | null = null;
    if (input.compareYear !== undefined) {
      if (
        year === DEFAULT_YEAR &&
        input.compareYear < year &&
        byKey !== "mes"
      ) {
        warnings.push({
          code: "YTD_VS_FULL_YEAR",
          message: `Comparar ${year} (al corte ${mainRes.parsed.as_of}) contra ${input.compareYear} (año cerrado) compara avance parcial contra 12 meses. Usa --by mes --compare-year ${input.compareYear} para ritmo equivalente.`,
        });
      }

      if (byKey === "mes") {
        const cmpBuilt = buildNavegarQuery({
          year: input.compareYear,
          source,
          scope,
          entity: resolvedEntity,
          by: "mes",
          filters: input.filters,
          catalog,
          cpage: 1,
          psize: 20,
        });
        const cmpMesRes = await transport.fetchParsedPage(cmpBuilt.url, {
          year: input.compareYear,
          source,
          portalUrl: cmpBuilt.portal_url,
          noCache: bypassCache,
        });
        const cmpParent = await fetchParentTotals(transport, {
          year: input.compareYear,
          source,
          scope,
          entity: resolvedEntity,
          filters: input.filters,
          catalog,
          noCache: bypassCache,
          expectedAsOf: cmpMesRes.parsed.as_of,
        });
        assertSameCutoff(
          cmpMesRes.parsed.as_of,
          cmpParent.pageRes.parsed.as_of,
          `compare_year_${input.compareYear}`,
        );

        const cmpMap = new Map<number, RawBudgetRow>();
        for (const r of cmpMesRes.parsed.rows) {
          cmpMap.set(Number(r.code), r);
        }

        const sortedCur = [...mainRes.parsed.rows].sort(
          (a, b) => Number(a.code) - Number(b.code),
        );
        let curAcc = 0;
        let cmpAcc = 0;
        const months: CompareMonthPoint[] = [];
        for (const cr of sortedCur) {
          const mNum = Number(cr.code);
          curAcc += cr.devengado_c;
          const cmpRow = cmpMap.get(mNum);
          if (cmpRow) cmpAcc += cmpRow.devengado_c;
          const curAv = calcPct(curAcc, parentTotals.pim_c);
          const cmpAv = cmpRow ? calcPct(cmpAcc, cmpParent.totals.pim_c) : null;
          months.push({
            mes: mNum,
            label: cr.label,
            current_devengado: formatCentavos(cr.devengado_c),
            current_acumulado: formatCentavos(curAcc),
            current_avance_pct: curAv,
            compare_devengado: cmpRow
              ? formatCentavos(cmpRow.devengado_c)
              : null,
            compare_acumulado: cmpRow ? formatCentavos(cmpAcc) : null,
            compare_avance_pct: cmpAv,
            brecha_pp:
              curAv !== null && cmpAv !== null
                ? Math.round((curAv - cmpAv) * 10) / 10
                : null,
          });
        }

        compare = {
          compare_year: input.compareYear,
          compare_as_of: cmpMesRes.parsed.as_of,
          compare_pim:
            cmpParent.totals.pim_c !== null
              ? formatCentavos(cmpParent.totals.pim_c)
              : null,
          current_pim:
            parentTotals.pim_c !== null
              ? formatCentavos(parentTotals.pim_c)
              : null,
          months,
        };
      }
    }

    const nextSteps: NextStep[] = [];
    if (resolvedEntity) {
      if (byKey !== "proyecto") {
        nextSteps.push({
          why: "Ver proyectos de inversión con mayor saldo por devengar y alertas",
          cli: `amigable project alerts --entity ${resolvedEntity.id} --year ${year}`,
          mcp: {
            tool: "project_alerts",
            arguments: { entity: resolvedEntity.id, year },
          },
        });
      }
      if (byKey !== "mes") {
        nextSteps.push({
          why: "Ver curva mensual de devengado y comparar ritmo contra el año anterior",
          cli: `amigable budget get --entity ${resolvedEntity.id} --year ${year} --by mes --compare-year ${Math.max(MIN_SUPPORTED_YEAR, year - 1)}`,
          mcp: {
            tool: "query_budget",
            arguments: {
              entity: resolvedEntity.id,
              year,
              by: "mes",
              compareYear: Math.max(MIN_SUPPORTED_YEAR, year - 1),
            },
          },
        });
      }
    } else {
      nextSteps.push({
        why: "Buscar una entidad específica (ministerio, GORE, municipalidad o ejecutora)",
        cli: 'amigable entity search "minsa"',
        mcp: { tool: "search_entity", arguments: { query: "minsa" } },
      });
    }

    const envelope: AmigableEnvelope = {
      ok: true,
      schemaVersion: "1",
      command: "budget.get",
      query: {
        entity: resolvedEntity?.id ?? null,
        year,
        by: byKey,
        scope,
        ap: scopeToAp(scope),
        filters: input.filters ?? {},
        sort: `${sortSpec.order === "desc" ? "-" : "+"}${sortSpec.field}`,
        top: wantAll ? "all" : pageLim,
        ...(offset > 0 ? { offset } : {}),
        format: formatMode,
        output: outputMode,
        ...(input.minPim !== undefined ? { min_pim: input.minPim } : {}),
        ...(input.avanceMax !== undefined
          ? { avance_max: input.avanceMax }
          : {}),
        ...(input.compareYear !== undefined
          ? { compare_year: input.compareYear }
          : {}),
      },
      entity: resolvedEntity,
      summary,
      rows: enrichedRows,
      compare,
      page: pageInfo,
      warnings,
      provenance: makeProvenance(
        mainRes,
        built.portal_url,
        "calculo_derivado",
        source,
      ),
      nextSteps,
    };

    const shouldAutoResource =
      outputMode === "resource" || (wantAll && slicedRaw.length > 200);
    if (formatMode === "rows" || shouldAutoResource) {
      const tidyRows = slicedRaw.map((r) =>
        toTidyRow(r, {
          year,
          asOf: mainRes.parsed.as_of,
          entity: resolvedEntity,
          dim: byKey,
          catalog,
        }),
      );
      if (shouldAutoResource) {
        const exportDesc = saveCsvExport({
          queryHash: `${qh}:off=${offset}:lim=${wantAll ? "all" : pageLim}`,
          asOf: mainRes.parsed.as_of,
          formatTag: `budget_${byKey}_${formatMode}`,
          columns:
            byKey === "meta"
              ? TIDY_META_COLUMNS
              : byKey === "municipalidad"
                ? TIDY_MUNI_COLUMNS
                : TIDY_1D_COLUMNS,
          rows: tidyRows as unknown as Array<Record<string, unknown>>,
          sourceSha256s: [mainRes.body_sha256],
        });
        envelope.data = {
          ...(envelope.data ?? {}),
          format: formatMode,
          tidy_rows: tidyRows.slice(0, 10),
          export: exportDesc,
        };
        if (formatMode === "rows") {
          envelope.rows = [];
        }
      } else {
        envelope.data = {
          ...(envelope.data ?? {}),
          format: "rows",
          tidy_rows: tidyRows,
        };
        envelope.rows = [];
      }
    }

    if (input.evidenceDir) {
      const saved = writeEvidenceArtifact(input.evidenceDir, {
        command: "budget.get",
        url: built.url,
        portal_url: built.portal_url,
        as_of: mainRes.parsed.as_of,
        fetched_at: mainRes.fetched_at,
        body_sha256: mainRes.body_sha256,
        html: mainRes.html,
        envelope,
      });
      envelope.data = { evidence: saved };
    }

    return envelope;
  };

  try {
    return await executeOnce(forceFresh);
  } catch (err) {
    // Auto-retry ONCE on MIXED_CUTOFF by bypassing stale cache (NEVER auto-retry when a cursor pins as_of!)
    if (
      err instanceof AmigableError &&
      err.code === "MIXED_CUTOFF" &&
      !forceFresh &&
      !decodedCursor
    ) {
      return executeOnce(true);
    }
    throw err;
  }
}

export async function getAvance(input: {
  entity?: string;
  year?: number;
  source?: SourceFeed;
  noCache?: boolean;
  evidenceDir?: string;
  transport?: MefTransport;
}): Promise<
  AmigableEnvelope<{
    top_proyectos_saldo: EnrichedBudgetRow[];
    inversion_summary: SummaryMetrics | null;
  }>
> {
  const transport = input.transport ?? defaultTransport;
  const year = input.year ?? DEFAULT_YEAR;
  const source: SourceFeed = input.source ?? "diario";
  // Do not write partial evidence before both reads finish and pass cutoff parity!
  const forceFresh = Boolean(input.noCache || input.evidenceDir);
  const main = await queryBudget({
    entity: input.entity,
    year,
    source,
    by: input.entity || process.env.AMIGABLE_ENTITY ? "generica" : "nivel",
    scope: "todo",
    sort: "-pim",
    top: 20,
    noCache: forceFresh,
    transport,
  });

  let topProyectos: EnrichedBudgetRow[] = [];
  let invSummary: SummaryMetrics | null = null;
  if (main.entity) {
    try {
      const alerts = await getProjectAlerts({
        entity: main.entity.id,
        year,
        source,
        top: 5,
        noCache: forceFresh,
        transport,
      });
      assertSameCutoff(
        main.provenance.as_of,
        alerts.provenance.as_of,
        "avance_proyectos",
      );
      topProyectos = alerts.rows;
      invSummary = alerts.summary;
    } catch (err) {
      if (err instanceof AmigableError && err.code === "EMPTY_RESULT") {
        topProyectos = [];
      } else {
        throw err;
      }
    }
  }

  const combined: AmigableEnvelope<{
    top_proyectos_saldo: EnrichedBudgetRow[];
    inversion_summary: SummaryMetrics | null;
    evidence?: { html_path: string; receipt_path: string };
  }> = {
    ...main,
    command: "avance",
    data: {
      ...(main.data ?? {}),
      top_proyectos_saldo: topProyectos,
      inversion_summary: invSummary,
    },
  };

  if (input.evidenceDir) {
    const freshHtml = await transport.fetchRawHtml(
      main.provenance.url,
      main.provenance.portal_url,
    );
    const saved = writeEvidenceArtifact(input.evidenceDir, {
      command: "avance",
      url: main.provenance.url,
      portal_url: main.provenance.portal_url,
      as_of: main.provenance.as_of,
      fetched_at: main.provenance.fetched_at,
      body_sha256: freshHtml.body_sha256,
      html: freshHtml.html,
      envelope: combined,
    });
    if (combined.data) combined.data.evidence = saved;
  }

  return combined;
}

export async function getProjectAlerts(input: {
  entity: string;
  year?: number;
  source?: SourceFeed;
  filters?: QueryFilters;
  top?: number | "all";
  cursor?: string;
  format?: "full" | "rows";
  output?: "inline" | "resource";
  minPim?: number;
  avanceMax?: number;
  noCache?: boolean;
  evidenceDir?: string;
  transport?: MefTransport;
}): Promise<AmigableEnvelope> {
  const transport = input.transport ?? defaultTransport;
  const year = input.year ?? DEFAULT_YEAR;
  const source: SourceFeed = input.source ?? "diario";
  validateYear(year);
  const top: number | "all" =
    input.top === "all" ? "all" : Math.min(Math.max(input.top ?? 15, 1), 200);
  const catalog = loadCatalog(year, transport);
  const resolved = resolveEntityOrThrow(catalog, input.entity);

  const res = await queryBudget({
    entity: resolved.id,
    year,
    source,
    by: "proyecto",
    scope: "proyectos",
    filters: input.filters,
    sort: "-saldo",
    top,
    cursor: input.cursor,
    format: input.format,
    output: input.output,
    minPim: input.minPim,
    avanceMax: input.avanceMax,
    noCache: input.noCache,
    evidenceDir: input.evidenceDir,
    transport,
  });

  return {
    ...res,
    command: "project.alerts",
    nextSteps: [
      ...(res.rows[0]?.cui
        ? [
            {
              why: `Ver ficha y entidades que ejecutan el CUI ${res.rows[0].cui}`,
              cli: `amigable project get ${res.rows[0].cui} --year ${year}`,
              mcp: {
                tool: "get_project",
                arguments: { cui: res.rows[0].cui, year },
              },
            },
          ]
        : []),
      {
        why: "Ver ejecución mensual de proyectos de la entidad",
        cli: `amigable budget get --entity ${resolved.id} --year ${year} --by mes --scope proyectos`,
        mcp: {
          tool: "query_budget",
          arguments: {
            entity: resolved.id,
            year,
            by: "mes",
            scope: "proyectos",
          },
        },
      },
    ],
  };
}

export async function getProjectByCui(input: {
  cui: string;
  year?: number;
  limit?: number;
  noCache?: boolean;
  evidenceDir?: string;
  includeSsi?: boolean;
  transport?: MefTransport;
}): Promise<
  AmigableEnvelope<{
    cui: string;
    ssi_url: string;
    ssi: SsiProjectFicha | null;
    por_nivel: EnrichedBudgetRow[];
    ejecutoras: Array<{ nivel: string; row: EnrichedBudgetRow }>;
  }>
> {
  const transport = input.transport ?? defaultTransport;
  const year = input.year ?? DEFAULT_YEAR;
  validateYear(year);
  const cui = input.cui.trim();
  if (!/^\d{6,8}$/.test(cui)) {
    throw new AmigableError({
      code: "INVALID_CUI",
      message: `CUI inválido: "${input.cui}". Se esperaba código numérico de proyecto (ej. 2640680).`,
      exitCode: 2,
      details: { cui: input.cui },
    });
  }

  const ssiUrl = `https://ofi5.mef.gob.pe/ssi/Ssi/Index?codigo=${cui}&tipo=2`;
  const forceFresh = Boolean(input.noCache || input.evidenceDir);
  const includeSsi = input.includeSsi !== false;

  const ssiPromise = includeSsi
    ? fetchSsiProjectFicha(cui)
    : Promise.resolve({ ok: false as const, reason: "disabled" });

  // 1. Disaggregate by Nivel de Gobierno (E, R, M) — avoids hiding multi-entity transfers!
  const nivelBuilt = serializeCanonicalParams({ "31": cui }, "1", {
    year,
    ap: "Proyecto",
    cpage: 1,
    psize: 20,
  });
  const nivelRes = await transport.fetchParsedPage(nivelBuilt.url, {
    year,
    portalUrl: nivelBuilt.portal_url,
    noCache: forceFresh,
  });
  const ssiResult = await ssiPromise;
  const ssiFicha = ssiResult.ok ? ssiResult.ficha : null;

  if (nivelRes.parsed.rows.length === 0) {
    if (ssiFicha) {
      return {
        ok: true,
        schemaVersion: "1",
        command: "project.get",
        query: { cui, year, ap: "Proyecto" },
        entity: null,
        summary: null,
        rows: [],
        data: {
          cui,
          ssi_url: ssiUrl,
          ssi: ssiFicha,
          por_nivel: [],
          ejecutoras: [],
        },
        page: { total: 0, returned: 0, truncated: false, rest: null },
        warnings: [
          {
            code: "NO_BUDGET_IN_YEAR",
            message: `El CUI ${cui} no registra asignación presupuestal en Consulta Amigable para ${year}, pero cuenta con ficha activa en Invierte.pe SSI.`,
          },
        ],
        provenance: makeProvenance(
          nivelRes,
          nivelBuilt.portal_url,
          "calculo_derivado",
        ),
        nextSteps: [
          {
            why: "Abrir ficha de seguimiento físico/financiero en Invierte.pe SSI",
            cli: ssiUrl,
          },
        ],
      };
    }
    throw new AmigableError({
      code: "EMPTY_RESULT",
      message: `El CUI ${cui} no registra asignación presupuestal en Consulta Amigable para ${year} ni ficha en Invierte.pe SSI.`,
      exitCode: 3,
      details: { cui, year, ssi_url: ssiUrl },
    });
  }

  const warnings: WarningItem[] = [];
  if (includeSsi && !ssiResult.ok) {
    warnings.push({
      code: "SSI_UNAVAILABLE",
      message: ssiResult.reason,
    });
  }
  const totalRaw = sumRawRows(nivelRes.parsed.rows);
  const summary = buildSummaryMetrics(totalRaw);
  const porNivel = nivelRes.parsed.rows.map((r) =>
    enrichRow(r, {
      by: "nivel",
      totalPimC: totalRaw.pim_c,
      entityAvgAvancePct: summary.avance_pct,
      warnings,
    }),
  );

  // 2. Fetch concrete executing units per active level (configurable limit, default 50, max 500)
  const maxExecs = Math.min(Math.max(input.limit ?? 50, 1), 500);
  const ejecutoras: Array<{ nivel: string; row: EnrichedBudgetRow }> = [];
  let totalExecutorsDeclared = 0;
  for (const nr of nivelRes.parsed.rows) {
    const execBuilt =
      nr.code === "M"
        ? serializeCanonicalParams({ "31": cui, "1": "M", "37": "M" }, "7", {
            year,
            ap: "Proyecto",
            cpage: 1,
            psize: maxExecs,
            of: "col2",
            od: "1",
          })
        : serializeCanonicalParams({ "31": cui, "1": nr.code }, "4", {
            year,
            ap: "Proyecto",
            cpage: 1,
            psize: maxExecs,
            of: "col2",
            od: "1",
          });
    const execRes = await transport.fetchParsedPage(execBuilt.url, {
      year,
      portalUrl: execBuilt.portal_url,
      noCache: forceFresh,
      expectedAsOf: nivelRes.parsed.as_of,
    });
    assertSameCutoff(
      nivelRes.parsed.as_of,
      execRes.parsed.as_of,
      `cui_${cui}_nivel_${nr.code}`,
    );
    totalExecutorsDeclared += execRes.parsed.total_records;
    for (const er of execRes.parsed.rows) {
      if (ejecutoras.length >= maxExecs) break;
      ejecutoras.push({
        nivel: nr.code,
        row: enrichRow(er, {
          by: nr.code === "M" ? "municipalidad" : "ejecutora",
          totalPimC: totalRaw.pim_c,
          entityAvgAvancePct: summary.avance_pct,
          warnings,
        }),
      });
    }
  }

  const envelope: AmigableEnvelope<{
    cui: string;
    ssi_url: string;
    ssi: SsiProjectFicha | null;
    por_nivel: EnrichedBudgetRow[];
    ejecutoras: Array<{ nivel: string; row: EnrichedBudgetRow }>;
  }> = {
    ok: true,
    schemaVersion: "1",
    command: "project.get",
    query: { cui, year, ap: "Proyecto" },
    entity: null,
    summary,
    rows: ejecutoras.map((e) => e.row),
    data: {
      cui,
      ssi_url: ssiUrl,
      ssi: ssiFicha,
      por_nivel: porNivel,
      ejecutoras,
    },
    page: {
      total: Math.max(totalExecutorsDeclared, ejecutoras.length),
      returned: ejecutoras.length,
      truncated: totalExecutorsDeclared > ejecutoras.length,
      rest: null,
    },
    warnings,
    provenance: makeProvenance(
      nivelRes,
      nivelBuilt.portal_url,
      "calculo_derivado",
    ),
    nextSteps: [
      {
        why: "Abrir ficha de seguimiento físico/financiero en Invierte.pe SSI",
        cli: ssiUrl,
      },
    ],
  };

  if (input.evidenceDir) {
    writeEvidenceArtifact(input.evidenceDir, {
      command: "project.get",
      url: nivelBuilt.url,
      portal_url: nivelBuilt.portal_url,
      as_of: nivelRes.parsed.as_of,
      fetched_at: nivelRes.fetched_at,
      body_sha256: nivelRes.body_sha256,
      html: nivelRes.html,
      envelope,
    });
  }

  return envelope;
}

export async function queryRaw(
  rawQs: string,
  opts: {
    noCache?: boolean;
    evidenceDir?: string;
    transport?: MefTransport;
  } = {},
): Promise<AmigableEnvelope> {
  const transport = opts.transport ?? defaultTransport;
  const built = validateAndBuildRawQuery(rawQs);
  const yearParam = Number(
    new URL(built.url).searchParams.get("y") ?? String(DEFAULT_YEAR),
  );
  const res = await transport.fetchParsedPage(built.url, {
    year: yearParam,
    portalUrl: built.portal_url,
    noCache: Boolean(opts.noCache || opts.evidenceDir),
  });
  if (res.parsed.rows.length === 0) {
    throw new AmigableError({
      code: "EMPTY_RESULT",
      message: "La consulta raw devolvió 0 filas.",
      exitCode: 3,
      details: { url: built.url, as_of: res.parsed.as_of },
    });
  }
  const warnings: WarningItem[] = [
    {
      code: "RAW_QUERY",
      message:
        "Consulta raw ejecutada con validación de ancestros, ordenamiento y _uhc=yes.",
    },
  ];
  const totals = sumRawRows(res.parsed.rows);
  const summary = buildSummaryMetrics(totals);
  const rows = res.parsed.rows.map((r) =>
    enrichRow(r, {
      totalPimC: totals.pim_c,
      entityAvgAvancePct: summary.avance_pct,
      warnings,
    }),
  );
  return {
    ok: true,
    schemaVersion: "1",
    command: "query.raw",
    query: { raw: rawQs, canonical_url: built.url },
    entity: null,
    summary,
    rows,
    page: {
      total: res.parsed.total_records,
      returned: rows.length,
      truncated: rows.length < res.parsed.total_records,
      rest: null,
    },
    warnings,
    provenance: makeProvenance(res, built.portal_url, "replica_oficial"),
    nextSteps: [],
  };
}

export interface DoctorCheckResult {
  name: string;
  ok: boolean;
  detail: string;
  error_code?: string;
  exit_code?: number;
}

function doctorErr(name: string, err: unknown): DoctorCheckResult {
  if (err instanceof AmigableError) {
    return {
      name,
      ok: false,
      detail: err.message,
      error_code: err.code,
      exit_code: err.exitCode,
    };
  }
  return {
    name,
    ok: false,
    detail: err instanceof Error ? err.message : String(err),
    exit_code: 1,
  };
}

export async function runDoctor(
  opts: {
    full?: boolean;
    year?: number;
    transport?: MefTransport;
  } = {},
): Promise<{
  ok: boolean;
  exitCode: number;
  schemaVersion: "1";
  as_of: string | null;
  catalog_status: {
    year: number;
    as_of: string;
    entities: number;
    pliegos_parity_ok: boolean;
  } | null;
  checks: DoctorCheckResult[];
}> {
  const transport = opts.transport ?? defaultTransport;
  const year = opts.year ?? DEFAULT_YEAR;
  const checks: DoctorCheckResult[] = [];
  let asOf: string | null = null;
  let catalogStatus: {
    year: number;
    as_of: string;
    entities: number;
    pliegos_parity_ok: boolean;
  } | null = null;

  // 1. Catalog snapshot check
  try {
    const cat = loadCatalog(year, transport);
    catalogStatus = {
      year: cat.year,
      as_of: cat.as_of,
      entities: cat.entities.length,
      pliegos_parity_ok: cat.integrity.pliegos_parity_ok,
    };
    const ok = cat.entities.length > 2000 && cat.integrity.pliegos_parity_ok;
    checks.push({
      name: "catalog_snapshot",
      ok,
      detail: `${cat.entities.length} entidades (${cat.year}, corte ${cat.as_of}, paridad pliegos=${cat.integrity.pliegos_parity_ok})`,
      ...(!ok ? { error_code: "SCHEMA_DRIFT", exit_code: 5 } : {}),
    });
  } catch (err) {
    checks.push(doctorErr("catalog_snapshot", err));
  }

  // 2. Connectivity & cutoff check (0=&1=&y=YYYY)
  try {
    const built = buildNavegarQuery({ year, by: "nivel", cpage: 1, psize: 10 });
    const res = await transport.fetchParsedPage(built.url, {
      year,
      noCache: true,
    });
    asOf = res.parsed.as_of;
    const ok = res.parsed.rows.length === 3;
    checks.push({
      name: "connectivity_and_integrity",
      ok,
      detail: `HTTP 200, as_of=${res.parsed.as_of}, niveles=${res.parsed.rows.length}, runtime grp1==td PASS`,
      ...(!ok ? { error_code: "SCHEMA_DRIFT", exit_code: 5 } : {}),
    });
  } catch (err) {
    checks.push(doctorErr("connectivity_and_integrity", err));
  }

  if (opts.full) {
    // 3. Canary I5: of=col8&od=1 must produce monotonically non-increasing Certificación
    try {
      const sortBuilt = buildNavegarQuery({
        year,
        entity: {
          id: "E",
          kind: "nivel",
          label_mef: "E: GOBIERNO NACIONAL",
          nombre: "GOBIERNO NACIONAL",
          params: { "1": "E" },
          resolved_from: "E",
          match: "exact_id",
        },
        by: "sector",
        sortField: "certificacion",
        sortOrder: "desc",
        cpage: 1,
        psize: 15,
      });
      const sortRes = await transport.fetchParsedPage(sortBuilt.url, {
        year,
        noCache: true,
      });
      let monotonic = sortRes.parsed.rows.length > 5;
      for (let i = 1; i < sortRes.parsed.rows.length; i++) {
        const prev = sortRes.parsed.rows[i - 1];
        const curr = sortRes.parsed.rows[i];
        if (prev && curr && prev.certificacion_c < curr.certificacion_c) {
          monotonic = false;
          break;
        }
      }
      checks.push({
        name: "sort_canary_col8_certificacion",
        ok: monotonic,
        detail: monotonic
          ? `of=col8&od=1 monótono descendente (${sortRes.parsed.rows.length} sectores)`
          : "of=col8&od=1 rompió monotonía en Certificación (posible SCHEMA_DRIFT)",
        ...(!monotonic ? { error_code: "SCHEMA_DRIFT", exit_code: 5 } : {}),
      });
    } catch (err) {
      checks.push(doctorErr("sort_canary_col8_certificacion", err));
    }

    // 4. Canary: MINSA E.11.011 vs colliding 3=011 without sector, plus sum(12 meses) == anual
    try {
      const cat = loadCatalog(year, transport);
      const minsa = resolveEntityOrThrow(cat, "minsa");
      const genBuilt = buildNavegarQuery({
        year,
        entity: minsa,
        by: "generica",
        cpage: 1,
        psize: 20,
      });
      const mesBuilt = buildNavegarQuery({
        year,
        entity: minsa,
        by: "mes",
        cpage: 1,
        psize: 20,
      });
      const genRes = await transport.fetchParsedPage(genBuilt.url, {
        year,
        noCache: true,
      });
      const mesRes = await transport.fetchParsedPage(mesBuilt.url, {
        year,
        noCache: true,
        expectedAsOf: genRes.parsed.as_of,
      });
      const annDev = sumRawRows(genRes.parsed.rows).devengado_c;
      const mesDev = sumRawRows(mesRes.parsed.rows).devengado_c;
      const g521 = genRes.parsed.rows.find((r) => r.code === "5-2-1");
      const parityOk = annDev === mesDev;
      checks.push({
        name: "minsa_monthly_parity",
        ok: parityOk,
        detail: `MINSA devengado anual=${formatCentavos(annDev)} vs sum(meses)=${formatCentavos(mesDev)} (diff=${formatCentavos(annDev - mesDev)})`,
        ...(!parityOk ? { error_code: "PARSE_MISMATCH", exit_code: 5 } : {}),
      });
      if (year === 2026 && g521) {
        const piaOk = g521.pia_c === 633444354500;
        checks.push({
          name: "minsa_pia_no_collision",
          ok: piaOk,
          detail: `MINSA 5-2-1 PIA=${g521.pia_c !== null ? formatCentavos(g521.pia_c) : "null"} (esperado 6334443545.00; colisión sin sector sería 6360089963.00)`,
          ...(!piaOk ? { error_code: "PARSE_MISMATCH", exit_code: 5 } : {}),
        });
      }
    } catch (err) {
      checks.push(doctorErr("minsa_invariants", err));
    }
  }

  const allOk = checks.every((c) => c.ok);
  let exitCode = 0;
  if (!allOk) {
    if (checks.some((c) => !c.ok && c.exit_code === 5)) exitCode = 5;
    else if (checks.some((c) => !c.ok && c.exit_code === 4)) exitCode = 4;
    else exitCode = 1;
  }

  return {
    ok: allOk,
    exitCode,
    schemaVersion: "1",
    as_of: asOf,
    catalog_status: catalogStatus,
    checks,
  };
}

export function getCliSchema(command?: string) {
  const operations = {
    avance: {
      description:
        "Resumen ejecutivo para operarios: saldos por fase, cuello de botella, genéricas y top 5 proyectos por saldo.",
      args: ["[entity]"],
      flags: ["--year", "--no-cache", "--exact", "--evidence-dir", "--json"],
    },
    "entity search": {
      description:
        "Resuelve texto libre, siglas, UBIGEO o SEC_EJEC contra el catálogo empaquetado (0 GETs).",
      args: ["<query>"],
      flags: ["--type", "--dep", "--limit", "--json"],
    },
    "budget get": {
      description:
        "Consulta ejecución presupuestal por entidad, año, dimensión (--by), filtros y comparativo mensual.",
      args: [],
      flags: [
        "--entity",
        "--year",
        "--by",
        "--funcion",
        "--categoria",
        "--fuente",
        "--rubro",
        "--generica",
        "--ubicacion",
        "--scope",
        "--sort",
        "--top",
        "--min-pim",
        "--avance-max",
        "--compare-year",
        "--format",
        "--out",
        "--exact",
        "--explain",
        "--evidence-dir",
        "--no-cache",
      ],
    },
    "budget compare": {
      description:
        "Compara 2 a 10 entidades lado a lado (rankeadas por avance, PIM, devengado o saldo) y cruza sus programas/dimensiones en común (--by categoria|generica|funcion|fuente|rubro).",
      args: [],
      flags: [
        "--entities",
        "--year",
        "--source",
        "--by",
        "--categoria",
        "--funcion",
        "--fuente",
        "--rubro",
        "--generica",
        "--ubicacion",
        "--scope",
        "--sort",
        "--top",
        "--format",
        "--out",
        "--exact",
      ],
    },
    "budget series": {
      description:
        "Extrae series temporales filtrables (anual 2016-2026 o mensual continua YYYY-MM) por entidad y cualquiera de los 6 grupos de filtros MEF.",
      args: [],
      flags: [
        "--entity",
        "--from",
        "--to",
        "--freq",
        "--source",
        "--categoria",
        "--proyecto",
        "--funcion",
        "--fuente",
        "--rubro",
        "--generica",
        "--ubicacion",
        "--scope",
        "--format",
        "--out",
        "--exact",
      ],
    },
    "catalog list": {
      description:
        "Lista offline categorías presupuestales (programas), funciones, fuentes, rubros o genéricas (0 GETs).",
      args: ["<kind>"],
      flags: ["--filter", "--year"],
    },
    "skills list": {
      description:
        "Lista los skills agent-first embebidos y versionados dentro del binario amigable.",
      args: [],
      flags: ["--json"],
    },
    "skills get": {
      description:
        "Imprime el manual Markdown versionado del skill (core|operario|auditoria), con --ref o --full.",
      args: ["<name>"],
      flags: ["--ref", "--full", "--json"],
    },
    "project get": {
      description:
        "Desagrega un proyecto de inversión (CUI) por nivel de gobierno (E/R/M) y ejecutoras/municipalidades con enlace SSI.",
      args: ["<cui>"],
      flags: ["--year", "--no-cache", "--evidence-dir"],
    },
    "project alerts": {
      description:
        "Lista proyectos de inversión con banderas mecánicas (SIN_CERTIFICAR, SIN_DEVENGADO, BAJO_PROMEDIO_ENTIDAD, DEVENGADO_SIN_GIRAR, SECUENCIA_INVERTIDA).",
      args: [],
      flags: [
        "--entity",
        "--year",
        "--top",
        "--min-pim",
        "--avance-max",
        "--no-cache",
        "--evidence-dir",
      ],
    },
    "catalog sync": {
      description:
        "Reconstruye el snapshot de entidades desde MEF recorriendo sectores (resuelve colisión de pliegos).",
      args: [],
      flags: ["--year"],
    },
    "catalog status": {
      description:
        "Muestra metadatos e integridad del snapshot de catálogo cargado.",
      args: [],
      flags: ["--year"],
    },
    methodology: {
      description:
        "Imprime la guía metodológica oficial (ejecucion, trampas, reglas, dimensiones).",
      args: ["[id]"],
      flags: [],
    },
    doctor: {
      description:
        "Verifica conectividad, fecha de corte, catálogo y canarios de integridad (--full).",
      args: [],
      flags: ["--full", "--year"],
    },
    "query raw": {
      description:
        "Consulta directa validada contra Navegar_7.aspx (solo CLI; bloquea pliego sin sector, col0/col9 y años no soportados).",
      args: ["<querystring>"],
      flags: ["--no-cache", "--evidence-dir"],
    },
    mcp: {
      description:
        "Inicia el servidor MCP (stdio por defecto, o Streamable HTTP con --http --port).",
      args: [],
      flags: ["--http", "--port"],
    },
  };

  if (command && command in operations) {
    return {
      ok: true as const,
      schemaVersion: "1" as const,
      command,
      spec: operations[command as keyof typeof operations],
    };
  }

  return {
    ok: true as const,
    schemaVersion: "1" as const,
    name: "amigable",
    version: "0.1.10",
    reglas_version: REGLAS_VERSION,
    supported_years: [MIN_SUPPORTED_YEAR, MAX_SUPPORTED_YEAR],
    max_psize: MAX_PSIZE,
    max_pages_per_call: MAX_PAGES_PER_CALL,
    dimensions: Object.keys(DIMENSIONS),
    exit_codes: {
      0: "ok",
      1: "internal_error",
      2: "input_or_domain_error",
      3: "empty_result",
      4: "upstream_error",
      5: "integrity_error_do_not_trust_numbers",
    },
    operations,
  };
}

export { searchEntities };

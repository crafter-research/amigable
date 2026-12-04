import { loadCatalog } from "./catalog.ts";
import {
  DEFAULT_YEAR,
  GENERICA_DISPLAY_ALIAS,
  MAX_SUPPORTED_YEAR,
  MIN_SUPPORTED_YEAR,
  parseDimensionKey,
  parseSortSpec,
  scopeToAp,
  validateYear,
} from "./dimensions.ts";
import { AmigableError } from "./errors.ts";
import {
  canonicalQueryHash,
  decodeAndValidateCursor,
  encodeCursor,
} from "./export-store.ts";
import { type FetchBudget, createFetchBudget } from "./panel.ts";
import { formatCentavos, parseCentavos } from "./parse.ts";
import { buildFilterParams, buildNavegarQuery } from "./query.ts";
import { resolveEntityOrThrow } from "./resolver.ts";
import { buildSummaryMetrics, calcPct, sumRawRows } from "./rules.ts";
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
  CompareEntityEntry,
  CompareMatrixCell,
  CompareMatrixRow,
  DimensionKey,
  QueryFilters,
  RawBudgetRow,
  ResolvedEntity,
  ScopeKind,
  SeriesPoint,
  SourceFeed,
  WarningItem,
} from "./types.ts";

const ALLOWED_COMPARE_BY = new Set<DimensionKey>([
  "categoria",
  "funcion",
  "generica",
  "fuente",
  "rubro",
  "ubicacion",
]);

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function pctChange(curr: number | null, prev: number | null): number | null {
  if (curr === null || prev === null || prev <= 0) return null;
  return round1(((curr - prev) / prev) * 100);
}

export interface CompareEntitiesInput {
  entities: string[];
  year?: number;
  source?: SourceFeed;
  by?: string;
  filters?: QueryFilters;
  scope?: ScopeKind;
  sort?: string;
  top?: number;
  noCache?: boolean;
  onProgress?: (msg: string) => void;
  transport?: MefTransport;
}

export async function compareEntities(input: CompareEntitiesInput): Promise<
  AmigableEnvelope<{
    comparison: CompareEntityEntry[];
    by: DimensionKey | null;
    matrix: CompareMatrixRow[];
  }>
> {
  const transport = input.transport ?? defaultTransport;
  const year = input.year ?? DEFAULT_YEAR;
  const source: SourceFeed = input.source ?? "diario";
  const scope: ScopeKind = input.scope ?? "todo";
  validateYear(year);

  const rawEntities = input.entities.map((s) => s.trim()).filter(Boolean);
  if (rawEntities.length < 2 || rawEntities.length > 25) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `compare requiere entre 2 y 25 entidades (recibidas ${rawEntities.length}). Para listar todas las municipalidades de una provincia (ej. Huamalíes) en 1 sola llamada usa query_budget(entity: "MUNIS.10.05", by: "municipalidad").`,
      exitCode: 2,
      details: { count: rawEntities.length, min: 2, max: 25 },
    });
  }

  let byKey: DimensionKey | null = null;
  if (input.by) {
    const parsed = parseDimensionKey(input.by);
    if (!ALLOWED_COMPARE_BY.has(parsed)) {
      throw new AmigableError({
        code: "INVALID_DIMENSION",
        message: `En compare --by admite: ${[...ALLOWED_COMPARE_BY].join(", ")} (recibido "${input.by}").`,
        exitCode: 2,
        details: { by: input.by, allowed: [...ALLOWED_COMPARE_BY] },
      });
    }
    byKey = parsed;
  }

  const sortSpec = input.sort
    ? parseSortSpec(input.sort)
    : { field: "avance" as const, order: "desc" as const };
  const top = Math.min(Math.max(input.top ?? 15, 1), 100);

  // Resolve ALL entities up front before issuing any upstream HTTP calls
  const catalog = loadCatalog(year, transport);
  const resolvedList: ResolvedEntity[] = [];
  const seenIds = new Set<string>();
  for (const raw of rawEntities) {
    const ent = resolveEntityOrThrow(catalog, raw);
    if (!seenIds.has(ent.id)) {
      seenIds.add(ent.id);
      resolvedList.push(ent);
    }
  }
  if (resolvedList.length < 2) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message:
        "Las entidades indicadas resolvieron al mismo entity_id; especifica al menos 2 entidades distintas.",
      exitCode: 2,
    });
  }

  const runOnce = async (bypassCache: boolean) => {
    let lockedAsOf: string | undefined;
    let firstRes: FetchPageResult | null = null;
    let firstPortalUrl = "";
    const entries: Array<{
      entity: ResolvedEntity;
      totals: {
        pia_c: number | null;
        pim_c: number | null;
        certificacion_c: number;
        comp_anual_c: number;
        comp_mensual_c: number;
        devengado_c: number;
        girado_c: number;
      };
      portal_url: string;
      breakdownRows: RawBudgetRow[];
    }> = [];

    for (let i = 0; i < resolvedList.length; i++) {
      const entity = resolvedList[i];
      if (!entity) continue;
      input.onProgress?.(
        `Comparando [${i + 1}/${resolvedList.length}] ${entity.nombre} (${entity.id})...`,
      );

      if (byKey) {
        const built = buildNavegarQuery({
          year,
          source,
          scope,
          entity,
          by: byKey,
          filters: input.filters,
          catalog,
          cpage: 1,
          psize: 400,
        });
        const pageRes = await transport.fetchParsedPage(built.url, {
          year,
          source,
          portalUrl: built.portal_url,
          noCache: bypassCache,
          expectedAsOf: lockedAsOf,
        });
        if (!lockedAsOf) {
          lockedAsOf = pageRes.parsed.as_of;
          firstRes = pageRes;
          firstPortalUrl = built.portal_url;
        } else {
          assertSameCutoff(
            lockedAsOf,
            pageRes.parsed.as_of,
            `compare_${entity.id}`,
          );
        }
        if (pageRes.parsed.rows.length < pageRes.parsed.total_records) {
          throw new AmigableError({
            code: "INCOMPLETE_PAGINATION",
            message: `Desglose ${byKey} de ${entity.id} devolvió ${pageRes.parsed.rows.length}/${pageRes.parsed.total_records} filas.`,
            exitCode: 5,
          });
        }
        entries.push({
          entity,
          totals: sumRawRows(pageRes.parsed.rows),
          portal_url: built.portal_url,
          breakdownRows: pageRes.parsed.rows,
        });
      } else {
        const parent = await fetchParentTotals(transport, {
          year,
          source,
          scope,
          entity,
          filters: input.filters,
          catalog,
          noCache: bypassCache,
          expectedAsOf: lockedAsOf,
        });
        if (!lockedAsOf) {
          lockedAsOf = parent.pageRes.parsed.as_of;
          firstRes = parent.pageRes;
          firstPortalUrl = parent.portalUrl;
        } else {
          assertSameCutoff(
            lockedAsOf,
            parent.pageRes.parsed.as_of,
            `compare_${entity.id}`,
          );
        }
        entries.push({
          entity,
          totals: parent.totals,
          portal_url: parent.portalUrl,
          breakdownRows: [],
        });
      }
    }

    if (!firstRes) {
      throw new AmigableError({
        code: "EMPTY_RESULT",
        message: "No se pudieron obtener cifras para la comparación.",
        exitCode: 3,
      });
    }

    // Build ranked comparison entries
    const unsorted: CompareEntityEntry[] = entries.map((e) => ({
      rank: 0,
      entity: e.entity,
      summary: buildSummaryMetrics(e.totals),
      portal_url: e.portal_url,
    }));

    const metricOf = (item: CompareEntityEntry): number => {
      switch (sortSpec.field) {
        case "avance":
          return item.summary.avance_pct ?? -1;
        case "pia":
          return parseCentavos(item.summary.pia ?? "0") ?? 0;
        case "pim":
          return parseCentavos(item.summary.pim ?? "0") ?? 0;
        case "certificacion":
          return parseCentavos(item.summary.certificacion) ?? 0;
        case "comp_anual":
          return parseCentavos(item.summary.comp_anual) ?? 0;
        case "comp_mensual":
          return parseCentavos(item.summary.comp_mensual) ?? 0;
        case "devengado":
          return parseCentavos(item.summary.devengado) ?? 0;
        case "girado":
          return parseCentavos(item.summary.girado) ?? 0;
        case "saldo":
          return (
            parseCentavos(item.summary.fases.saldo_por_devengar ?? "0") ?? 0
          );
      }
    };

    unsorted.sort((a, b) =>
      sortSpec.order === "asc"
        ? metricOf(a) - metricOf(b)
        : metricOf(b) - metricOf(a),
    );
    const comparison = unsorted.map((item, idx) => ({
      ...item,
      rank: idx + 1,
    }));

    // Build aligned program/dimension matrix when `byKey` is specified
    const matrix: CompareMatrixRow[] = [];
    if (byKey) {
      const buckets = new Map<
        string,
        {
          code: string;
          label: string;
          totalPimC: number;
          totalDevC: number;
          byEntity: Record<string, CompareMatrixCell | null>;
          sharedCount: number;
        }
      >();
      const allIds = comparison.map((c) => c.entity.id);

      for (const e of entries) {
        for (const r of e.breakdownRows) {
          let b = buckets.get(r.code);
          if (!b) {
            const initMap: Record<string, CompareMatrixCell | null> = {};
            for (const id of allIds) initMap[id] = null;
            b = {
              code: r.code,
              label: r.label,
              totalPimC: 0,
              totalDevC: 0,
              byEntity: initMap,
              sharedCount: 0,
            };
            buckets.set(r.code, b);
          }
          const pimC = r.pim_c ?? 0;
          b.totalPimC += pimC;
          b.totalDevC += r.devengado_c;
          b.sharedCount += 1;
          b.byEntity[e.entity.id] = {
            entity_id: e.entity.id,
            pim: r.pim_c !== null ? formatCentavos(r.pim_c) : null,
            devengado: formatCentavos(r.devengado_c),
            avance_pct: calcPct(r.devengado_c, r.pim_c),
            saldo_por_devengar:
              r.pim_c !== null ? formatCentavos(r.pim_c - r.devengado_c) : null,
          };
        }
      }

      const sortedBuckets = [...buckets.values()].sort((a, b) => {
        if (b.sharedCount !== a.sharedCount)
          return b.sharedCount - a.sharedCount;
        return b.totalPimC - a.totalPimC;
      });
      for (const b of sortedBuckets.slice(0, top)) {
        matrix.push({
          code: b.code,
          alias:
            byKey === "generica"
              ? (GENERICA_DISPLAY_ALIAS[b.code] ?? null)
              : null,
          label: b.label,
          shared_count: b.sharedCount,
          total_pim: formatCentavos(b.totalPimC),
          total_devengado: formatCentavos(b.totalDevC),
          by_entity: b.byEntity,
        });
      }
    }

    const combinedTotals = entries.reduce(
      (acc, e) => ({
        pia_c:
          acc.pia_c !== null && e.totals.pia_c !== null
            ? acc.pia_c + e.totals.pia_c
            : null,
        pim_c:
          acc.pim_c !== null && e.totals.pim_c !== null
            ? acc.pim_c + e.totals.pim_c
            : null,
        certificacion_c: acc.certificacion_c + e.totals.certificacion_c,
        comp_anual_c: acc.comp_anual_c + e.totals.comp_anual_c,
        comp_mensual_c: acc.comp_mensual_c + e.totals.comp_mensual_c,
        devengado_c: acc.devengado_c + e.totals.devengado_c,
        girado_c: acc.girado_c + e.totals.girado_c,
      }),
      {
        pia_c: 0 as number | null,
        pim_c: 0 as number | null,
        certificacion_c: 0,
        comp_anual_c: 0,
        comp_mensual_c: 0,
        devengado_c: 0,
        girado_c: 0,
      },
    );

    const warnings: WarningItem[] = [];

    // Detect ANCESTOR_OVERLAP (double-counting risk when comparing a Sector with one of its Pliegos, or a Nivel with a Pliego)
    const isStrictSubset = (
      parent: Record<string, string>,
      child: Record<string, string>,
    ): boolean => {
      const pKeys = Object.keys(parent);
      const cKeys = Object.keys(child);
      if (pKeys.length >= cKeys.length) return false;
      return pKeys.every((k) => child[k] === parent[k]);
    };
    const overlapPairs: string[] = [];
    for (let i = 0; i < resolvedList.length; i++) {
      for (let j = 0; j < resolvedList.length; j++) {
        if (i === j) continue;
        const a = resolvedList[i];
        const b = resolvedList[j];
        if (a && b && isStrictSubset(a.params, b.params)) {
          overlapPairs.push(`${a.id} contiene a ${b.id}`);
        }
      }
    }
    if (overlapPairs.length > 0) {
      warnings.push({
        code: "ANCESTOR_OVERLAP",
        message: `Solapamiento jerárquico detectado (${overlapPairs.join("; ")}). No sumes sus montos entre sí porque produciría doble conteo.`,
        details: { overlaps: overlapPairs },
      });
    }
    if (comparison.some((c) => c.summary.secuencia_invertida)) {
      warnings.push({
        code: "SECUENCIA_INVERTIDA",
        message:
          "Una o más entidades comparadas presentan secuencia invertida entre fases (sin recortar a cero).",
      });
    }

    return {
      ok: true as const,
      schemaVersion: "1" as const,
      command: "budget.compare",
      query: {
        entities: comparison.map((c) => c.entity.id),
        year,
        source,
        by: byKey,
        scope,
        ap: scopeToAp(scope),
        filters: input.filters ?? {},
        sort: `${sortSpec.order === "desc" ? "-" : "+"}${sortSpec.field}`,
      },
      entity: null,
      summary: buildSummaryMetrics(combinedTotals),
      rows: [],
      data: {
        comparison,
        by: byKey,
        matrix,
      },
      page: {
        total: comparison.length,
        returned: comparison.length,
        truncated: false,
        rest: null,
      },
      warnings,
      provenance: makeProvenance(
        firstRes,
        firstPortalUrl,
        "calculo_derivado",
        source,
      ),
      nextSteps: [
        ...(!byKey
          ? [
              {
                why: "Cruzar programas presupuestales en común entre estas entidades",
                cli: `amigable budget compare --entities "${comparison.map((c) => c.entity.id).join(",")}" --by categoria --year ${year}`,
                mcp: {
                  tool: "compare_entities",
                  arguments: {
                    entities: comparison.map((c) => c.entity.id),
                    by: "categoria",
                    year,
                  },
                },
              },
            ]
          : []),
        ...(comparison[0]
          ? [
              {
                why: `Inspeccionar el avance detallado de ${comparison[0].entity.nombre}`,
                cli: `amigable avance ${comparison[0].entity.id} --year ${year}`,
              },
            ]
          : []),
      ],
    };
  };

  try {
    return await runOnce(Boolean(input.noCache));
  } catch (err) {
    if (
      err instanceof AmigableError &&
      err.code === "MIXED_CUTOFF" &&
      !input.noCache
    ) {
      return runOnce(true);
    }
    throw err;
  }
}

export interface QuerySeriesInput {
  entity?: string;
  from?: number;
  to?: number;
  freq?: "anual" | "mensual";
  source?: SourceFeed;
  filters?: QueryFilters;
  scope?: ScopeKind;
  cursor?: string;
  noCache?: boolean;
  onProgress?: (msg: string) => void;
  transport?: MefTransport;
  budget?: FetchBudget;
}

export async function querySeries(input: QuerySeriesInput): Promise<
  AmigableEnvelope<{
    freq: "anual" | "mensual";
    from: number;
    to: number;
    actual_from: number;
    actual_to: number;
    pending_years: number[];
    series: SeriesPoint[];
  }>
> {
  const transport = input.transport ?? defaultTransport;
  const budget = input.budget ?? createFetchBudget();
  const freq: "anual" | "mensual" = input.freq ?? "anual";
  const source: SourceFeed = input.source ?? "diario";
  const scope: ScopeKind = input.scope ?? "todo";
  const to = input.to ?? DEFAULT_YEAR;
  const from =
    input.from ??
    (freq === "mensual"
      ? Math.max(MIN_SUPPORTED_YEAR, to - 1)
      : Math.max(MIN_SUPPORTED_YEAR, to - 5));

  validateYear(from);
  validateYear(to);
  if (from > to) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `--from (${from}) no puede ser mayor que --to (${to}).`,
      exitCode: 2,
    });
  }
  const span = to - from + 1;
  if (freq === "mensual" && span > 5) {
    throw new AmigableError({
      code: "PAGE_CAP",
      message: `La serie mensual admite máximo 5 años por consulta (solicitados ${span}: ${from}-${to}).`,
      exitCode: 2,
      details: { from, to, max_years_monthly: 5 },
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

  const series: SeriesPoint[] = [];
  const warnings: WarningItem[] = [];
  const pendingYears: number[] = [];
  const coveredYears: number[] = [];
  let lastPageRes: FetchPageResult | null = null;
  let lastPortalUrl = "";

  const qh = canonicalQueryHash({
    op: "series_1d",
    entity: resolvedEntity?.id ?? null,
    from,
    to,
    freq,
    source,
    scope,
    filters: buildFilterParams(input.filters, catalog, resolvedEntity?.params),
  });
  const decodedCursor = input.cursor
    ? decodeAndValidateCursor(input.cursor, qh)
    : null;
  const startYear = decodedCursor ? from + decodedCursor.off : from;

  if (freq === "anual") {
    let prevPimC: number | null = null;
    let prevDevC: number | null = null;

    const absentYears: number[] = [];

    for (let yr = startYear; yr <= to; yr++) {
      if (!budget.canSpend(1)) {
        for (let rem = yr; rem <= to; rem++) pendingYears.push(rem);
        break;
      }
      input.onProgress?.(
        `Consultando serie anual [${yr - from + 1}/${span}]: año ${yr}...`,
      );
      budget.spend(1);
      let parent: Awaited<ReturnType<typeof fetchParentTotals>>;
      try {
        parent = await fetchParentTotals(transport, {
          year: yr,
          source,
          scope,
          entity: resolvedEntity,
          filters: input.filters,
          catalog,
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
      if (parent.pageRes.parsed.rows.length === 0) {
        absentYears.push(yr);
        coveredYears.push(yr);
        continue;
      }
      lastPageRes = parent.pageRes;
      lastPortalUrl = parent.portalUrl;
      coveredYears.push(yr);

      const t = parent.totals;
      const saldoC = t.pim_c !== null ? t.pim_c - t.devengado_c : null;
      series.push({
        period: String(yr),
        year: yr,
        mes: null,
        label: String(yr),
        as_of: parent.pageRes.parsed.as_of,
        pia: t.pia_c !== null ? formatCentavos(t.pia_c) : null,
        pim: t.pim_c !== null ? formatCentavos(t.pim_c) : null,
        certificacion: formatCentavos(t.certificacion_c),
        comp_anual: formatCentavos(t.comp_anual_c),
        comp_mensual: formatCentavos(t.comp_mensual_c),
        devengado: formatCentavos(t.devengado_c),
        girado: formatCentavos(t.girado_c),
        avance_pct: calcPct(t.devengado_c, t.pim_c),
        saldo_por_devengar: saldoC !== null ? formatCentavos(saldoC) : null,
        acumulado_devengado: formatCentavos(t.devengado_c),
        avance_acumulado_pct: calcPct(t.devengado_c, t.pim_c),
        yoy_pim_pct: pctChange(t.pim_c, prevPimC),
        yoy_devengado_pct: pctChange(t.devengado_c, prevDevC),
        portal_url: parent.portalUrl,
      });

      prevPimC = t.pim_c;
      prevDevC = t.devengado_c;
    }

    if (absentYears.length > 0) {
      warnings.push({
        code: "ENTITY_ABSENT_YEARS",
        message: `Sin registro presupuestal en MEF para los años: ${absentYears.join(", ")} (omitidos de la serie en lugar de rellenar con S/ 0.00).`,
        details: { absent_years: absentYears },
      });
    }

    if (to === DEFAULT_YEAR && from < to) {
      warnings.push({
        code: "YTD_VS_FULL_YEAR",
        message: `El año ${to} está en curso (corte ${lastPageRes?.parsed.as_of ?? "actual"}), mientras los años anteriores son cerrados (12 meses). Para ritmo comparable usa --freq mensual.`,
      });
    }
  } else {
    // Monthly continuous series YYYY-MM across from..to
    const devByYearMonth = new Map<string, number>();

    for (let yr = startYear; yr <= to; yr++) {
      if (!budget.canSpend(2)) {
        for (let rem = yr; rem <= to; rem++) pendingYears.push(rem);
        break;
      }
      input.onProgress?.(
        `Consultando serie mensual [${yr - from + 1}/${span}]: año ${yr}...`,
      );
      budget.spend(2);
      const mesBuilt = buildNavegarQuery({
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
      const mesRes = await transport.fetchParsedPage(mesBuilt.url, {
        year: yr,
        source,
        portalUrl: mesBuilt.portal_url,
        noCache: input.noCache,
      });
      const annParent = await fetchParentTotals(transport, {
        year: yr,
        source,
        scope,
        entity: resolvedEntity,
        filters: input.filters,
        catalog,
        noCache: input.noCache,
        expectedAsOf: mesRes.parsed.as_of,
      });
      assertSameCutoff(
        mesRes.parsed.as_of,
        annParent.pageRes.parsed.as_of,
        `series_mensual_${yr}`,
      );

      lastPageRes = mesRes;
      lastPortalUrl = mesBuilt.portal_url;
      coveredYears.push(yr);

      const sortedMes = [...mesRes.parsed.rows].sort(
        (a, b) => Number(a.code) - Number(b.code),
      );
      let accDevC = 0;
      for (const r of sortedMes) {
        const mNum = Number(r.code);
        accDevC += r.devengado_c;
        const period = `${yr}-${String(mNum).padStart(2, "0")}`;
        devByYearMonth.set(period, r.devengado_c);
        const prevYrSameMonth = devByYearMonth.get(
          `${yr - 1}-${String(mNum).padStart(2, "0")}`,
        );
        series.push({
          period,
          year: yr,
          mes: mNum,
          label: r.label,
          as_of: mesRes.parsed.as_of,
          pia: null,
          pim:
            annParent.totals.pim_c !== null
              ? formatCentavos(annParent.totals.pim_c)
              : null,
          certificacion: formatCentavos(r.certificacion_c),
          comp_anual: formatCentavos(r.comp_anual_c),
          comp_mensual: formatCentavos(r.comp_mensual_c),
          devengado: formatCentavos(r.devengado_c),
          girado: formatCentavos(r.girado_c),
          avance_pct: calcPct(r.devengado_c, annParent.totals.pim_c),
          saldo_por_devengar: null,
          acumulado_devengado: formatCentavos(accDevC),
          avance_acumulado_pct: calcPct(accDevC, annParent.totals.pim_c),
          yoy_pim_pct: null,
          yoy_devengado_pct: pctChange(r.devengado_c, prevYrSameMonth ?? null),
          portal_url: mesBuilt.portal_url,
        });
      }
    }

    // Warn when the trailing monthly point is an in-progress partial month compared YoY against a full month
    const lastPt = series[series.length - 1];
    if (lastPt && lastPt.mes !== null && lastPt.yoy_devengado_pct !== null) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lastPt.as_of);
      if (m) {
        const cutYr = Number(m[1]);
        const cutMo = Number(m[2]);
        const cutDay = Number(m[3]);
        const daysInMonth = new Date(Date.UTC(cutYr, cutMo, 0)).getUTCDate();
        if (
          cutYr === lastPt.year &&
          cutMo === lastPt.mes &&
          cutDay < daysInMonth
        ) {
          warnings.push({
            code: "PARTIAL_MONTH_YOY",
            message: `El mes ${lastPt.period} está en curso (corte ${lastPt.as_of}, día ${cutDay} de ${daysInMonth}); su variación YoY (${lastPt.yoy_devengado_pct}%) compara días parciales contra el mes completo de ${lastPt.year - 1}.`,
            details: {
              period: lastPt.period,
              as_of: lastPt.as_of,
              day: cutDay,
              days_in_month: daysInMonth,
              yoy_devengado_pct: lastPt.yoy_devengado_pct,
            },
          });
        }
      }
    }
  }

  if (!lastPageRes) {
    throw new AmigableError({
      code: "EMPTY_RESULT",
      message: "La serie no devolvió puntos.",
      exitCode: 3,
    });
  }

  const actualFrom = coveredYears[0] ?? startYear;
  const actualTo = coveredYears[coveredYears.length - 1] ?? startYear;
  const hasPendingYears = pendingYears.length > 0;
  const nextCursor = hasPendingYears
    ? encodeCursor({
        v: 1,
        qh,
        as_of: lastPageRes.parsed.as_of,
        off: (pendingYears[0] ?? to) - from,
        lim: span,
      })
    : null;

  if (hasPendingYears) {
    warnings.push({
      code: "PARTIAL_RESULT",
      message: `Serie truncada por presupuesto de tiempo/peticiones: cubiertos ${actualFrom}-${actualTo} de ${from}-${to}; años pendientes: ${pendingYears.join(", ")}. Continúa con cursor="${nextCursor}".`,
      details: {
        covered: [actualFrom, actualTo],
        pending_years: pendingYears,
        next_cursor: nextCursor,
      },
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
      ap: scopeToAp(scope),
      filters: input.filters ?? {},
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
      pending_years: pendingYears,
      series,
    },
    page: {
      total: series.length,
      returned: series.length,
      truncated: hasPendingYears,
      rest: null,
      ...(nextCursor ? { next_cursor: nextCursor } : {}),
    },
    warnings,
    provenance: makeProvenance(
      lastPageRes,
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
                cursor: nextCursor,
              },
            },
          },
        ]
      : [
          {
            why: "Exportar esta serie a CSV (UTF-8 BOM para Excel / R / Python)",
            cli: `amigable budget series${resolvedEntity ? ` --entity ${resolvedEntity.id}` : ""} --from ${from} --to ${to} --freq ${freq} --format csv --out /tmp/serie-${from}-${to}.csv`,
          },
        ],
  };
}

export type CatalogListKind =
  | "categorias"
  | "funciones"
  | "fuentes"
  | "rubros"
  | "genericas";

export function listCatalogDimension(
  kind: string,
  year = DEFAULT_YEAR,
  filterText?: string,
): {
  ok: true;
  schemaVersion: "1";
  kind: CatalogListKind;
  year: number;
  items: Array<{ code: string; alias?: string; nombre: string }>;
} {
  const norm = kind.trim().toLowerCase();
  const catalog = loadCatalog(year);

  let items: Array<{ code: string; alias?: string; nombre: string }>;
  let resolvedKind: CatalogListKind;

  if (norm === "categorias" || norm === "categoria" || norm === "programas") {
    resolvedKind = "categorias";
    items = (catalog.dimensions?.categorias ?? []).map((c) => ({
      code: c.code,
      nombre: c.nombre,
    }));
  } else if (norm === "funciones" || norm === "funcion") {
    resolvedKind = "funciones";
    items = (catalog.dimensions?.funciones ?? []).map((f) => ({
      code: f.code,
      nombre: f.nombre,
    }));
  } else if (norm === "fuentes" || norm === "fuente") {
    resolvedKind = "fuentes";
    items = [
      { code: "1", alias: "RO", nombre: "RECURSOS ORDINARIOS" },
      { code: "2", alias: "RDR", nombre: "RECURSOS DIRECTAMENTE RECAUDADOS" },
      {
        code: "3",
        alias: "ROOC",
        nombre: "RECURSOS POR OPERACIONES OFICIALES DE CREDITO",
      },
      { code: "4", alias: "DyT", nombre: "DONACIONES Y TRANSFERENCIAS" },
      { code: "5", alias: "RD", nombre: "RECURSOS DETERMINADOS" },
    ];
  } else if (norm === "rubros" || norm === "rubro") {
    resolvedKind = "rubros";
    items = [
      { code: "00", alias: "RO", nombre: "RECURSOS ORDINARIOS" },
      { code: "04", nombre: "CONTRIBUCIONES A FONDOS" },
      {
        code: "07",
        alias: "FONCOMUN",
        nombre: "FONDO DE COMPENSACION MUNICIPAL",
      },
      { code: "08", alias: "IMPUESTOS", nombre: "IMPUESTOS MUNICIPALES" },
      { code: "09", alias: "RDR", nombre: "RECURSOS DIRECTAMENTE RECAUDADOS" },
      { code: "13", alias: "DyT", nombre: "DONACIONES Y TRANSFERENCIAS" },
      {
        code: "15",
        alias: "FONCOR",
        nombre: "FONDO DE COMPENSACION REGIONAL - FONCOR",
      },
      {
        code: "18",
        alias: "CANON",
        nombre:
          "CANON Y SOBRECANON, REGALIAS, RENTA DE ADUANAS Y PARTICIPACIONES",
      },
      {
        code: "19",
        alias: "ROOC",
        nombre: "RECURSOS POR OPERACIONES OFICIALES DE CREDITO",
      },
    ];
  } else if (norm === "genericas" || norm === "generica") {
    resolvedKind = "genericas";
    items = [
      {
        code: "5-2-0",
        alias: "5-2.0",
        nombre: "RESERVA DE CONTINGENCIA (CORRIENTE)",
      },
      {
        code: "5-2-1",
        alias: "2.1",
        nombre: "PERSONAL Y OBLIGACIONES SOCIALES",
      },
      {
        code: "5-2-2",
        alias: "2.2",
        nombre: "PENSIONES Y OTRAS PRESTACIONES SOCIALES",
      },
      { code: "5-2-3", alias: "2.3", nombre: "BIENES Y SERVICIOS" },
      {
        code: "5-2-4",
        alias: "5-2.4",
        nombre: "DONACIONES Y TRANSFERENCIAS (CORRIENTE)",
      },
      { code: "5-2-5", alias: "5-2.5", nombre: "OTROS GASTOS (CORRIENTE)" },
      {
        code: "6-2-0",
        alias: "6-2.0",
        nombre: "RESERVA DE CONTINGENCIA (CAPITAL)",
      },
      {
        code: "6-2-4",
        alias: "6-2.4",
        nombre: "DONACIONES Y TRANSFERENCIAS (CAPITAL)",
      },
      { code: "6-2-5", alias: "6-2.5", nombre: "OTROS GASTOS (CAPITAL)" },
      {
        code: "6-2-6",
        alias: "2.6",
        nombre: "ADQUISICION DE ACTIVOS NO FINANCIEROS",
      },
      {
        code: "6-2-7",
        alias: "2.7",
        nombre: "ADQUISICION DE ACTIVOS FINANCIEROS",
      },
      { code: "7-2-8", alias: "2.8", nombre: "SERVICIO DE LA DEUDA PUBLICA" },
    ];
  } else {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `Catálogo desconocido: "${kind}". Usa: categorias, funciones, fuentes, rubros o genericas.`,
      exitCode: 2,
    });
  }

  if (filterText?.trim()) {
    const q = filterText
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase();
    items = items.filter((it) => {
      const hay = `${it.code} ${it.alias ?? ""} ${it.nombre}`
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  return {
    ok: true,
    schemaVersion: "1",
    kind: resolvedKind,
    year: catalog.year,
    items,
  };
}

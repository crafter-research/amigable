import {
  CANONICAL_PARAM_ORDER,
  DIMENSIONS,
  MAX_PSIZE,
  SERVER_SORT_MAP,
  VALID_SERVER_COLS,
  resolveFuenteAlias,
  resolveGenericaAlias,
  resolveRubroAlias,
  resolveUbicacionAlias,
  scopeToAp,
  validateYear,
} from "./dimensions.ts";
import { AmigableError } from "./errors.ts";
import type {
  CatalogSnapshot,
  DimensionKey,
  QueryFilters,
  ResolvedEntity,
  ScopeKind,
  SortField,
  SortOrder,
  SourceFeed,
} from "./types.ts";

export const BASE_ORIGIN = "https://apps5.mineco.gob.pe";
export const NAVEGAR_7_PATH = "/transparencia/Navegador/Navegar_7.aspx";
export const DEFAULT_ASPX_PATH = "/transparencia/Navegador/default.aspx";
export const MENSUAL_NAVEGAR_6_PATH = "/transparencia/mensual/Navegar_6.aspx";
export const MENSUAL_DEFAULT_PATH = "/transparencia/mensual/default.aspx";

export function pathsForSource(source: "diario" | "mensual" = "diario"): {
  queryPath: string;
  portalPath: string;
  pageLabel: "Navegar_7.aspx" | "mensual/Navegar_6.aspx";
} {
  if (source === "mensual") {
    return {
      queryPath: MENSUAL_NAVEGAR_6_PATH,
      portalPath: MENSUAL_DEFAULT_PATH,
      pageLabel: "mensual/Navegar_6.aspx",
    };
  }
  return {
    queryPath: NAVEGAR_7_PATH,
    portalPath: DEFAULT_ASPX_PATH,
    pageLabel: "Navegar_7.aspx",
  };
}

export interface BuiltQuery {
  url: string;
  portal_url: string;
  params: Array<[string, string]>;
}

export interface BuildNavegarOptions {
  year: number;
  source?: SourceFeed;
  scope?: ScopeKind;
  entity?: ResolvedEntity | null;
  by?: DimensionKey | null;
  filters?: QueryFilters;
  catalog?: CatalogSnapshot | null;
  extraParams?: Record<string, string>;
  sortField?: SortField;
  sortOrder?: SortOrder;
  cpage?: number;
  psize?: number;
}

function normSearch(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function resolveCategoriaFilter(
  raw: string,
  catalog?: CatalogSnapshot | null,
): string {
  const clean = raw.trim();
  if (/^\d{4}$/.test(clean)) return clean;
  const items = catalog?.dimensions?.categorias ?? [];
  if (items.length === 0) return clean;
  const q = normSearch(clean);
  const exact = items.find(
    (c) => c.code === clean || normSearch(c.nombre) === q,
  );
  if (exact) return exact.code;
  const matches = items.filter((c) => normSearch(c.nombre).includes(q));
  if (matches.length === 1 && matches[0]) return matches[0].code;
  if (matches.length > 1) {
    throw new AmigableError({
      code: "AMBIGUOUS_ALIAS",
      message: `Categoría presupuestal "${raw}" coincide con ${matches.length} programas. Especifica el código de 4 dígitos.`,
      exitCode: 2,
      details: {
        input: raw,
        candidates: matches
          .slice(0, 8)
          .map((m) => ({ code: m.code, nombre: m.nombre })),
      },
      nextSteps: matches.slice(0, 4).map((m) => ({
        why: `${m.code}: ${m.nombre}`,
        cli: `amigable budget get --categoria ${m.code}`,
      })),
    });
  }
  throw new AmigableError({
    code: "UNKNOWN_ALIAS",
    message: `Categoría presupuestal desconocida: "${raw}". Lista todas con "amigable catalog list categorias".`,
    exitCode: 2,
    details: { input: raw },
  });
}

export function resolveFuncionFilter(
  raw: string,
  catalog?: CatalogSnapshot | null,
): string {
  const clean = raw.trim();
  if (/^\d{2}$/.test(clean)) return clean;
  const items = catalog?.dimensions?.funciones ?? [];
  if (items.length === 0) return clean;
  const q = normSearch(clean);
  const exact = items.find(
    (f) => f.code === clean || normSearch(f.nombre) === q,
  );
  if (exact) return exact.code;
  const matches = items.filter((f) => normSearch(f.nombre).includes(q));
  if (matches.length === 1 && matches[0]) return matches[0].code;
  if (matches.length > 1) {
    throw new AmigableError({
      code: "AMBIGUOUS_ALIAS",
      message: `Función "${raw}" coincide con ${matches.length} funciones. Especifica el código de 2 dígitos.`,
      exitCode: 2,
      details: {
        input: raw,
        candidates: matches
          .slice(0, 8)
          .map((m) => ({ code: m.code, nombre: m.nombre })),
      },
    });
  }
  throw new AmigableError({
    code: "UNKNOWN_ALIAS",
    message: `Función desconocida: "${raw}". Lista todas con "amigable catalog list funciones".`,
    exitCode: 2,
    details: { input: raw },
  });
}

export function resolveProvinciaFilter(
  raw: string,
  catalog?: CatalogSnapshot | null,
  depCodeHint?: string,
): { depCode: string; provCode: string } {
  const clean = raw.trim();
  // Direct "DD.PP" or "DDPP" (4 digits)
  const dotted = /^(\d{2})\.(\d{2})$/.exec(clean);
  if (dotted?.[1] && dotted[2]) {
    return { depCode: dotted[1], provCode: dotted[2] };
  }
  const four = /^(\d{2})(\d{2})$/.exec(clean);
  if (four?.[1] && four[2]) {
    return { depCode: four[1], provCode: four[2] };
  }
  // 2-digit province code when department context is already fixed
  if (/^\d{2}$/.test(clean) && depCodeHint) {
    return { depCode: depCodeHint, provCode: clean };
  }

  const provs = (catalog?.entities ?? []).filter(
    (e) =>
      e.kind === "provincia_municipal" &&
      e.departamento_code &&
      e.provincia_code,
  );
  const scoped = depCodeHint
    ? provs.filter((e) => e.departamento_code === depCodeHint)
    : provs;
  const q = normSearch(clean).replace(/^provincia\s+(?:de\s+)?/, "");
  const exact = scoped.find(
    (e) =>
      normSearch(e.provincia ?? "") === q ||
      e.id.toLowerCase() === clean.toLowerCase() ||
      (e.aliases ?? []).some((a) => normSearch(a) === q),
  );
  if (exact?.departamento_code && exact.provincia_code) {
    return { depCode: exact.departamento_code, provCode: exact.provincia_code };
  }
  const partial = scoped.filter((e) =>
    normSearch(e.provincia ?? "").includes(q),
  );
  if (
    partial.length === 1 &&
    partial[0]?.departamento_code &&
    partial[0].provincia_code
  ) {
    return {
      depCode: partial[0].departamento_code,
      provCode: partial[0].provincia_code,
    };
  }
  if (partial.length > 1) {
    throw new AmigableError({
      code: "AMBIGUOUS_ALIAS",
      message: `Provincia "${raw}" coincide con ${partial.length} provincias (${partial
        .slice(0, 6)
        .map((p) => `${p.provincia} [${p.id}]`)
        .join(", ")}). Especifica DD.PP o el ID MUNIS.DD.PP.`,
      exitCode: 2,
      details: {
        input: raw,
        candidates: partial.slice(0, 8).map((p) => ({
          id: p.id,
          provincia: p.provincia,
          departamento: p.departamento,
        })),
      },
    });
  }
  throw new AmigableError({
    code: "UNKNOWN_ALIAS",
    message: `Provincia desconocida: "${raw}". Usa un nombre (ej. "huamalies"), código "10.05" o entidad "MUNIS.10.05".`,
    exitCode: 2,
    details: { input: raw },
  });
}

export function buildFilterParams(
  filters?: QueryFilters,
  catalog?: CatalogSnapshot | null,
  entityParams?: Record<string, string>,
): Record<string, string> {
  if (!filters) return {};
  const out: Record<string, string> = {};
  if (filters.categoria)
    out["30"] = resolveCategoriaFilter(filters.categoria, catalog);
  if (filters.proyecto) out["31"] = filters.proyecto.trim();
  if (filters.funcion)
    out["8"] = resolveFuncionFilter(filters.funcion, catalog);
  if (filters.division) out["33"] = filters.division.trim();
  if (filters.grupo_funcional) out["34"] = filters.grupo_funcional.trim();
  if (filters.fuente) out["14"] = resolveFuenteAlias(filters.fuente);
  if (filters.rubro) out["15"] = resolveRubroAlias(filters.rubro);
  if (filters.generica) out["24"] = resolveGenericaAlias(filters.generica);
  if (filters.subgenerica) out["25"] = filters.subgenerica.trim();
  if (filters.subgenerica_detalle)
    out["26"] = filters.subgenerica_detalle.trim();
  if (filters.especifica) out["27"] = filters.especifica.trim();
  if (filters.ubicacion) out["21"] = resolveUbicacionAlias(filters.ubicacion);
  if (filters.provincia) {
    const depHint = entityParams?.["5"];
    const resolved = resolveProvinciaFilter(
      filters.provincia,
      catalog,
      depHint,
    );
    out["1"] = "M";
    out["37"] = "M";
    out["5"] = resolved.depCode;
    out["6"] = resolved.provCode;
  }
  if (filters.trimestre) out["22"] = filters.trimestre.trim();
  return out;
}

export function validateAncestryParams(
  dimParams: Record<string, string>,
  breakdownCode?: string,
): void {
  // Enforce invariant I1:
  // - Pliego (3=) requires valid Nivel (1=E or 1=R) AND 2-digit Sector (2=)
  // - Municipal Departamento (5=) requires 1=M AND 37=M
  // - Municipal Provincia (6=) requires 1=M, 37=M, AND 2-digit Departamento (5=)
  if (dimParams["3"]) {
    const validNivel = dimParams["1"] === "E" || dimParams["1"] === "R";
    const validSector = Boolean(
      dimParams["2"] && /^\d{2}$/.test(dimParams["2"]),
    );
    if (!validNivel || !validSector) {
      throw new AmigableError({
        code: "INCOMPLETE_ANCESTRY",
        message:
          "Filtrar por pliego (3=) requiere nivel válido (1=E o 1=R) y sector de 2 dígitos (2=) para evitar colisiones silenciosas (ej. pliego 011).",
        exitCode: 2,
        details: { params: dimParams },
        nextSteps: [
          {
            why: "Resolver primero la entidad completa con search_entity",
            cli: 'amigable entity search "minsa"',
          },
        ],
      });
    }
  }
  if (dimParams["5"] && (dimParams["1"] !== "M" || dimParams["37"] !== "M")) {
    throw new AmigableError({
      code: "INCOMPLETE_ANCESTRY",
      message: "Filtrar por departamento municipal (5=) requiere 1=M y 37=M.",
      exitCode: 2,
      details: { params: dimParams },
    });
  }
  if (dimParams["6"]) {
    const validDep = Boolean(dimParams["5"] && /^\d{2}$/.test(dimParams["5"]));
    if (dimParams["1"] !== "M" || dimParams["37"] !== "M" || !validDep) {
      throw new AmigableError({
        code: "INCOMPLETE_ANCESTRY",
        message:
          "Filtrar por provincia municipal (6=) requiere 1=M, 37=M y departamento de 2 dígitos (5=) para evitar colisiones entre departamentos.",
        exitCode: 2,
        details: { params: dimParams },
      });
    }
  }

  if (breakdownCode) {
    const dimEntry = Object.values(DIMENSIONS).find(
      (d) => d.mefCode === breakdownCode,
    );
    if (dimEntry) {
      for (const parentCode of dimEntry.requiredParents) {
        // Exception verified empirically: 4= (Ejecutora) and 7= (Municipalidad) work under 1= or 1=M&37=M.
        if (!dimParams[parentCode]) {
          const parentDim = Object.values(DIMENSIONS).find(
            (d) => d.mefCode === parentCode,
          );
          throw new AmigableError({
            code: "MISSING_PARENT_FILTER",
            message: `Desagregar por "${dimEntry.key}" requiere especificar primero el filtro padre "${parentDim?.key ?? parentCode}" (código ${parentCode}=).`,
            exitCode: 2,
            details: {
              by: dimEntry.key,
              missing_parent: parentDim?.key ?? parentCode,
              missing_code: parentCode,
            },
          });
        }
      }
    }
  }
}

export function serializeCanonicalParams(
  dimParams: Record<string, string>,
  breakdownCode: string | null,
  controls: {
    year: number;
    ap: string;
    cpage: number;
    psize: number;
    of?: string;
    od?: string;
    source?: SourceFeed;
  },
): BuiltQuery {
  const ordered: Array<[string, string]> = [];
  // Always enforce _uhc=yes (Invariant I2) and root 0=
  ordered.push(["_uhc", "yes"]);
  ordered.push(["0", ""]);

  const seen = new Set<string>(["0"]);
  for (const key of CANONICAL_PARAM_ORDER) {
    if (seen.has(key)) continue;
    if (
      key in dimParams &&
      dimParams[key] !== undefined &&
      dimParams[key] !== ""
    ) {
      ordered.push([key, dimParams[key]]);
      seen.add(key);
    }
  }
  // Include any remaining dimension keys sorted numerically
  for (const key of Object.keys(dimParams).sort()) {
    if (seen.has(key)) continue;
    const val = dimParams[key];
    if (val !== undefined && val !== "") {
      ordered.push([key, val]);
      seen.add(key);
    }
  }

  if (breakdownCode) {
    if (seen.has(breakdownCode)) {
      throw new AmigableError({
        code: "INVALID_PARAMS",
        message: `Clave duplicada en consulta MEF: la dimensión "${breakdownCode}=" ya está fijada por la entidad o los filtros y no puede repetirse como desglose.`,
        exitCode: 2,
        details: { duplicate_code: breakdownCode, dim_params: dimParams },
      });
    }
    ordered.push([breakdownCode, ""]);
  }

  ordered.push(["y", String(controls.year)]);
  ordered.push(["ap", controls.ap]);
  ordered.push(["cpage", String(controls.cpage)]);
  ordered.push(["psize", String(controls.psize)]);
  if (controls.of) ordered.push(["of", controls.of]);
  if (controls.od) ordered.push(["od", controls.od]);

  const { queryPath, portalPath } = pathsForSource(controls.source ?? "diario");
  const qs = ordered
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const url = `${BASE_ORIGIN}${queryPath}?${qs}`;

  // Portal deep-link URL for human/OCI browser inspection (verified: default.aspx passes params to frame0)
  const portalPairs: Array<[string, string]> = [
    ["y", String(controls.year)],
    ["ap", controls.ap],
  ];
  for (const [k, v] of ordered) {
    if (
      k === "_uhc" ||
      k === "0" ||
      k === "y" ||
      k === "ap" ||
      k === "cpage" ||
      k === "psize" ||
      k === "of" ||
      k === "od"
    ) {
      continue;
    }
    portalPairs.push([k, v]);
  }
  const portalQs = portalPairs
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
  const portal_url = `${BASE_ORIGIN}${portalPath}?${portalQs}`;

  return { url, portal_url, params: ordered };
}

export function buildNavegarQuery(opts: BuildNavegarOptions): BuiltQuery {
  validateYear(opts.year);
  const psize = opts.psize ?? 400;
  if (!Number.isInteger(psize) || psize < 1 || psize > MAX_PSIZE) {
    throw new AmigableError({
      code: "PAGE_CAP",
      message: `psize debe estar entre 1 y ${MAX_PSIZE} (recibido ${psize}).`,
      exitCode: 2,
      details: { psize, max: MAX_PSIZE },
    });
  }
  const cpage = opts.cpage ?? 1;
  if (!Number.isInteger(cpage) || cpage < 1) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `cpage debe ser un entero >= 1 (recibido ${cpage}).`,
      exitCode: 2,
    });
  }

  const dimParams: Record<string, string> = {
    ...(opts.entity?.params ?? {}),
    ...buildFilterParams(opts.filters, opts.catalog, opts.entity?.params),
    ...(opts.extraParams ?? {}),
  };

  let breakdownCode: string | null = null;
  let effectiveBy: DimensionKey | null | undefined = opts.by;
  if (effectiveBy) {
    // Deterministic auto-ancestry for grouped queries (even when `entity` is omitted):
    // - `by: "municipalidad"` without `1=` -> only Local Govs have municipalidades (`1=M&37=M`)
    // - `by: "mancomunidad"` without `1=` -> only Local Govs have mancomunidades (`1=M&37=N`)
    // - `by: "sector"` without `1=` -> Gobierno Nacional (`1=E`)
    // - Local gov (`1=M`) by departamento/provincia/municipalidad -> auto-inject `37=M`
    // - Local gov (`1=M`) by mancomunidad -> auto-inject `37=N`
    // - Regional gov (`1=R`) by pliego -> auto-inject sole regional sector `2=99`
    // - Non-local entity (or Total Nacional) asked `by: "departamento"` / `"region"` -> route to geographic `ubicacion` (`21=`)
    if (!dimParams["1"] && effectiveBy === "municipalidad") {
      dimParams["1"] = "M";
      if (!dimParams["37"]) dimParams["37"] = "M";
    } else if (!dimParams["1"] && effectiveBy === "mancomunidad") {
      dimParams["1"] = "M";
      if (!dimParams["37"]) dimParams["37"] = "N";
    } else if (!dimParams["1"] && effectiveBy === "sector") {
      dimParams["1"] = "E";
    } else if (
      dimParams["1"] === "M" &&
      !dimParams["37"] &&
      (effectiveBy === "departamento" ||
        effectiveBy === "provincia" ||
        effectiveBy === "municipalidad")
    ) {
      dimParams["37"] = "M";
    } else if (
      dimParams["1"] === "M" &&
      !dimParams["37"] &&
      effectiveBy === "mancomunidad"
    ) {
      dimParams["37"] = "N";
    } else if (
      dimParams["1"] === "R" &&
      !dimParams["2"] &&
      effectiveBy === "pliego"
    ) {
      dimParams["2"] = "99";
    } else if (dimParams["1"] !== "M" && effectiveBy === "departamento") {
      effectiveBy = "ubicacion";
    }

    const dim = DIMENSIONS[effectiveBy];
    breakdownCode = dim.mefCode;

    // Guardrail: reject breakdown on a dimension already fixed by the entity or filters
    // (prevents silent fallback to parent level like MINSA --by pliego or GORE Cusco --by sector).
    if (breakdownCode in dimParams && dimParams[breakdownCode] !== "") {
      const entityLabel = opts.entity
        ? `${opts.entity.nombre} (${opts.entity.id})`
        : "los filtros aplicados";
      const suggestions =
        opts.entity?.kind === "ejecutora" ||
        opts.entity?.kind === "municipalidad"
          ? "generica, categoria, proyecto, meta, fuente, rubro, funcion o mes"
          : "ejecutora, generica, categoria, proyecto, meta, fuente, rubro, funcion o mes";
      throw new AmigableError({
        code: "INVALID_DIMENSION",
        message: `No puedes desagregar por "${effectiveBy}" (${breakdownCode}=) porque ${entityLabel} ya fija esa dimensión (valor "${dimParams[breakdownCode]}"). Usa una dimensión inferior o de gasto: ${suggestions}.`,
        exitCode: 2,
        details: {
          by: effectiveBy,
          code: breakdownCode,
          fixed_value: dimParams[breakdownCode],
          entity_id: opts.entity?.id ?? null,
        },
        nextSteps: [
          {
            why: "Desagregar por genérica de gasto dentro de la entidad",
            cli: `amigable budget get${opts.entity ? ` --entity ${opts.entity.id}` : ""} --by generica --year ${opts.year}`,
            mcp: {
              tool: "query_budget",
              arguments: {
                ...(opts.entity ? { entity: opts.entity.id } : {}),
                by: "generica",
                year: opts.year,
              },
            },
          },
        ],
      });
    }

    // Guardrail: block cross-level organizational breakdowns (e.g. municipalidad under Gobierno Nacional/Regional)
    const LOCAL_ONLY_BY = new Set<DimensionKey>([
      "subtipo_local",
      "departamento",
      "provincia",
      "municipalidad",
      "mancomunidad",
    ]);
    const NAT_REG_ONLY_BY = new Set<DimensionKey>([
      "sector",
      "pliego",
      "ejecutora",
    ]);
    if (
      (dimParams["1"] === "E" || dimParams["1"] === "R") &&
      LOCAL_ONLY_BY.has(effectiveBy)
    ) {
      throw new AmigableError({
        code: "INVALID_DIMENSION",
        message: `La dimensión "${effectiveBy}" solo aplica a Gobiernos Locales (1=M), no a nivel "${dimParams["1"]}". Usa generica, categoria, proyecto, meta, funcion o ubicacion.`,
        exitCode: 2,
        details: { by: effectiveBy, nivel: dimParams["1"] },
      });
    }
    if (dimParams["1"] === "M" && NAT_REG_ONLY_BY.has(effectiveBy)) {
      throw new AmigableError({
        code: "INVALID_DIMENSION",
        message: `La dimensión "${effectiveBy}" solo aplica a Gobierno Nacional/Regional (1=E o 1=R), no a Gobiernos Locales (1=M). Usa generica, categoria, proyecto, meta, fuente o mes.`,
        exitCode: 2,
        details: { by: effectiveBy, nivel: dimParams["1"] },
      });
    }

    // Guardrail: never enumerate all 54,762 national projects without an entity or category/function filter
    if (
      dim.requiresEntityForUnbounded &&
      !opts.entity &&
      !dimParams["30"] &&
      !dimParams["8"] &&
      !dimParams["21"] &&
      !dimParams["31"]
    ) {
      throw new AmigableError({
        code: "TOO_LARGE",
        message:
          "Listar proyectos a nivel nacional sin entidad ni filtro supera 54,000 filas. Especifica una entidad (--entity), categoría o departamento.",
        exitCode: 2,
        nextSteps: [
          {
            why: "Filtrar proyectos por una entidad concreta",
            cli: 'amigable budget get --entity "minsa" --by proyecto --scope proyectos --top 20',
          },
        ],
      });
    }
    // Guardrail I7: on mes/trimestre, PIA/PIM are null so sorting by pia/pim/avance/saldo server-side is invalid
    if (
      dim.piaPimNull &&
      opts.sortField &&
      (opts.sortField === "pia" ||
        opts.sortField === "pim" ||
        opts.sortField === "avance" ||
        opts.sortField === "saldo")
    ) {
      throw new AmigableError({
        code: "METRIC_NOT_AVAILABLE_FOR_DIMENSION",
        message: `La dimensión "${opts.by}" no tiene PIA ni PIM en MEF (son null). Ordena por devengado, certificacion, girado o sin --sort.`,
        exitCode: 2,
        details: { by: opts.by, sort: opts.sortField },
      });
    }
  }

  // Guardrail I7b: filtering by trimestre (`22=`) also yields null PIA/PIM across all rows in MEF
  if (
    dimParams["22"] &&
    opts.sortField &&
    (opts.sortField === "pia" ||
      opts.sortField === "pim" ||
      opts.sortField === "avance" ||
      opts.sortField === "saldo")
  ) {
    throw new AmigableError({
      code: "METRIC_NOT_AVAILABLE_FOR_DIMENSION",
      message: `Con filtro de trimestre (trimestre=${dimParams["22"]}), MEF devuelve PIA y PIM nulos. Ordena por devengado, certificacion o girado.`,
      exitCode: 2,
      details: { trimestre: dimParams["22"], sort: opts.sortField },
    });
  }

  validateAncestryParams(dimParams, breakdownCode ?? undefined);

  let ofParam: string | undefined;
  let odParam: string | undefined;
  if (opts.sortField && opts.sortField !== "saldo") {
    ofParam = SERVER_SORT_MAP[opts.sortField];
    if (opts.sortOrder !== "asc") {
      odParam = "1";
    }
  }

  return serializeCanonicalParams(dimParams, breakdownCode, {
    year: opts.year,
    ap: scopeToAp(opts.scope ?? "todo"),
    cpage,
    psize,
    of: ofParam,
    od: odParam,
    source: opts.source ?? "diario",
  });
}

export function validateAndBuildRawQuery(rawQs: string): BuiltQuery {
  const cleaned = rawQs.trim().replace(/^\?/, "");
  if (!cleaned) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: "La cadena de consulta raw está vacía.",
      exitCode: 2,
    });
  }

  const sp = new URLSearchParams(cleaned);
  const year = Number(sp.get("y") ?? "2026");
  validateYear(year);

  const ofVal = sp.get("of");
  if (ofVal && !VALID_SERVER_COLS.has(ofVal)) {
    throw new AmigableError({
      code: "INVALID_SORT",
      message: `Parámetro of="${ofVal}" inválido en Navegar_7.aspx (col0 y col9 devuelven 0 filas silenciosamente). Valores válidos: col1..col8.`,
      exitCode: 2,
      details: { of: ofVal, valid: [...VALID_SERVER_COLS] },
    });
  }

  const psize = Number(sp.get("psize") ?? "400");
  if (!Number.isInteger(psize) || psize < 1 || psize > MAX_PSIZE) {
    throw new AmigableError({
      code: "PAGE_CAP",
      message: `psize debe estar entre 1 y ${MAX_PSIZE}.`,
      exitCode: 2,
      details: { psize, max: MAX_PSIZE },
    });
  }

  const cpage = Number(sp.get("cpage") ?? "1");
  if (!Number.isInteger(cpage) || cpage < 1) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `cpage debe ser un entero >= 1 (recibido "${sp.get("cpage")}").`,
      exitCode: 2,
    });
  }
  const ap = sp.get("ap") ?? "ActProy";
  if (!["ActProy", "Actividad", "Proyecto"].includes(ap)) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `ap inválido: "${ap}". Usa ActProy, Actividad o Proyecto.`,
      exitCode: 2,
    });
  }
  const od = sp.get("od") ?? undefined;
  if (od !== undefined && od !== "1") {
    throw new AmigableError({
      code: "INVALID_SORT",
      message: `Parámetro od inválido: "${od}". Solo se admite od=1 o omitirlo.`,
      exitCode: 2,
    });
  }

  const dimParams: Record<string, string> = {};
  const seenKeys = new Set<string>();
  let breakdownCode: string | null = null;
  for (const [k, v] of sp.entries()) {
    if (
      ["_uhc", "_tgt", "y", "ap", "cpage", "psize", "of", "od", "0"].includes(k)
    )
      continue;
    if (!/^\d+$/.test(k)) {
      throw new AmigableError({
        code: "INVALID_PARAMS",
        message: `Parámetro desconocido en consulta raw: "${k}".`,
        exitCode: 2,
      });
    }
    if (seenKeys.has(k)) {
      throw new AmigableError({
        code: "INVALID_PARAMS",
        message: `Clave de dimensión duplicada en consulta raw: "${k}".`,
        exitCode: 2,
      });
    }
    seenKeys.add(k);
    if (v === "") {
      if (breakdownCode !== null) {
        throw new AmigableError({
          code: "INVALID_PARAMS",
          message: `Solo se permite una dimensión de desagregación vacía por consulta raw (recibidas "${breakdownCode}=" y "${k}=").`,
          exitCode: 2,
        });
      }
      breakdownCode = k;
    } else {
      dimParams[k] = v;
    }
  }

  validateAncestryParams(dimParams, breakdownCode ?? undefined);

  return serializeCanonicalParams(dimParams, breakdownCode, {
    year,
    ap,
    cpage,
    psize,
    of: ofVal ?? undefined,
    od,
  });
}

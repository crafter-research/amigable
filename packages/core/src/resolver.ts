import { AmigableError } from "./errors.ts";
import type {
  CatalogEntity,
  CatalogSnapshot,
  EntityCandidate,
  EntityHierarchy,
  EntityKind,
  ResolvedEntity,
} from "./types.ts";

// Negative knowledge: prominent Peruvian public entities NOT covered in MEF Consulta Amigable
const EXCLUDED_ENTITIES: Array<{
  patterns: RegExp[];
  name: string;
  reason: string;
}> = [
  {
    patterns: [/\bessalud\b/i, /\bseguro\s+social\s+de\s+salud\b/i],
    name: "EsSalud",
    reason:
      "EsSalud pertenece al ámbito de FONAFE y no integra el Presupuesto del Sector Público reportado en Consulta Amigable (SIAF). Su ejecución se consulta en los reportes financieros de FONAFE / EsSalud.",
  },
  {
    patterns: [/\bfonafe\b/i],
    name: "FONAFE",
    reason:
      "Las empresas públicas bajo el ámbito de FONAFE tienen presupuesto propio fuera de Consulta Amigable (SIAF).",
  },
  {
    patterns: [/\bpetroperu\b/i],
    name: "Petroperú",
    reason:
      "Petroperú es empresa estatal fuera del Presupuesto del Sector Público en Consulta Amigable (SIAF).",
  },
  {
    patterns: [/\bsedapal\b/i],
    name: "SEDAPAL",
    reason:
      "SEDAPAL pertenece al ámbito FONAFE y no aparece como pliego/ejecutora en Consulta Amigable.",
  },
  {
    patterns: [/\bbanco\s+de\s+la\s+nacion\b/i],
    name: "Banco de la Nación",
    reason:
      "El Banco de la Nación es empresa estatal bajo FONAFE y no está incluido en Consulta Amigable.",
  },
  {
    patterns: [
      /\belectroperu\b/i,
      /\bcorpac\b/i,
      /\bserpost\b/i,
      /\benapu\b/i,
      /\bagrobanco\b/i,
      /\bcofide\b/i,
    ],
    name: "Empresa estatal FONAFE",
    reason:
      "Las empresas estatales bajo FONAFE no forman parte del Presupuesto del Sector Público en Consulta Amigable.",
  },
];

// High-frequency Peruvian public-sector acronyms -> canonical entity_id
const ACRONYM_MAP: Record<string, string> = {
  minsa: "E.11.011",
  "ministerio de salud": "E.11.011",
  minedu: "E.10.010",
  "ministerio de educacion": "E.10.010",
  mef: "E.09.009",
  "ministerio de economia": "E.09.009",
  "ministerio de economia y finanzas": "E.09.009",
  mtc: "E.36.036",
  "ministerio de transportes": "E.36.036",
  "ministerio de transportes y comunicaciones": "E.36.036",
  pcm: "E.01.001",
  "presidencia del consejo de ministros": "E.01.001",
  midis: "E.40.040",
  mininter: "E.07.007",
  mindef: "E.26.026",
  minjus: "E.06.006",
  minjusdh: "E.06.006",
  minam: "E.05.005",
  minem: "E.16.016",
  mincetur: "E.35.035",
  mincul: "E.03.003",
  mimp: "E.39.039",
  mtpe: "E.12.012",
  midagri: "E.13.013",
  minagri: "E.13.013",
  "ministerio de agricultura": "E.13.013",
  "ministerio de agricultura y riego": "E.13.013",
  produce: "E.38.038",
  mvcs: "E.37.037",
  vivienda: "E.37.037",
  rree: "E.08.008",
  cancilleria: "E.08.008",
  inei: "E.01.002",
  servir: "E.01.023",
  devida: "E.01.012",
  ceplan: "E.01.016",
  osiptel: "E.01.019",
  osinergmin: "E.01.020",
  sunass: "E.01.021",
  ositran: "E.01.022",
  concytec: "E.01.114",
  indecopi: "E.01.183",
  sernanp: "E.05.050",
  oefa: "E.05.051",
  senace: "E.05.052",
  igp: "E.05.112",
  inpe: "E.06.061",
  sunarp: "E.06.067",
  migraciones: "E.07.073",
  proinversion: "E.09.055",
  sunat: "E.09.057",
  oece: "E.09.059",
  osce: "E.09.059",
  onp: "E.09.095",
  sunedu: "E.10.118",
  ipd: "E.10.342",
  ins: "E.11.131",
  susalud: "E.11.134",
  sis: "E.11.135",
  inen: "E.11.136",
  senasa: "E.13.160",
  inia: "E.13.163",
  ana: "E.13.164",
  serfor: "E.13.165",
  indeci: "E.26.006",
  reniec: "E.33.033",
  onpe: "E.32.032",
  jne: "E.31.031",
  sutran: "E.36.202",
  atu: "E.36.203",
  cofopri: "E.37.211",
  imarpe: "E.38.240",
  contraloria: "E.19.019",
  cgr: "E.19.019",
  "poder judicial": "E.04.004",
  pj: "E.04.004",
  "ministerio publico": "E.22.022",
  fiscalia: "E.22.022",
  congreso: "E.28.028",
  defensoria: "E.20.020",
  mml: "MUNI.301250",
  "municipalidad metropolitana de lima": "MUNI.301250",
  // Programas y Unidades Ejecutoras clave
  pronied: "UE.1253",
  "provias nacional": "UE.1078",
  "pro vias nacional": "UE.1078",
  "provias descentralizado": "UE.1250",
  "pro vias descentralizado": "UE.1250",
  agrorural: "UE.1296",
  "agro rural": "UE.1296",
  pronis: "UE.1655",
  pronabec: "UE.1438",
  "cuna mas": "UE.1426",
  foncodes: "UE.1427",
  juntos: "UE.1428",
  "pension 65": "UE.1441",
  "qali warma": "UE.1456",
  "wasi mikuna": "UE.1456",
  pae: "UE.1786",
  pais: "UE.1674",
  contigo: "UE.1723",
};

const DEPARTMENT_NAMES_NORM = new Map<string, string>([
  ["amazonas", "01"],
  ["ancash", "02"],
  ["apurimac", "03"],
  ["arequipa", "04"],
  ["ayacucho", "05"],
  ["cajamarca", "06"],
  ["callao", "07"],
  ["cusco", "08"],
  ["cuzco", "08"],
  ["huancavelica", "09"],
  ["huanuco", "10"],
  ["ica", "11"],
  ["junin", "12"],
  ["la libertad", "13"],
  ["lambayeque", "14"],
  ["lima", "15"],
  ["loreto", "16"],
  ["madre de dios", "17"],
  ["moquegua", "18"],
  ["pasco", "19"],
  ["piura", "20"],
  ["puno", "21"],
  ["san martin", "22"],
  ["tacna", "23"],
  ["tumbes", "24"],
  ["ucayali", "25"],
]);

export function normalizeText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[.,:/()_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function expandAbbreviations(norm: string): string {
  return norm
    .replace(/\bm\s+de\b/g, "ministerio de")
    .replace(/\bgob\s+reg\b/g, "gobierno regional")
    .replace(/\bgore\b/g, "gobierno regional")
    .replace(/\bgr\b/g, "gobierno regional")
    .replace(/\bmun\b/g, "municipalidad")
    .replace(/\bmuni\b/g, "municipalidad")
    .replace(/\bmd\b/g, "municipalidad distrital")
    .replace(/\bmp\b/g, "municipalidad provincial")
    .replace(/\bhosp\b/g, "hospital")
    .replace(/\bu\s+n\b/g, "universidad nacional")
    .replace(/\bdir\s+reg\b/g, "direccion regional")
    .replace(/\bcuzco\b/g, "cusco")
    .replace(/\s+/g, " ")
    .trim();
}

function buildHierarchy(
  e: CatalogEntity,
  catalog?: CatalogSnapshot,
): EntityHierarchy {
  const nivelRaw = e.nivel ?? e.params["1"];
  const nivel: "E" | "R" | "M" | null =
    nivelRaw === "E" || nivelRaw === "R" || nivelRaw === "M" ? nivelRaw : null;
  const secCode = e.sector ?? e.params["2"];
  const pliCode = e.pliego ?? e.params["3"];

  const entitiesList = Array.isArray(catalog?.entities)
    ? catalog.entities
    : null;
  let sector: EntityHierarchy["sector"] = null;
  if (nivel && secCode) {
    const secId = `${nivel}.${secCode}`;
    const secEnt = entitiesList?.find((x) => x.id === secId);
    sector = {
      id: secId,
      code: secCode,
      nombre: secEnt?.nombre ?? secId,
    };
  }

  let pliego: EntityHierarchy["pliego"] = null;
  if (nivel && secCode && pliCode) {
    const pliId = `${nivel}.${secCode}.${pliCode}`;
    const pliEnt = entitiesList?.find((x) => x.id === pliId);
    pliego = {
      id: pliId,
      code: pliCode,
      nombre: pliEnt?.nombre ?? pliId,
    };
  }

  return { nivel, sector, pliego };
}

function toCandidate(
  e: CatalogEntity,
  catalog?: CatalogSnapshot,
): EntityCandidate {
  return {
    id: e.id,
    kind: e.kind,
    label_mef: e.label_mef,
    nombre: e.nombre,
    departamento: e.departamento,
    provincia: e.provincia,
    ruc: e.ruc,
    hierarchy: buildHierarchy(e, catalog),
    ...(e.historical ? { historical: true } : {}),
    ...(e.active_years ? { active_years: e.active_years } : {}),
    ...(e.replaced_by ? { replaced_by: e.replaced_by } : {}),
    pim_ref: e.pim_ref,
    cli: `amigable budget get --entity ${e.id}`,
  };
}

function toResolved(
  e: CatalogEntity,
  resolvedFrom: string,
  match: ResolvedEntity["match"],
  catalog?: CatalogSnapshot,
): ResolvedEntity {
  return {
    id: e.id,
    kind: e.kind,
    label_mef: e.label_mef,
    nombre: e.nombre,
    params: e.params,
    departamento: e.departamento,
    provincia: e.provincia,
    ruc: e.ruc,
    hierarchy: buildHierarchy(e, catalog),
    ...(e.historical ? { historical: true } : {}),
    ...(e.active_years ? { active_years: e.active_years } : {}),
    ...(e.replaced_by ? { replaced_by: e.replaced_by } : {}),
    resolved_from: resolvedFrom,
    match,
  };
}

/**
 * Optimal String Alignment (Damerau-Levenshtein) edit distance with early bailout.
 * Used exclusively as an offline suggestion fallback when strict search finds 0 candidates.
 */
function editDistanceBounded(a: string, b: string, maxDist: number): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0),
  );
  for (let i = 0; i <= m; i++) {
    const row = dp[i];
    if (row) row[0] = i;
  }
  for (let j = 0; j <= n; j++) {
    const row0 = dp[0];
    if (row0) row0[j] = j;
  }
  for (let i = 1; i <= m; i++) {
    const row = dp[i];
    const prev = dp[i - 1];
    const prev2 = i > 1 ? dp[i - 2] : undefined;
    if (!row || !prev) continue;
    let rowMin = maxDist + 1;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        (prev[j] ?? maxDist + 1) + 1,
        (row[j - 1] ?? maxDist + 1) + 1,
        (prev[j - 1] ?? maxDist + 1) + cost,
      );
      if (prev2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, (prev2[j - 2] ?? maxDist + 1) + 1);
      }
      row[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return maxDist + 1;
  }
  return dp[m]?.[n] ?? maxDist + 1;
}

function maxFuzzyDistForToken(tok: string): number {
  if (tok.length <= 3) return 0;
  if (tok.length <= 6) return 1;
  return 2;
}

function pimNum(e: CatalogEntity): number {
  return e.pim_ref ? Number(e.pim_ref) : 0;
}

export interface SearchEntityOptions {
  query: string;
  type?: EntityKind | string;
  departamento?: string;
  limit?: number;
}

function normalizeTypeFilter(raw?: string): EntityKind[] | null {
  if (!raw) return null;
  const n = normalizeText(raw);
  const map: Record<string, EntityKind[]> = {
    nivel: ["nivel"],
    sector: ["sector"],
    pliego: ["pliego", "gobierno_regional"],
    gore: ["gobierno_regional"],
    gobierno_regional: ["gobierno_regional"],
    regional: ["gobierno_regional"],
    ejecutora: ["ejecutora"],
    ue: ["ejecutora"],
    muni: ["municipalidad"],
    municipalidad: ["municipalidad"],
    mancomunidad: ["mancomunidad"],
    agregado_municipal: ["agregado_municipal"],
    munis: ["agregado_municipal"],
    territorio: ["territorio"],
    geo: ["territorio"],
  };
  return map[n] ?? null;
}

function checkNegativeKnowledge(raw: string): void {
  const norm = normalizeText(raw);
  for (const item of EXCLUDED_ENTITIES) {
    if (item.patterns.some((rx) => rx.test(norm))) {
      throw new AmigableError({
        code: "ENTITY_NOT_IN_SOURCE",
        message: `${item.name} no está incluida en MEF Consulta Amigable. ${item.reason}`,
        exitCode: 2,
        details: { query: raw, entity_recognized: item.name },
        nextSteps: [
          {
            why: "Consultar qué entidades cubre Consulta Amigable",
            cli: "amigable methodology trampas",
            mcp: { tool: "get_methodology", arguments: { doc: "trampas" } },
          },
        ],
      });
    }
  }
}

function buildTerritorialCandidates(
  depCode: string,
  catalog: CatalogSnapshot,
): CatalogEntity[] {
  const out: CatalogEntity[] = [];
  const depName =
    [...DEPARTMENT_NAMES_NORM.entries()].find(([, c]) => c === depCode)?.[0] ??
    "";

  // 1. GORE matching department
  const gores = catalog.entities.filter(
    (e) =>
      e.kind === "gobierno_regional" &&
      expandAbbreviations(normalizeText(e.nombre)).includes(depName),
  );
  out.push(...gores);

  // 2. Municipalidad Provincial / Metropolitana capital (ubigeo DD0101 or name match)
  const capitalUbigeo = `${depCode}0101`;
  const capital = catalog.entities.find(
    (e) => e.kind === "municipalidad" && e.ubigeo === capitalUbigeo,
  );
  if (capital) out.push(capital);

  // 3. Agregado municipal del departamento (MUNIS.DD)
  const munis = catalog.entities.find((e) => e.id === `MUNIS.${depCode}`);
  if (munis) out.push(munis);

  // 4. Gasto total de los 3 niveles ejecutado en el departamento (GEO.DD)
  const geo = catalog.entities.find((e) => e.id === `GEO.${depCode}`);
  if (geo) out.push(geo);

  return out;
}

export function searchEntities(
  catalog: CatalogSnapshot,
  opts: SearchEntityOptions,
): {
  exact_match: ResolvedEntity | null;
  candidates: EntityCandidate[];
  territorial_disambiguation: boolean;
  fuzzy_match?: boolean;
  related_sector?: EntityCandidate | null;
} {
  const raw = opts.query.trim();
  const limit = Math.min(Math.max(opts.limit ?? 8, 1), 25);

  checkNegativeKnowledge(raw);

  // 1. Exact typed entity_id match (case-insensitive)
  const upper = raw.toUpperCase();
  const byId = catalog.entities.find((e) => e.id.toUpperCase() === upper);
  if (byId) {
    const parentSectorId =
      byId.kind === "pliego" && byId.nivel === "E" && byId.sector
        ? `E.${byId.sector}`
        : null;
    const parentSector = parentSectorId
      ? (catalog.entities.find((e) => e.id === parentSectorId) ?? null)
      : null;
    return {
      exact_match: toResolved(byId, raw, "exact_id", catalog),
      candidates: [
        toCandidate(byId, catalog),
        ...(parentSector ? [toCandidate(parentSector, catalog)] : []),
      ],
      territorial_disambiguation: false,
      related_sector: parentSector ? toCandidate(parentSector, catalog) : null,
    };
  }

  // 1b. Direct 11-digit Peruvian RUC lookup (20xxxxxxxxx)
  if (/^20\d{9}$/.test(raw)) {
    const byRuc = catalog.entities.filter((e) => e.ruc === raw);
    if (byRuc.length === 1 && byRuc[0]) {
      return {
        exact_match: toResolved(byRuc[0], raw, "ruc"),
        candidates: [toCandidate(byRuc[0])],
        territorial_disambiguation: false,
      };
    }
    if (byRuc.length > 1) {
      // Prefer pliego/gobierno_regional/municipalidad over nested ejecutora sharing the same RUC
      const priority = (k: EntityKind) =>
        k === "pliego" || k === "gobierno_regional" || k === "municipalidad"
          ? 0
          : 1;
      const sorted = [...byRuc].sort(
        (a, b) => priority(a.kind) - priority(b.kind) || pimNum(b) - pimNum(a),
      );
      const topLevel = sorted.filter((e) => priority(e.kind) === 0);
      if (topLevel.length === 1 && topLevel[0]) {
        return {
          exact_match: toResolved(topLevel[0], raw, "ruc", catalog),
          candidates: sorted
            .slice(0, limit)
            .map((e) => toCandidate(e, catalog)),
          territorial_disambiguation: false,
        };
      }
      return {
        exact_match: null,
        candidates: sorted.slice(0, limit).map((e) => toCandidate(e, catalog)),
        territorial_disambiguation: false,
      };
    }
  }

  // 2. Direct numeric SEC_EJEC or 6-digit UBIGEO lookup
  if (/^\d{1,6}$/.test(raw)) {
    const byUbigeo =
      raw.length === 6 ? catalog.entities.filter((e) => e.ubigeo === raw) : [];
    if (byUbigeo.length === 1 && byUbigeo[0]) {
      const e = byUbigeo[0];
      return {
        exact_match: toResolved(e, raw, "ubigeo"),
        candidates: [toCandidate(e)],
        territorial_disambiguation: false,
      };
    }
    const bySecEjec = catalog.entities.filter((e) => e.sec_ejec === raw);
    if (bySecEjec.length === 1 && bySecEjec[0]) {
      const e = bySecEjec[0];
      return {
        exact_match: toResolved(e, raw, "sec_ejec"),
        candidates: [toCandidate(e)],
        territorial_disambiguation: false,
      };
    }
    if (bySecEjec.length > 1) {
      const sorted = [...bySecEjec]
        .sort((a, b) => pimNum(b) - pimNum(a))
        .slice(0, limit);
      return {
        exact_match: null,
        candidates: sorted.map((e) => toCandidate(e, catalog)),
        territorial_disambiguation: false,
      };
    }
  }

  const norm = normalizeText(raw);
  const sectorPrefixMatch = /^sector\s+(.+)$/.exec(norm);
  const effectiveType = opts.type ?? (sectorPrefixMatch ? "sector" : undefined);
  const aliasLookupKey = sectorPrefixMatch?.[1]?.trim() ?? norm;

  // 3. Direct acronym alias match:
  // - If caller explicitly asks for `type: "sector"` (or `"sector pcm"`), map acronym -> parent Sector (E.01, E.11, ...).
  // - Otherwise resolve exact_match to the Pliego (keeps `avance minsa`/`pcm` working) AND include its parent Sector in candidates[1] + related_sector.
  if (!opts.departamento && aliasLookupKey in ACRONYM_MAP) {
    const targetId = ACRONYM_MAP[aliasLookupKey];
    const hit = catalog.entities.find((e) => e.id === targetId);
    if (hit) {
      const parentSectorId =
        hit.nivel === "E" && hit.sector ? `E.${hit.sector}` : null;
      const parentSector = parentSectorId
        ? (catalog.entities.find((e) => e.id === parentSectorId) ?? null)
        : null;

      if (
        effectiveType &&
        normalizeTypeFilter(effectiveType)?.includes("sector")
      ) {
        if (parentSector) {
          return {
            exact_match: toResolved(parentSector, raw, "alias", catalog),
            candidates: [
              toCandidate(parentSector, catalog),
              toCandidate(hit, catalog),
            ],
            territorial_disambiguation: false,
            related_sector: toCandidate(parentSector, catalog),
          };
        }
      } else if (!effectiveType) {
        const candidates = [toCandidate(hit, catalog)];
        if (parentSector && parentSector.id !== hit.id) {
          candidates.push(toCandidate(parentSector, catalog));
        }
        return {
          exact_match: toResolved(hit, raw, "alias", catalog),
          candidates,
          territorial_disambiguation: false,
          related_sector:
            parentSector && parentSector.id !== hit.id
              ? toCandidate(parentSector, catalog)
              : null,
        };
      }
    }
  }

  // 4. Bare department name ("cusco", "lima", "callao", "piura", etc.) -> typed 3-4 way territorial disambiguation!
  if (!opts.type && !opts.departamento && DEPARTMENT_NAMES_NORM.has(norm)) {
    const depCode = DEPARTMENT_NAMES_NORM.get(norm);
    if (depCode) {
      const terr = buildTerritorialCandidates(depCode, catalog);
      if (terr.length > 1) {
        return {
          exact_match: null,
          candidates: terr.slice(0, limit).map((e) => toCandidate(e, catalog)),
          territorial_disambiguation: true,
        };
      }
    }
  }

  // 5. Parse inline hints: comma-separated department ("san miguel, lima") and type keywords ("muni", "gore", "hospital")
  let depCodeFilter: string | null = opts.departamento
    ? (DEPARTMENT_NAMES_NORM.get(normalizeText(opts.departamento)) ?? null)
    : null;
  let searchText = raw;

  if (raw.includes(",")) {
    const parts = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const lastPart = parts[parts.length - 1];
    if (lastPart && parts.length >= 2) {
      const maybeDep = DEPARTMENT_NAMES_NORM.get(normalizeText(lastPart));
      if (maybeDep) {
        depCodeFilter = maybeDep;
        searchText = parts.slice(0, -1).join(" ");
      }
    }
  }

  let kindsFilter = normalizeTypeFilter(effectiveType);
  let expanded = expandAbbreviations(
    normalizeText(sectorPrefixMatch?.[1] ?? searchText),
  );

  // Infer type filter from strong prefix tokens ("muni ...", "gore ...")
  if (!kindsFilter) {
    if (/\bmunicipalidad\b/.test(expanded)) {
      kindsFilter = ["municipalidad", "agregado_municipal"];
    } else if (/\bgobierno regional\b/.test(expanded)) {
      kindsFilter = ["gobierno_regional"];
    }
  }

  // Also check if trailing word is a department name when multiple words exist (e.g. "miraflores arequipa"),
  // but NEVER strip when preceded by "de" or "del" (e.g. "municipalidad provincial del cusco").
  const rawTokens = expanded.split(" ").filter(Boolean);
  if (!depCodeFilter && rawTokens.length >= 2) {
    const last = rawTokens[rawTokens.length - 1];
    const prev = rawTokens[rawTokens.length - 2];
    const isPrepositional = prev === "de" || prev === "del";
    if (
      last &&
      !isPrepositional &&
      DEPARTMENT_NAMES_NORM.has(last) &&
      !expanded.startsWith("gobierno regional")
    ) {
      const candidateWithoutDep = rawTokens.slice(0, -1).join(" ");
      if (
        candidateWithoutDep.length >= 3 &&
        candidateWithoutDep !== "municipalidad" &&
        candidateWithoutDep !== "municipalidad distrital" &&
        candidateWithoutDep !== "municipalidad provincial"
      ) {
        depCodeFilter = DEPARTMENT_NAMES_NORM.get(last) ?? null;
        expanded = candidateWithoutDep;
      }
    }
  }

  const STOPWORDS = new Set([
    "de",
    "del",
    "la",
    "el",
    "los",
    "las",
    "y",
    "en",
    "para",
  ]);
  const queryTokens = expanded
    .split(" ")
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));

  if (queryTokens.length === 0) {
    return {
      exact_match: null,
      candidates: [],
      territorial_disambiguation: false,
    };
  }

  let pool = catalog.entities;
  if (kindsFilter) {
    pool = pool.filter((e) => kindsFilter.includes(e.kind));
  }
  if (depCodeFilter) {
    const depNormName =
      [...DEPARTMENT_NAMES_NORM.entries()].find(
        ([, c]) => c === depCodeFilter,
      )?.[0] ?? "";
    pool = pool.filter(
      (e) =>
        e.departamento_code === depCodeFilter ||
        expandAbbreviations(normalizeText(e.nombre)).includes(depNormName),
    );
  }

  const scored: Array<{
    entity: CatalogEntity;
    allInName: boolean;
    exactPhrase: boolean;
    exactName: boolean;
    provincialBoost: boolean;
    pim: number;
  }> = [];
  const wantsDistrital = /\bdistrital\b/.test(expanded);
  const mentionsMuni = /\bmunicipalidad\b/.test(expanded);

  for (const entity of pool) {
    const aliasBlob = entity.historical_aliases?.join(" ") ?? "";
    const nameNorm = expandAbbreviations(
      normalizeText(`${entity.nombre} ${aliasBlob}`),
    );
    const nameCollapsed = nameNorm.replace(/\s+/g, "");
    const hay = expandAbbreviations(
      normalizeText(
        `${entity.nombre} ${aliasBlob} ${entity.departamento ?? ""}`,
      ),
    );
    const hayCollapsed = hay.replace(/\s+/g, "");
    const hayWords = new Set(hay.split(" "));

    const tokenMatches = (tok: string, text: string, collapsed: string) =>
      text.includes(tok) || (tok.length >= 4 && collapsed.includes(tok));

    const allMatch = queryTokens.every((tok) =>
      tokenMatches(tok, hay, hayCollapsed),
    );
    if (!allMatch) continue;

    const allInName = queryTokens.every((tok) =>
      tokenMatches(tok, nameNorm, nameCollapsed),
    );
    const exactName =
      expandAbbreviations(normalizeText(entity.nombre)) === expanded;
    const exactPhrase =
      nameNorm.includes(expanded) ||
      hay.includes(expanded) ||
      queryTokens.every((t) => hayWords.has(t));
    const provincialBoost =
      mentionsMuni &&
      !wantsDistrital &&
      entity.kind === "municipalidad" &&
      /\b(provincial|metropolitana)\b/.test(nameNorm);

    scored.push({
      entity,
      allInName,
      exactPhrase,
      exactName,
      provincialBoost,
      pim: pimNum(entity),
    });
  }

  // Prefer exactName matches if present; otherwise rank by name-match coverage first
  // (e.g. "municipalidad de cuzco" puts Municipalidad Provincial del Cuzco ahead of Megantoni),
  // then exactPhrase, active before historical, provincial boost, then PIM desc (for display ONLY).
  const exactNames = scored.filter((s) => s.exactName);
  const finalPool = exactNames.length > 0 ? exactNames : scored;
  finalPool.sort((a, b) => {
    if (a.allInName !== b.allInName) return a.allInName ? -1 : 1;
    if (a.exactPhrase !== b.exactPhrase) return a.exactPhrase ? -1 : 1;
    const aHist = Boolean(a.entity.historical);
    const bHist = Boolean(b.entity.historical);
    if (aHist !== bHist) return aHist ? 1 : -1;
    if (a.provincialBoost !== b.provincialBoost)
      return a.provincialBoost ? -1 : 1;
    return b.pim - a.pim;
  });

  if (finalPool.length === 1 && finalPool[0]) {
    const e = finalPool[0].entity;
    return {
      exact_match: toResolved(e, raw, "unique_search"),
      candidates: [toCandidate(e)],
      territorial_disambiguation: false,
    };
  }

  if (finalPool.length > 0) {
    return {
      exact_match: null,
      candidates: finalPool.slice(0, limit).map((s) => toCandidate(s.entity)),
      territorial_disambiguation: false,
    };
  }

  // 6. Offline typo-tolerant fuzzy fallback (Damerau-Levenshtein) ONLY when strict search finds 0 matches.
  // SAFETY INVARIANT: fuzzy fallback NEVER returns exact_match (always requires user/agent confirmation).
  const fuzzyScored = new Map<
    string,
    { entity: CatalogEntity; dist: number; pim: number }
  >();

  // 6a. Check fuzzy match against curated acronyms/institutional full names
  if (!opts.type && !opts.departamento) {
    const maxFullDist = expanded.length <= 6 ? 1 : 2;
    for (const [aliasKey, targetId] of Object.entries(ACRONYM_MAP)) {
      const d = editDistanceBounded(expanded, aliasKey, maxFullDist);
      if (d <= maxFullDist) {
        const ent = catalog.entities.find((e) => e.id === targetId);
        if (ent) {
          const prev = fuzzyScored.get(ent.id);
          if (!prev || d < prev.dist) {
            fuzzyScored.set(ent.id, { entity: ent, dist: d, pim: pimNum(ent) });
          }
        }
      }
    }
  }

  // 6b. Token-level fuzzy match against catalog entities (tolerates 1-2 char typos per token)
  const fuzzyPool = depCodeFilter ? pool : catalog.entities;
  for (const entity of fuzzyPool) {
    if (kindsFilter && !kindsFilter.includes(entity.kind)) continue;
    const aliasBlob = entity.historical_aliases?.join(" ") ?? "";
    const entWords = expandAbbreviations(
      normalizeText(`${entity.nombre} ${aliasBlob}`),
    )
      .split(" ")
      .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
    if (entWords.length === 0) continue;

    let totalDist = 0;
    let ok = true;
    for (const qTok of queryTokens) {
      const budget = maxFuzzyDistForToken(qTok);
      let best = budget + 1;
      for (const eWord of entWords) {
        if (eWord === qTok || (qTok.length >= 4 && eWord.includes(qTok))) {
          best = 0;
          break;
        }
        const d = editDistanceBounded(qTok, eWord, budget);
        if (d < best) best = d;
        if (best === 0) break;
      }
      if (best > budget) {
        ok = false;
        break;
      }
      totalDist += best;
    }
    if (!ok) continue;
    const prev = fuzzyScored.get(entity.id);
    if (!prev || totalDist < prev.dist) {
      fuzzyScored.set(entity.id, {
        entity,
        dist: totalDist,
        pim: pimNum(entity),
      });
    }
  }

  if (fuzzyScored.size > 0) {
    const rankedFuzzy = [...fuzzyScored.values()].sort((a, b) => {
      if (a.dist !== b.dist) return a.dist - b.dist;
      const aHist = Boolean(a.entity.historical);
      const bHist = Boolean(b.entity.historical);
      if (aHist !== bHist) return aHist ? 1 : -1;
      return b.pim - a.pim;
    });
    return {
      exact_match: null,
      candidates: rankedFuzzy.slice(0, limit).map((s) => toCandidate(s.entity)),
      territorial_disambiguation: false,
      fuzzy_match: true,
    };
  }

  return {
    exact_match: null,
    candidates: [],
    territorial_disambiguation: false,
  };
}

export function resolveEntityOrThrow(
  catalog: CatalogSnapshot,
  rawInput: string,
): ResolvedEntity {
  const res = searchEntities(catalog, { query: rawInput, limit: 8 });
  if (res.exact_match) return res.exact_match;

  if (res.candidates.length === 0) {
    throw new AmigableError({
      code: "ENTITY_NOT_FOUND",
      message: `No se encontró ninguna entidad para "${rawInput}" en el catálogo ${catalog.year}.`,
      exitCode: 2,
      details: { query: rawInput, catalog_year: catalog.year },
      nextSteps: [
        {
          why: "Buscar con un término más corto o sigla (ej. minsa, gore cusco, san miguel, lima)",
          cli: `amigable entity search "${rawInput.split(" ")[0] ?? rawInput}"`,
          mcp: {
            tool: "search_entity",
            arguments: { query: rawInput.split(" ")[0] ?? rawInput },
          },
        },
      ],
    });
  }

  const msg = res.territorial_disambiguation
    ? `"${rawInput}" tiene múltiples interpretaciones presupuestales válidas (GORE, Municipalidad Provincial, agregado de municipalidades y gasto de los 3 niveles en el departamento). Elige un entity_id explícito.`
    : `"${rawInput}" coincide con ${res.candidates.length} entidades. amigable nunca elige automáticamente; especifica el entity_id exacto.`;

  throw new AmigableError({
    code: "AMBIGUOUS_ENTITY",
    message: msg,
    exitCode: 2,
    details: {
      query: rawInput,
      territorial_disambiguation: res.territorial_disambiguation,
      candidates: res.candidates,
    },
    nextSteps: res.candidates.slice(0, 4).map((c) => ({
      why: `Consultar ${c.nombre} (${c.kind}${c.departamento ? `, ${c.departamento}` : ""})`,
      cli: c.cli,
      mcp: { tool: "query_budget", arguments: { entity: c.id } },
    })),
  });
}

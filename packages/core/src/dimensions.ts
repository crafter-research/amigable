import { AmigableError } from "./errors.ts";
import type { ApParam, DimensionKey, ScopeKind, SortField } from "./types.ts";

const CURRENT_CALENDAR_YEAR = new Date().getUTCFullYear();
export const MIN_SUPPORTED_YEAR = 2016;
// Never allow future fiscal years: MEF Navegar_7 silently serves the previous year under HTTP 200.
// Automatically rolls over to 2027 on Jan 1, 2027.
export const MAX_SUPPORTED_YEAR = Math.max(2026, CURRENT_CALENDAR_YEAR);
export const DEFAULT_YEAR = MAX_SUPPORTED_YEAR;
export const MAX_PSIZE = 1000;
export const MAX_PAGES_PER_CALL = 5;
export const REGLAS_VERSION = "2026.1";

export interface DimensionDef {
  key: DimensionKey;
  mefCode: string;
  labelEs: string;
  requiredParents: string[];
  piaPimNull: boolean;
  requiresEntityForUnbounded?: boolean;
}

export const DIMENSIONS: Record<DimensionKey, DimensionDef> = {
  nivel: {
    key: "nivel",
    mefCode: "1",
    labelEs: "Nivel de Gobierno",
    requiredParents: [],
    piaPimNull: false,
  },
  sector: {
    key: "sector",
    mefCode: "2",
    labelEs: "Sector",
    requiredParents: ["1"],
    piaPimNull: false,
  },
  pliego: {
    key: "pliego",
    mefCode: "3",
    labelEs: "Pliego",
    requiredParents: ["1", "2"],
    piaPimNull: false,
  },
  ejecutora: {
    key: "ejecutora",
    mefCode: "4",
    labelEs: "Unidad Ejecutora",
    requiredParents: ["1"],
    piaPimNull: false,
  },
  subtipo_local: {
    key: "subtipo_local",
    mefCode: "37",
    labelEs: "Gob.Loc./Mancom.",
    requiredParents: ["1"],
    piaPimNull: false,
  },
  departamento: {
    key: "departamento",
    mefCode: "5",
    labelEs: "Departamento (Municipal)",
    requiredParents: ["1", "37"],
    piaPimNull: false,
  },
  provincia: {
    key: "provincia",
    mefCode: "6",
    labelEs: "Provincia",
    requiredParents: ["1", "37", "5"],
    piaPimNull: false,
  },
  municipalidad: {
    key: "municipalidad",
    mefCode: "7",
    labelEs: "Municipalidad",
    requiredParents: ["1", "37"],
    piaPimNull: false,
  },
  mancomunidad: {
    key: "mancomunidad",
    mefCode: "36",
    labelEs: "Mancomunidad",
    requiredParents: ["1", "37"],
    piaPimNull: false,
  },
  categoria: {
    key: "categoria",
    mefCode: "30",
    labelEs: "Categoría Presupuestal",
    requiredParents: [],
    piaPimNull: false,
  },
  proyecto: {
    key: "proyecto",
    mefCode: "31",
    labelEs: "Producto / Proyecto",
    requiredParents: [],
    piaPimNull: false,
    requiresEntityForUnbounded: true,
  },
  actividad_obra: {
    key: "actividad_obra",
    mefCode: "32",
    labelEs: "Act. / Acción de Inv. / Obra",
    requiredParents: ["31"],
    piaPimNull: false,
  },
  meta: {
    key: "meta",
    mefCode: "13",
    labelEs: "Meta Presupuestal (Física)",
    requiredParents: [],
    piaPimNull: false,
    requiresEntityForUnbounded: true,
  },
  funcion: {
    key: "funcion",
    mefCode: "8",
    labelEs: "Función",
    requiredParents: [],
    piaPimNull: false,
  },
  division: {
    key: "division",
    mefCode: "33",
    labelEs: "División Funcional",
    requiredParents: ["8"],
    piaPimNull: false,
  },
  grupo_funcional: {
    key: "grupo_funcional",
    mefCode: "34",
    labelEs: "Grupo Funcional",
    requiredParents: ["8", "33"],
    piaPimNull: false,
  },
  fuente: {
    key: "fuente",
    mefCode: "14",
    labelEs: "Fuente de Financiamiento",
    requiredParents: [],
    piaPimNull: false,
  },
  rubro: {
    key: "rubro",
    mefCode: "15",
    labelEs: "Rubro",
    requiredParents: [],
    piaPimNull: false,
  },
  tipo_recurso: {
    key: "tipo_recurso",
    mefCode: "17",
    labelEs: "Tipo de Recurso",
    requiredParents: ["14", "15"],
    piaPimNull: false,
  },
  generica: {
    key: "generica",
    mefCode: "24",
    labelEs: "Genérica",
    requiredParents: [],
    piaPimNull: false,
  },
  subgenerica: {
    key: "subgenerica",
    mefCode: "25",
    labelEs: "Sub-Genérica",
    requiredParents: ["24"],
    piaPimNull: false,
  },
  subgenerica_detalle: {
    key: "subgenerica_detalle",
    mefCode: "26",
    labelEs: "Detalle Sub-Genérica",
    requiredParents: ["24", "25"],
    piaPimNull: false,
  },
  especifica: {
    key: "especifica",
    mefCode: "27",
    labelEs: "Específica",
    requiredParents: ["24", "25", "26"],
    piaPimNull: false,
  },
  especifica_detalle: {
    key: "especifica_detalle",
    mefCode: "28",
    labelEs: "Detalle Específica",
    requiredParents: ["24", "25", "26", "27"],
    piaPimNull: false,
  },
  ubicacion: {
    key: "ubicacion",
    mefCode: "21",
    labelEs: "Departamento (Meta)",
    requiredParents: [],
    piaPimNull: false,
  },
  trimestre: {
    key: "trimestre",
    mefCode: "22",
    labelEs: "Trimestre",
    requiredParents: [],
    piaPimNull: true,
  },
  mes: {
    key: "mes",
    mefCode: "23",
    labelEs: "Mes",
    requiredParents: [],
    piaPimNull: true,
  },
};

export const CANONICAL_PARAM_ORDER: string[] = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "37",
  "5",
  "6",
  "7",
  "36",
  "30",
  "31",
  "32",
  "8",
  "33",
  "34",
  "13",
  "14",
  "15",
  "17",
  "24",
  "25",
  "26",
  "27",
  "28",
  "21",
  "22",
  "23",
];

export const SERVER_SORT_MAP: Record<Exclude<SortField, "saldo">, string> = {
  pia: "col1",
  pim: "col2",
  comp_anual: "col3",
  comp_mensual: "col4",
  devengado: "col5",
  girado: "col6",
  avance: "col7",
  certificacion: "col8",
};

export const VALID_SERVER_COLS = new Set(Object.values(SERVER_SORT_MAP));

export function scopeToAp(scope: ScopeKind): ApParam {
  switch (scope) {
    case "actividades":
      return "Actividad";
    case "proyectos":
      return "Proyecto";
    default:
      return "ActProy";
  }
}

export function validateYear(year: number): void {
  if (
    !Number.isInteger(year) ||
    year < MIN_SUPPORTED_YEAR ||
    year > MAX_SUPPORTED_YEAR
  ) {
    const note =
      year >= 1999 && year <= 2015
        ? `El año ${year} usa un esquema histórico anterior (Navegar_${year <= 2003 ? "base" : year === 2004 ? "1" : year <= 2006 ? "2" : year <= 2008 ? "3" : year <= 2011 ? "4" : year <= 2013 ? "5" : "6"}.aspx); v1 soporta ${MIN_SUPPORTED_YEAR}-${MAX_SUPPORTED_YEAR} (Navegar_7.aspx).`
        : `Año fuera de rango. v1 soporta ${MIN_SUPPORTED_YEAR}-${MAX_SUPPORTED_YEAR}.`;
    throw new AmigableError({
      code: "UNSUPPORTED_YEAR",
      message: note,
      exitCode: 2,
      details: {
        year,
        supported_range: [MIN_SUPPORTED_YEAR, MAX_SUPPORTED_YEAR],
      },
      nextSteps: [
        {
          why: "Reintentar con un año fiscal soportado (2016-2026)",
          cli: `amigable budget get --year ${DEFAULT_YEAR}`,
        },
      ],
    });
  }
}

export const DIMENSION_KEYS = Object.keys(DIMENSIONS) as DimensionKey[];

// Ambiguous terms (entidad, partida, inversion) are intentionally NOT aliased:
// they map to several MEF dimensions or collide with genérica aliases.
export const DIMENSION_ALIASES: Readonly<Record<string, DimensionKey>> = {
  programa: "categoria",
  programas: "categoria",
  programa_presupuestal: "categoria",
  programas_presupuestales: "categoria",
  pp: "categoria",
  categorias: "categoria",
  categoria_presupuestal: "categoria",
  cat: "categoria",
  unidad_ejecutora: "ejecutora",
  unidades_ejecutoras: "ejecutora",
  ue: "ejecutora",
  ejecutoras: "ejecutora",
  pliegos: "pliego",
  sectores: "sector",
  funciones: "funcion",
  func: "funcion",
  divisiones: "division",
  division_funcional: "division",
  grupo: "grupo_funcional",
  grupos: "grupo_funcional",
  grupos_funcionales: "grupo_funcional",
  genericas: "generica",
  generica_gasto: "generica",
  generica_de_gasto: "generica",
  gen: "generica",
  subgenericas: "subgenerica",
  sub_generica: "subgenerica",
  sub_genericas: "subgenerica",
  subgen: "subgenerica",
  especificas: "especifica",
  esp: "especifica",
  fuentes: "fuente",
  fuente_financiamiento: "fuente",
  fuente_de_financiamiento: "fuente",
  ff: "fuente",
  rubros: "rubro",
  proyectos: "proyecto",
  obras: "proyecto",
  proyectos_inversion: "proyecto",
  proyectos_de_inversion: "proyecto",
  proy: "proyecto",
  cui: "proyecto",
  metas: "meta",
  meta_fisica: "meta",
  sec_func: "meta",
  meses: "mes",
  mensual: "mes",
  trimestres: "trimestre",
  trimestral: "trimestre",
  trim: "trimestre",
  departamentos: "departamento",
  region: "departamento",
  regiones: "departamento",
  dep: "departamento",
  dpto: "departamento",
  provincias: "provincia",
  municipalidades: "municipalidad",
  municipios: "municipalidad",
  distritos: "municipalidad",
  muni: "municipalidad",
  mancomunidades: "mancomunidad",
  nivel_gobierno: "nivel",
  nivel_de_gobierno: "nivel",
  niveles: "nivel",
  gobierno: "nivel",
  territorio: "ubicacion",
};

export function normalizeDimensionInput(raw: string): string {
  return raw
    .trim()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[\s-]+/g, "_")
    .toLowerCase();
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (curr[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + cost,
      );
    }
    prev = curr;
  }
  return prev[b.length] ?? Math.max(a.length, b.length);
}

/**
 * Closest candidate within `maxDistance` edits (default: 1 for inputs of
 * <= 4 chars, otherwise 2). Returns undefined when nothing is close enough.
 */
export function suggestClosest(
  input: string,
  candidates: readonly string[],
  maxDistance?: number,
): string | undefined {
  const limit = maxDistance ?? (input.length <= 4 ? 1 : 2);
  let best: { value: string; dist: number } | undefined;
  for (const candidate of candidates) {
    const dist = levenshtein(input, candidate);
    if (dist > limit) continue;
    if (!best || dist < best.dist) best = { value: candidate, dist };
  }
  return best?.value;
}

export function suggestDimensionKey(raw: string): DimensionKey | undefined {
  const norm = normalizeDimensionInput(raw);
  const hit = suggestClosest(norm, [
    ...DIMENSION_KEYS,
    ...Object.keys(DIMENSION_ALIASES),
  ]);
  if (!hit) return undefined;
  return hit in DIMENSIONS
    ? (hit as DimensionKey)
    : DIMENSION_ALIASES[hit as keyof typeof DIMENSION_ALIASES];
}

export function parseDimensionKey(input: string): DimensionKey {
  const norm = normalizeDimensionInput(input);
  if (norm in DIMENSIONS) {
    return norm as DimensionKey;
  }
  const mapped = DIMENSION_ALIASES[norm];
  if (mapped) return mapped;
  const suggestion = suggestDimensionKey(input);
  throw new AmigableError({
    code: "INVALID_DIMENSION",
    message: suggestion
      ? `Dimensión desconocida: "${input}". ¿Quisiste decir "${suggestion}"?`
      : `Dimensión desconocida: "${input}". Usa una de: ${DIMENSION_KEYS.join(", ")}.`,
    exitCode: 2,
    details: {
      input,
      param: "by",
      ...(suggestion ? { suggestion } : {}),
      valid_dimensions: DIMENSION_KEYS,
    },
    nextSteps: [
      ...(suggestion
        ? [
            {
              why: `Reintentar con la dimensión sugerida "${suggestion}"`,
              cli: `amigable budget get --by ${suggestion}`,
              mcp: { tool: "query_budget", arguments: { by: suggestion } },
            },
          ]
        : []),
      {
        why: "Ver las dimensiones válidas y sus alias",
        cli: "amigable methodology dimensiones",
        mcp: { tool: "get_methodology", arguments: { doc: "dimensiones" } },
      },
    ],
  });
}

// Observed on apps5.mineco.gob.pe (2026-12-03):
// Genericas 2.0, 2.4, 2.5 exist under BOTH 5-2-* (corriente) and 6-2-* (capital).
export const GENERICA_ALIASES: Record<string, string> = {
  "2.1": "5-2-1",
  "21": "5-2-1",
  "5-21": "5-2-1",
  personal: "5-2-1",
  "2.2": "5-2-2",
  "22": "5-2-2",
  "5-22": "5-2-2",
  pensiones: "5-2-2",
  "2.3": "5-2-3",
  "23": "5-2-3",
  "5-23": "5-2-3",
  "bienes y servicios": "5-2-3",
  "2.6": "6-2-6",
  "26": "6-2-6",
  "6-26": "6-2-6",
  inversion: "6-2-6",
  inversión: "6-2-6",
  activos: "6-2-6",
  "2.7": "6-2-7",
  "27": "6-2-7",
  "6-27": "6-2-7",
  "2.8": "7-2-8",
  "28": "7-2-8",
  "7-28": "7-2-8",
  deuda: "7-2-8",
  "5-20": "5-2-0",
  "6-20": "6-2-0",
  "5-24": "5-2-4",
  "6-24": "6-2-4",
  "5-25": "5-2-5",
  "6-25": "6-2-5",
};

const AMBIGUOUS_GENERICAS: Record<string, [string, string]> = {
  "2.0": ["5-2-0", "6-2-0"],
  "2.4": ["5-2-4", "6-2-4"],
  "2.5": ["5-2-5", "6-2-5"],
};

export const GENERICA_DISPLAY_ALIAS: Record<string, string> = {
  "5-2-0": "5-2.0",
  "5-2-1": "2.1",
  "5-2-2": "2.2",
  "5-2-3": "2.3",
  "5-2-4": "5-2.4",
  "5-2-5": "5-2.5",
  "6-2-0": "6-2.0",
  "6-2-4": "6-2.4",
  "6-2-5": "6-2.5",
  "6-2-6": "2.6",
  "6-2-7": "2.7",
  "7-2-8": "2.8",
};

export const FUENTE_ALIASES: Record<string, string> = {
  "1": "1",
  ro: "1",
  "recursos ordinarios": "1",
  "2": "2",
  rdr: "2",
  "recursos directamente recaudados": "2",
  "3": "3",
  rooc: "3",
  credito: "3",
  crédito: "3",
  "4": "4",
  dyt: "4",
  donaciones: "4",
  "5": "5",
  rd: "5",
  "recursos determinados": "5",
};

export const RUBRO_ALIASES: Record<string, string> = {
  "00": "00",
  ro: "00",
  "04": "04",
  "07": "07",
  foncomun: "07",
  "08": "08",
  impuestos: "08",
  "09": "09",
  rdr: "09",
  "13": "13",
  dyt: "13",
  "15": "15",
  foncor: "15",
  "18": "18",
  canon: "18",
  "19": "19",
  rooc: "19",
};

export const DEPARTAMENTO_META_CODES: Record<string, string> = {
  "01": "AMAZONAS",
  "02": "ANCASH",
  "03": "APURIMAC",
  "04": "AREQUIPA",
  "05": "AYACUCHO",
  "06": "CAJAMARCA",
  "07": "PROVINCIA CONSTITUCIONAL DEL CALLAO",
  "08": "CUSCO",
  "09": "HUANCAVELICA",
  "10": "HUANUCO",
  "11": "ICA",
  "12": "JUNIN",
  "13": "LA LIBERTAD",
  "14": "LAMBAYEQUE",
  "15": "LIMA",
  "16": "LORETO",
  "17": "MADRE DE DIOS",
  "18": "MOQUEGUA",
  "19": "PASCO",
  "20": "PIURA",
  "21": "PUNO",
  "22": "SAN MARTIN",
  "23": "TACNA",
  "24": "TUMBES",
  "25": "UCAYALI",
  "98": "EXTERIOR",
};

export function resolveGenericaAlias(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (/^[567]-2-[0-8]$/.test(clean)) return clean;
  const amb = AMBIGUOUS_GENERICAS[clean];
  if (amb) {
    throw new AmigableError({
      code: "AMBIGUOUS_ALIAS",
      message: `La genérica "${raw}" existe en gasto corriente (${amb[0]}) y gasto de capital (${amb[1]}). Especifica el código exacto.`,
      exitCode: 2,
      details: { input: raw, candidates: amb },
    });
  }
  const hit = GENERICA_ALIASES[clean];
  if (hit) return hit;
  throw new AmigableError({
    code: "UNKNOWN_ALIAS",
    message: `Genérica desconocida: "${raw}". Usa 2.1, 2.2, 2.3, 2.6, 2.7, 2.8 o el código completo (ej. 5-2-3, 6-2-6).`,
    exitCode: 2,
    details: { input: raw },
  });
}

export function resolveFuenteAlias(raw: string): string {
  const clean = raw.trim().toLowerCase();
  const hit = FUENTE_ALIASES[clean];
  if (hit) return hit;
  throw new AmigableError({
    code: "UNKNOWN_ALIAS",
    message: `Fuente de financiamiento desconocida: "${raw}". Usa 1-5 o RO, RDR, ROOC, DyT, RD.`,
    exitCode: 2,
    details: { input: raw },
  });
}

export function resolveRubroAlias(raw: string): string {
  const clean = raw.trim().toLowerCase();
  const hit = RUBRO_ALIASES[clean];
  if (hit) return hit;
  if (/^\d{2}$/.test(clean)) return clean;
  throw new AmigableError({
    code: "UNKNOWN_ALIAS",
    message: `Rubro desconocido: "${raw}". Usa 00, 04, 07 (FONCOMUN), 08, 09 (RDR), 13 (DyT), 15 (FONCOR), 18 (CANON), 19 (ROOC).`,
    exitCode: 2,
    details: { input: raw },
  });
}

export function resolveUbicacionAlias(raw: string): string {
  const clean = raw.trim();
  if (/^\d{2}$/.test(clean) && clean in DEPARTAMENTO_META_CODES) return clean;
  const norm = clean
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase();
  if (norm === "CALLAO") return "07";
  for (const [code, name] of Object.entries(DEPARTAMENTO_META_CODES)) {
    if (name === norm || name.includes(norm)) return code;
  }
  throw new AmigableError({
    code: "UNKNOWN_ALIAS",
    message: `Departamento / ubicación desconocida: "${raw}".`,
    exitCode: 2,
    details: { input: raw },
  });
}

export function parseSortSpec(raw?: string): {
  field: SortField;
  order: "asc" | "desc";
} {
  if (!raw) return { field: "pim", order: "desc" };
  const trimmed = raw.trim().toLowerCase();
  let order: "asc" | "desc" = "desc";
  let name = trimmed;
  if (trimmed.startsWith("-")) {
    order = "desc";
    name = trimmed.slice(1);
  } else if (trimmed.startsWith("+")) {
    order = "asc";
    name = trimmed.slice(1);
  }
  const allowed: Record<string, SortField> = {
    pia: "pia",
    pim: "pim",
    cert: "certificacion",
    certificacion: "certificacion",
    comp_anual: "comp_anual",
    comp_mensual: "comp_mensual",
    dev: "devengado",
    devengado: "devengado",
    girado: "girado",
    avance: "avance",
    saldo: "saldo",
  };
  const field = allowed[name];
  if (!field) {
    throw new AmigableError({
      code: "INVALID_SORT",
      message: `Criterio de ordenamiento inválido: "${raw}". Usa pia, pim, certificacion, comp_anual, comp_mensual, devengado, girado, avance o saldo.`,
      exitCode: 2,
      details: { input: raw, valid: Object.keys(allowed) },
    });
  }
  return { field, order };
}

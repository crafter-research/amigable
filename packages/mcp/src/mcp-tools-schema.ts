import { z } from "zod";
import {
  MAX_SUPPORTED_YEAR,
  METHODOLOGY_DOCS,
  MIN_SUPPORTED_YEAR,
} from "../../core/src/index.ts";

export interface ToolDescriptor {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: true;
    idempotentHint: true;
    openWorldHint: boolean;
  };
}

const STANDARD_ENVELOPE_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    schemaVersion: { type: "string" },
    command: { type: "string" },
    entity: { type: ["object", "null"] },
    summary: { type: ["object", "null"] },
    rows: { type: "array", items: { type: "object" } },
    warnings: { type: "array", items: { type: "object" } },
    provenance: { type: "object" },
  },
  required: ["ok", "schemaVersion"],
};

const SEARCH_ENTITY_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    schemaVersion: { type: "string" },
    catalog_year: { type: "integer" },
    catalog_as_of: { type: "string" },
    ruc_matched_count: { type: ["integer", "null"] },
    exact_match: { type: ["object", "null"] },
    territorial_disambiguation: { type: "boolean" },
    fuzzy_match: { type: "boolean" },
    candidates: { type: "array", items: { type: "object" } },
  },
  required: ["ok", "candidates"],
};

const LIST_CATALOG_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    schemaVersion: { type: "string" },
    kind: { type: "string" },
    year: { type: "integer" },
    total: { type: "integer" },
    items: { type: "array", items: { type: "object" } },
  },
  required: ["ok", "kind", "items"],
};

const SERVER_STATUS_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    schemaVersion: { type: "string" },
    version: { type: "string" },
    year: { type: "integer" },
    cutoffs: { type: "object" },
    catalog: { type: "object" },
    checks: { type: "array", items: { type: "object" } },
  },
  required: ["ok", "version", "cutoffs", "catalog"],
};

const METHODOLOGY_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    id: { type: "string" },
    uri: { type: "string" },
    markdown: { type: "string" },
  },
  required: ["id", "markdown"],
};

export const FULL_FILTERS_JSON_SCHEMA = {
  type: "object",
  properties: {
    categoria: {
      type: "string",
      description:
        "Programa/categoría presupuestal (código 4 dígitos o texto, ej. '0068' o 'materno').",
    },
    proyecto: {
      type: "string",
      description: "Código de producto/proyecto CUI (ej. '2640680').",
    },
    funcion: {
      type: "string",
      description: "Función (código 2 dígitos o texto, ej. '20' o 'salud').",
    },
    division: {
      type: "string",
      description: "División funcional (código 3 dígitos).",
    },
    grupo_funcional: {
      type: "string",
      description: "Grupo funcional (código 4 dígitos).",
    },
    fuente: {
      type: "string",
      description: "Fuente de financiamiento (ej. 'RO', 'RDR', 'RD', '1'-'5').",
    },
    rubro: {
      type: "string",
      description: "Rubro (ej. 'canon', 'foncomun', '00', '18').",
    },
    generica: {
      type: "string",
      description: "Genérica de gasto (ej. '2.1', '2.3', '2.6', 'inversion').",
    },
    subgenerica: {
      type: "string",
      description: "Subgenérica de gasto (ej. '6-2-6-2').",
    },
    subgenerica_detalle: {
      type: "string",
      description: "Subgenérica detalle (código MEF 26=).",
    },
    especifica: {
      type: "string",
      description: "Específica de gasto (código MEF 27=).",
    },
    ubicacion: {
      type: "string",
      description: "Departamento de ejecución geográfica (ej. 'cusco', '08').",
    },
    trimestre: {
      type: "string",
      description: "Trimestre (1 a 4).",
    },
  },
  additionalProperties: false,
} as const;

export const FullFiltersZod = z
  .object({
    categoria: z.string().optional(),
    proyecto: z.string().optional(),
    funcion: z.string().optional(),
    division: z.string().optional(),
    grupo_funcional: z.string().optional(),
    fuente: z.string().optional(),
    rubro: z.string().optional(),
    generica: z.string().optional(),
    subgenerica: z.string().optional(),
    subgenerica_detalle: z.string().optional(),
    especifica: z.string().optional(),
    ubicacion: z.string().optional(),
    trimestre: z.string().optional(),
  })
  .strict();

export const SearchEntityArgs = z
  .object({
    query: z.string().min(1),
    type: z.string().optional(),
    departamento: z.string().optional(),
    limit: z.number().int().min(1).max(25).optional(),
  })
  .strict();

export const GetOverviewArgs = z
  .object({
    entity: z.string().optional(),
    year: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
    source: z.enum(["diario", "mensual"]).optional(),
  })
  .strict();

export const QueryBudgetArgs = z
  .object({
    entity: z.string().optional(),
    year: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
    source: z.enum(["diario", "mensual"]).optional(),
    by: z.string().optional(),
    filters: FullFiltersZod.optional(),
    scope: z.enum(["todo", "actividades", "proyectos"]).optional(),
    sort: z.string().optional(),
    top: z.number().int().min(1).max(50).optional(),
    compareYear: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
  })
  .strict();

export const CompareEntitiesArgs = z
  .object({
    entities: z.array(z.string().min(1)).min(2).max(10),
    year: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
    source: z.enum(["diario", "mensual"]).optional(),
    by: z
      .enum([
        "categoria",
        "funcion",
        "generica",
        "fuente",
        "rubro",
        "ubicacion",
      ])
      .optional(),
    filters: FullFiltersZod.optional(),
    scope: z.enum(["todo", "actividades", "proyectos"]).optional(),
    sort: z.string().optional(),
    top: z.number().int().min(1).max(30).optional(),
  })
  .strict();

export const QuerySeriesArgs = z
  .object({
    entity: z.string().optional(),
    from: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
    to: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
    freq: z.enum(["anual", "mensual"]).optional(),
    source: z.enum(["diario", "mensual"]).optional(),
    filters: FullFiltersZod.optional(),
    scope: z.enum(["todo", "actividades", "proyectos"]).optional(),
  })
  .strict();

export const ProjectAlertsArgs = z
  .object({
    entity: z.string().min(1),
    year: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
    source: z.enum(["diario", "mensual"]).optional(),
    top: z.number().int().min(1).max(50).optional(),
    minPim: z.number().min(0).optional(),
    avanceMax: z.number().min(0).max(100).optional(),
  })
  .strict();

export const GetProjectArgs = z
  .object({
    cui: z.string().min(4).max(8),
    year: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
  })
  .strict();

export const ListCatalogArgs = z
  .object({
    kind: z.enum(["categorias", "funciones", "fuentes", "rubros", "genericas"]),
    filter: z.string().optional(),
    limit: z.number().int().min(1).max(200).optional(),
  })
  .strict();

export const ServerStatusArgs = z
  .object({
    full: z.boolean().optional(),
    year: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
  })
  .strict();

export const GetMethodologyArgs = z
  .object({
    doc: z.enum(["ejecucion", "trampas", "reglas", "dimensiones"]).optional(),
  })
  .strict();

export const TOOL_CATALOG: readonly ToolDescriptor[] = [
  {
    name: "search_entity",
    title: "Buscar entidad del Estado peruano (MEF + RUC)",
    description:
      "Busca entidades públicas en el catálogo local 2026 (3,177 entidades, 1,835 con RUC oficial SUNAT verificado, 0 llamadas de red). Acepta nombre, sigla, entity_id, UBIGEO, SEC_EJEC o RUC de 11 dígitos. Detecta entidades fuera del SIAF (EsSalud, FONAFE) y desambigua los 4 sentidos de Cusco, Lima y Callao.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          minLength: 1,
          description:
            "Nombre, sigla (MINSA, MML, GORE), RUC (11 dígitos), UBIGEO, SEC_EJEC o entity_id.",
        },
        type: {
          type: "string",
          description:
            "Filtro opcional: nivel, sector, pliego, gore, ejecutora, municipalidad, mancomunidad, munis, territorio.",
        },
        departamento: {
          type: "string",
          description: "Filtro por departamento.",
        },
        limit: { type: "integer", minimum: 1, maximum: 25 },
      },
      required: ["query"],
      additionalProperties: false,
    },
    outputSchema: SEARCH_ENTITY_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "get_overview",
    title: "Resumen ejecutivo de ejecución SIAF (equivalente a `avance`)",
    description:
      "Devuelve en una sola llamada la cascada SIAF completa (PIA, PIM, Certificado, Compromiso Anual/Mensual, Devengado, Girado), saldos por fase, cuello de botella, desglose por genérica y top 5 proyectos de inversión por mayor saldo por gastar.",
    inputSchema: {
      type: "object",
      properties: {
        entity: {
          type: "string",
          description:
            "entity_id (ej. 'E.11.011', 'MUNI.300684'), RUC o texto único (ej. 'minsa'). Omitir para Total Nacional.",
        },
        year: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
        source: { type: "string", enum: ["diario", "mensual"] },
      },
      additionalProperties: false,
    },
    outputSchema: STANDARD_ENVELOPE_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "query_budget",
    title: "Consultar ejecución presupuestal (MEF Consulta Amigable)",
    description:
      "Consulta PIA, PIM, Certificación, Compromiso Anual/Mensual, Devengado, Girado, saldos por fase y cuello de botella en centavos exactos (2016-2026) con validación fail-closed.",
    inputSchema: {
      type: "object",
      properties: {
        entity: {
          type: "string",
          description:
            "entity_id, RUC o texto único (ej. 'minsa'). Omitir para Total Nacional.",
        },
        year: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
        source: { type: "string", enum: ["diario", "mensual"] },
        by: {
          type: "string",
          description:
            "Dimensión de desglose (debe ser inferior o distinta a la entidad/filtros): generica, fuente, rubro, funcion, division, grupo_funcional, categoria, proyecto, subgenerica, especifica, mes, trimestre, nivel, sector, pliego, ejecutora, municipalidad, departamento, provincia, ubicacion.",
        },
        filters: FULL_FILTERS_JSON_SCHEMA,
        scope: { type: "string", enum: ["todo", "actividades", "proyectos"] },
        sort: { type: "string" },
        top: { type: "integer", minimum: 1, maximum: 50 },
        compareYear: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
      },
      additionalProperties: false,
    },
    outputSchema: STANDARD_ENVELOPE_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "compare_entities",
    title: "Comparar y rankear 2 a 10 entidades y sus programas (MEF)",
    description:
      "Compara entre 2 y 10 entidades públicas lado a lado bajo el mismo corte SIAF y opcionalmente cruza sus programas presupuestales, funciones o genéricas en común.",
    inputSchema: {
      type: "object",
      properties: {
        entities: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 2,
          maxItems: 10,
        },
        year: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
        source: { type: "string", enum: ["diario", "mensual"] },
        by: {
          type: "string",
          enum: [
            "categoria",
            "funcion",
            "generica",
            "fuente",
            "rubro",
            "ubicacion",
          ],
        },
        filters: FULL_FILTERS_JSON_SCHEMA,
        scope: { type: "string", enum: ["todo", "actividades", "proyectos"] },
        sort: { type: "string" },
        top: { type: "integer", minimum: 1, maximum: 30 },
      },
      required: ["entities"],
      additionalProperties: false,
    },
    outputSchema: STANDARD_ENVELOPE_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "query_series",
    title: "Consultar serie temporal presupuestal (anual o mensual)",
    description:
      "Extrae serie temporal anual (2016-2026) o mensual continua (YYYY-MM, max 5 años) filtrada por entidad y cualquiera de los filtros oficiales del MEF.",
    inputSchema: {
      type: "object",
      properties: {
        entity: { type: "string" },
        from: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
        to: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
        freq: { type: "string", enum: ["anual", "mensual"] },
        source: { type: "string", enum: ["diario", "mensual"] },
        filters: FULL_FILTERS_JSON_SCHEMA,
        scope: { type: "string", enum: ["todo", "actividades", "proyectos"] },
      },
      additionalProperties: false,
    },
    outputSchema: STANDARD_ENVELOPE_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "project_alerts",
    title: "Alertas y ranking de proyectos de inversión por saldo (MEF)",
    description:
      "Lista proyectos de inversión de una entidad ordenados por mayor saldo por devengar con banderas determinísticas y enlace Invierte.pe SSI.",
    inputSchema: {
      type: "object",
      properties: {
        entity: { type: "string", minLength: 1 },
        year: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
        source: { type: "string", enum: ["diario", "mensual"] },
        top: { type: "integer", minimum: 1, maximum: 50 },
        minPim: { type: "number", minimum: 0 },
        avanceMax: { type: "number", minimum: 0, maximum: 100 },
      },
      required: ["entity"],
      additionalProperties: false,
    },
    outputSchema: STANDARD_ENVELOPE_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "get_project",
    title:
      "Inspeccionar proyecto de inversión por CUI (SIAF + Invierte.pe SSI)",
    description:
      "Desagrega un proyecto de inversión por CUI (7 dígitos) por nivel de gobierno (E/R/M) y unidades ejecutoras, e integra la ficha técnica de Invierte.pe SSI (avance físico F12-B vs financiero, costo viable vs actualizado, plazo y beneficiarios).",
    inputSchema: {
      type: "object",
      properties: {
        cui: { type: "string", minLength: 4, maxLength: 8 },
        year: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
      },
      required: ["cui"],
      additionalProperties: false,
    },
    outputSchema: STANDARD_ENVELOPE_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "list_catalog",
    title:
      "Listar clasificadores offline (programas, funciones, fuentes, rubros, genéricas)",
    description:
      "Lista sin llamadas de red las 91 categorías/programas presupuestales, 25 funciones, fuentes de financiamiento, rubros o genéricas de gasto del catálogo 2026.",
    inputSchema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["categorias", "funciones", "fuentes", "rubros", "genericas"],
        },
        filter: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200 },
      },
      required: ["kind"],
      additionalProperties: false,
    },
    outputSchema: LIST_CATALOG_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: "server_status",
    title: "Estado del servidor, cortes SIAF diario/mensual y catálogo",
    description:
      "Verifica conectividad con MEF Consulta Amigable, fechas de corte vigentes (diario y mensual), integridad del catálogo local 2026 y cobertura de RUC.",
    inputSchema: {
      type: "object",
      properties: {
        full: { type: "boolean" },
        year: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
      },
      additionalProperties: false,
    },
    outputSchema: SERVER_STATUS_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "get_methodology",
    title: "Leer metodología SIAF, trampas MEF y reglas de alertas",
    description:
      "Devuelve la documentación verificada del dominio presupuestal peruano (ejecucion, trampas, reglas o dimensiones).",
    inputSchema: {
      type: "object",
      properties: {
        doc: {
          type: "string",
          enum: [...METHODOLOGY_DOCS],
        },
      },
      additionalProperties: false,
    },
    outputSchema: METHODOLOGY_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

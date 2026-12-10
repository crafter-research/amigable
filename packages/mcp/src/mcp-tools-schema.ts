import { z } from "zod";
import {
  DIMENSION_KEYS,
  FEEDBACK_IMPACTS,
  FEEDBACK_LIMITS,
  FEEDBACK_TOOL_NAMES,
  FEEDBACK_TYPES,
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
    readOnlyHint: boolean;
    destructiveHint?: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

/** Core hard cap enforced by compareEntities (packages/core/src/analytics.ts). */
export const COMPARE_MAX_ENTITIES = 25;

export const COMPARE_BY_DIMENSIONS = [
  "categoria",
  "funcion",
  "generica",
  "fuente",
  "rubro",
  "ubicacion",
] as const;

const BY_CONTEXT_RULE =
  "No uses una dimensión ya fijada por la entidad (ej. entity municipalidad + by=municipalidad, o pliego + by=pliego).";

const BY_ALIAS_HINT =
  "Acepta alias en español: programa→categoria, unidad ejecutora→ejecutora, region→departamento, plurales y tildes.";

export const BY_DIMENSIONS_DESCRIPTION = `Dimensiones válidas: ${DIMENSION_KEYS.join(", ")}. ${BY_ALIAS_HINT} ${BY_CONTEXT_RULE}`;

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
    provincia: {
      type: "string",
      description:
        "Provincia municipal por nombre o código DD.PP / DDPP (ej. 'huamalies', '10.05', '1005'). Activa automáticamente nivel municipal 1=M&37=M&5=DD&6=PP.",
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
    provincia: z.string().optional(),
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

const SUBMIT_FEEDBACK_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    ok: { type: "boolean" },
    schemaVersion: { type: "string" },
    dry_run: { type: "boolean" },
    id: { type: "string" },
    status: { type: "string" },
    count: { type: "integer" },
    payload: { type: "object" },
  },
  required: ["ok"],
};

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
    by: z.union([z.string(), z.tuple([z.string(), z.string()])]).optional(),
    filters: FullFiltersZod.optional(),
    scope: z.enum(["todo", "actividades", "proyectos"]).optional(),
    sort: z.string().optional(),
    top: z
      .union([z.number().int().min(1).max(200), z.literal("all")])
      .optional(),
    cursor: z.string().min(1).optional(),
    format: z.enum(["full", "rows"]).optional(),
    output: z.enum(["inline", "resource"]).optional(),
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
    entities: z.array(z.string().min(1)).min(2).max(COMPARE_MAX_ENTITIES),
    year: z
      .number()
      .int()
      .min(MIN_SUPPORTED_YEAR)
      .max(MAX_SUPPORTED_YEAR)
      .optional(),
    source: z.enum(["diario", "mensual"]).optional(),
    by: z.string().min(1).optional(),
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
    by: z.string().optional(),
    cursor: z.string().min(1).optional(),
    filters: FullFiltersZod.optional(),
    scope: z.enum(["todo", "actividades", "proyectos"]).optional(),
    format: z.enum(["full", "rows"]).optional(),
    output: z.enum(["inline", "resource"]).optional(),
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
    filters: FullFiltersZod.optional(),
    top: z
      .union([z.number().int().min(1).max(200), z.literal("all")])
      .optional(),
    cursor: z.string().min(1).optional(),
    format: z.enum(["full", "rows"]).optional(),
    output: z.enum(["inline", "resource"]).optional(),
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
    limit: z.number().int().min(1).max(500).optional(),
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

export const SubmitFeedbackArgs = z
  .object({
    type: z.enum(FEEDBACK_TYPES),
    note: z.string().min(FEEDBACK_LIMITS.noteMin).max(FEEDBACK_LIMITS.noteMax),
    tool: z.enum(FEEDBACK_TOOL_NAMES).optional(),
    task: z.string().max(FEEDBACK_LIMITS.taskMax).optional(),
    expected: z.string().max(FEEDBACK_LIMITS.expectedMax).optional(),
    actual: z.string().max(FEEDBACK_LIMITS.actualMax).optional(),
    impact: z.enum(FEEDBACK_IMPACTS).optional(),
    query_context: z.record(z.unknown()).optional(),
    error_code: z.string().max(64).optional(),
    as_of: z.string().max(40).optional(),
    model: z.string().max(80).optional(),
    user_confirmed: z.boolean(),
    dry_run: z.boolean().optional(),
  })
  .strict();

export const SUBMIT_FEEDBACK_DESCRIPTION =
  "Envía un reporte anónimo a los mantenedores de amigable cuando detectes un defecto real de amigable (cifras no comparables con igual entidad/año/source/as_of, error que contradice el skill, exit 5 / SCHEMA_DRIFT, entidad real faltante tras 2 búsquedas, o fricción de herramienta). En chats pide antes confirmación en 1 línea al usuario y envía solo con user_confirmed: true; usa dry_run: true para mostrar la vista previa exacta. Campos enviados: schema, app, appVersion, surface, type, tool, note, task, expected, actual, impact, queryContext (solo parámetros conocidos del tool, sanitizados), errorCode, asOf, model, userConfirmed. No incluye mensajes del usuario ni datos personales: emails, teléfonos, DNI, URLs no MEF, tokens y rutas locales se redactan. No reportes errores de validación corregidos al reintentar, caídas del MEF (UPSTREAM_*) ni rate limits. Máximo 1 reporte por problema y 3 por conversación.";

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
          oneOf: [
            { type: "string" },
            {
              type: "array",
              items: { type: "string" },
              minItems: 2,
              maxItems: 2,
            },
          ],
          description: `Dimensión 1D o cruce 2D en formato largo (ej. ['pliego','generica']); 'meta' incluye cantidad/unidad/avance físico. ${BY_DIMENSIONS_DESCRIPTION}`,
        },
        filters: FULL_FILTERS_JSON_SCHEMA,
        scope: { type: "string", enum: ["todo", "actividades", "proyectos"] },
        sort: { type: "string" },
        top: {
          oneOf: [
            { type: "integer", minimum: 1, maximum: 200 },
            { type: "string", enum: ["all"] },
          ],
          description:
            "Filas por página (1-200) o 'all' (>200 filas exporta automáticamente a recurso CSV amigable://export/{id}; en cruces 2D sobre HTTP remoto, 'all' respeta el techo de 24s / 20 valores exteriores por llamada y devuelve next_cursor para continuar).",
        },
        cursor: {
          type: "string",
          description:
            "Cursor devuelto en page.next_cursor para continuar paginando bajo el mismo corte as_of.",
        },
        format: {
          type: "string",
          enum: ["full", "rows"],
          description:
            "'full' (default, enriquecido) o 'rows' (solo columnas puras del portal PIA..Girado + año + jerarquía para joins).",
        },
        output: {
          type: "string",
          enum: ["inline", "resource"],
          description:
            "'inline' (default) o 'resource' (guarda CSV descargable en amigable://export/{id} + muestra 10 filas).",
        },
        compareYear: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
          description:
            "Año a comparar (con by='mes' genera curva acumulada y brecha en pp). También se acepta compare_year.",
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
    title: `Comparar y rankear 2 a ${COMPARE_MAX_ENTITIES} entidades y sus programas (MEF)`,
    description: `Compara entre 2 y ${COMPARE_MAX_ENTITIES} entidades públicas lado a lado bajo el mismo corte SIAF y opcionalmente cruza sus programas presupuestales, funciones o genéricas en común.`,
    inputSchema: {
      type: "object",
      properties: {
        entities: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 2,
          maxItems: COMPARE_MAX_ENTITIES,
          description: `2 a ${COMPARE_MAX_ENTITIES} entity_id, RUC o nombres únicos (ej. ['minsa','minedu']). También se acepta un texto separado por comas ('minsa,minedu').`,
        },
        year: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
        source: { type: "string", enum: ["diario", "mensual"] },
        by: {
          type: "string",
          description: `Dimensión común para cruzar: ${COMPARE_BY_DIMENSIONS.join(", ")} (acepta alias como programa→categoria o genéricas→generica).`,
          examples: [...COMPARE_BY_DIMENSIONS],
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
        by: {
          type: "string",
          description: `Desglose opcional en formato panel largo en una sola llamada. ${BY_DIMENSIONS_DESCRIPTION}`,
        },
        cursor: {
          type: "string",
          description:
            "Cursor devuelto en page.next_cursor cuando la serie se trunca por presupuesto de tiempo/peticiones para reanudar desde pending_years.",
        },
        filters: FULL_FILTERS_JSON_SCHEMA,
        scope: { type: "string", enum: ["todo", "actividades", "proyectos"] },
        format: { type: "string", enum: ["full", "rows"] },
        output: { type: "string", enum: ["inline", "resource"] },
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
        filters: FULL_FILTERS_JSON_SCHEMA,
        top: {
          oneOf: [
            { type: "integer", minimum: 1, maximum: 200 },
            { type: "string", enum: ["all"] },
          ],
        },
        cursor: { type: "string" },
        format: { type: "string", enum: ["full", "rows"] },
        output: { type: "string", enum: ["inline", "resource"] },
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
      "Desagrega un proyecto de inversión por CUI (7 dígitos) por nivel de gobierno (E/R/M) y unidades ejecutoras (hasta 500), e integra la ficha técnica de Invierte.pe SSI (avance físico F12-B vs financiero, costo viable vs actualizado, plazo y beneficiarios).",
    inputSchema: {
      type: "object",
      properties: {
        cui: { type: "string", minLength: 4, maxLength: 8 },
        year: {
          type: "integer",
          minimum: MIN_SUPPORTED_YEAR,
          maximum: MAX_SUPPORTED_YEAR,
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 500,
          description: "Máximo de ejecutoras a retornar (default 50, max 500).",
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
  {
    name: "submit_feedback",
    title: "Reportar un problema de amigable a los mantenedores (anónimo)",
    description: SUBMIT_FEEDBACK_DESCRIPTION,
    inputSchema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: [...FEEDBACK_TYPES],
          description:
            "data_quality (cifras dudosas), bug, friction (herramienta incómoda) o feature.",
        },
        note: {
          type: "string",
          minLength: FEEDBACK_LIMITS.noteMin,
          maxLength: FEEDBACK_LIMITS.noteMax,
          description:
            "Descripción técnica del problema (sin datos personales ni mensajes del usuario).",
        },
        tool: {
          type: "string",
          enum: [...FEEDBACK_TOOL_NAMES],
          description: "Tool de consulta involucrado.",
        },
        task: {
          type: "string",
          maxLength: FEEDBACK_LIMITS.taskMax,
          description: "Qué intentabas lograr, en 1 línea.",
        },
        expected: {
          type: "string",
          maxLength: FEEDBACK_LIMITS.expectedMax,
        },
        actual: { type: "string", maxLength: FEEDBACK_LIMITS.actualMax },
        impact: {
          type: "string",
          enum: [...FEEDBACK_IMPACTS],
          description: "Default: minor.",
        },
        query_context: {
          type: "object",
          description:
            "Argumentos del tool que falló (entity, year, by, filters, etc.). Se descartan claves desconocidas y textos largos.",
        },
        error_code: {
          type: "string",
          description: "Código de error devuelto (ej. INVALID_DIMENSION).",
        },
        as_of: {
          type: "string",
          description: "provenance.as_of de la respuesta involucrada.",
        },
        model: { type: "string", description: "Modelo del agente (opcional)." },
        user_confirmed: {
          type: "boolean",
          description:
            "true solo si el usuario aceptó explícitamente el envío. Si es false (y no es dry_run) no se envía nada.",
        },
        dry_run: {
          type: "boolean",
          description:
            "true devuelve la vista previa exacta del payload sanitizado sin enviarlo.",
        },
      },
      required: ["type", "note", "user_confirmed"],
      additionalProperties: false,
    },
    outputSchema: SUBMIT_FEEDBACK_OUTPUT_SCHEMA,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
];

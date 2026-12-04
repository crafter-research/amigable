import { z } from "zod";
import {
  AmigableError,
  DEFAULT_YEAR,
  METHODOLOGY_DOCS,
  compareEntities,
  formatCentavosHuman,
  getMethodologyDoc,
  getProjectAlerts,
  getProjectByCui,
  loadCatalog,
  parseCentavos,
  queryBudget,
  querySeries,
  searchEntities,
} from "../../core/src/index.ts";
import {
  LIST_TTL_MS,
  type McpSession,
  ProtocolError,
  type RequestContext,
  discoverResult,
  initializeResult,
  isObject,
} from "./mcp-session.ts";
import {
  getMcpSkill,
  listAllSkillResources,
  listMcpSkills,
  readSkillDirectory,
  readSkillResource,
} from "./mcp-skills.ts";

export interface DispatchRuntime {
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
}

export interface ToolDescriptor {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    readOnlyHint: true;
    idempotentHint: true;
    openWorldHint: boolean;
  };
}

const LEGACY_RESOURCES = [
  {
    uri: "amigable://methodology/ejecucion",
    name: "ejecucion",
    description: "Fases de ejecución presupuestal SIAF (PIA a Girado).",
    mimeType: "text/markdown",
    docId: "ejecucion",
  },
  {
    uri: "amigable://methodology/trampas",
    name: "trampas",
    description:
      "Errores silenciosos y trampas verificadas del portal MEF Consulta Amigable.",
    mimeType: "text/markdown",
    docId: "trampas",
  },
  {
    uri: "amigable://methodology/reglas",
    name: "reglas",
    description: "Reglas determinísticas de saldos, cuello y alertas CUI.",
    mimeType: "text/markdown",
    docId: "reglas",
  },
  {
    uri: "amigable://catalog/dimensiones",
    name: "dimensiones",
    description: "Catálogo de 26 dimensiones y alias observados del MEF.",
    mimeType: "text/markdown",
    docId: "dimensiones",
  },
] as const;

export const TOOL_CATALOG: readonly ToolDescriptor[] = [
  {
    name: "search_entity",
    title: "Buscar entidad del Estado peruano (MEF)",
    description:
      "Busca entidades públicas en el catálogo local 2026 (3,177 entidades, 0 llamadas de red). Detecta entidades fuera del SIAF (EsSalud, FONAFE) y desambigua los 4 sentidos presupuestales de Cusco, Lima y Callao.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          minLength: 1,
          description:
            "Nombre, sigla (MINSA, MML, GORE), UBIGEO, SEC_EJEC o entity_id.",
        },
        type: {
          type: "string",
          description:
            "Filtro opcional: nivel, sector, pliego, gore, ejecutora, municipalidad, mancomunidad, munis, territorio.",
        },
        departamento: {
          type: "string",
          description: "Filtro opcional por departamento.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: 25,
          description: "Máximo de candidatos (default 8).",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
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
            "entity_id (ej. 'E.11.011', 'MUNI.300684') o texto único (ej. 'minsa'). Omitir para Total Nacional.",
        },
        year: {
          type: "integer",
          minimum: 2016,
          maximum: 2026,
          description: "Año fiscal 2016-2026 (default 2026).",
        },
        source: {
          type: "string",
          enum: ["diario", "mensual"],
          description:
            "Fuente MEF: diario (D-1, default) o mensual (cierre mensual).",
        },
        by: {
          type: "string",
          description:
            "Dimensión de desglose: generica, fuente, rubro, funcion, categoria, proyecto, mes, trimestre, nivel, sector, pliego, ejecutora, municipalidad, departamento, provincia, ubicacion.",
        },
        filters: {
          type: "object",
          properties: {
            funcion: { type: "string" },
            categoria: { type: "string" },
            fuente: { type: "string" },
            rubro: { type: "string" },
            generica: { type: "string" },
            ubicacion: { type: "string" },
            trimestre: { type: "string" },
          },
          additionalProperties: false,
        },
        scope: {
          type: "string",
          enum: ["todo", "actividades", "proyectos"],
        },
        sort: {
          type: "string",
          description:
            "Orden: -pim, -devengado, -avance, -saldo, -certificacion.",
        },
        top: {
          type: "integer",
          minimum: 1,
          maximum: 50,
          description: "Máximo de filas (default 15, max 50).",
        },
        compareYear: {
          type: "integer",
          minimum: 2016,
          maximum: 2026,
          description: "Año a comparar (con by='mes').",
        },
      },
      additionalProperties: false,
    },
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
        year: { type: "integer", minimum: 2016, maximum: 2026 },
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
        filters: {
          type: "object",
          properties: {
            categoria: { type: "string" },
            funcion: { type: "string" },
            fuente: { type: "string" },
            rubro: { type: "string" },
            generica: { type: "string" },
            ubicacion: { type: "string" },
          },
          additionalProperties: false,
        },
        scope: { type: "string", enum: ["todo", "actividades", "proyectos"] },
        sort: { type: "string" },
        top: { type: "integer", minimum: 1, maximum: 30 },
      },
      required: ["entities"],
      additionalProperties: false,
    },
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
      "Extrae serie temporal anual (2016-2026) o mensual continua (YYYY-MM, max 5 años) filtrada por entidad y cualquiera de los 6 grupos de filtros MEF.",
    inputSchema: {
      type: "object",
      properties: {
        entity: { type: "string" },
        from: { type: "integer", minimum: 2016, maximum: 2026 },
        to: { type: "integer", minimum: 2016, maximum: 2026 },
        freq: { type: "string", enum: ["anual", "mensual"] },
        source: { type: "string", enum: ["diario", "mensual"] },
        filters: {
          type: "object",
          properties: {
            categoria: { type: "string" },
            proyecto: { type: "string" },
            funcion: { type: "string" },
            fuente: { type: "string" },
            rubro: { type: "string" },
            generica: { type: "string" },
            ubicacion: { type: "string" },
          },
          additionalProperties: false,
        },
        scope: { type: "string", enum: ["todo", "actividades", "proyectos"] },
      },
      additionalProperties: false,
    },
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
        year: { type: "integer", minimum: 2016, maximum: 2026 },
        source: { type: "string", enum: ["diario", "mensual"] },
        top: { type: "integer", minimum: 1, maximum: 50 },
        minPim: { type: "number", minimum: 0 },
        avanceMax: { type: "number", minimum: 0, maximum: 100 },
      },
      required: ["entity"],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: "get_project",
    title: "Inspeccionar proyecto de inversión por CUI (MEF)",
    description:
      "Desagrega un proyecto de inversión por CUI (7 dígitos) por nivel de gobierno (E/R/M) y unidades ejecutoras, con enlace directo a Invierte.pe SSI.",
    inputSchema: {
      type: "object",
      properties: {
        cui: { type: "string", minLength: 4, maxLength: 8 },
        year: { type: "integer", minimum: 2016, maximum: 2026 },
      },
      required: ["cui"],
      additionalProperties: false,
    },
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
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

const SearchEntityArgs = z.object({
  query: z.string().min(1),
  type: z.string().optional(),
  departamento: z.string().optional(),
  limit: z.number().int().min(1).max(25).optional(),
});

const QueryBudgetArgs = z.object({
  entity: z.string().optional(),
  year: z.number().int().min(2016).max(2026).optional(),
  source: z.enum(["diario", "mensual"]).optional(),
  by: z.string().optional(),
  filters: z
    .object({
      funcion: z.string().optional(),
      categoria: z.string().optional(),
      fuente: z.string().optional(),
      rubro: z.string().optional(),
      generica: z.string().optional(),
      ubicacion: z.string().optional(),
      trimestre: z.string().optional(),
    })
    .optional(),
  scope: z.enum(["todo", "actividades", "proyectos"]).optional(),
  sort: z.string().optional(),
  top: z.number().int().min(1).max(50).optional(),
  compareYear: z.number().int().min(2016).max(2026).optional(),
});

const CompareEntitiesArgs = z.object({
  entities: z.array(z.string().min(1)).min(2).max(10),
  year: z.number().int().min(2016).max(2026).optional(),
  source: z.enum(["diario", "mensual"]).optional(),
  by: z
    .enum(["categoria", "funcion", "generica", "fuente", "rubro", "ubicacion"])
    .optional(),
  filters: z
    .object({
      categoria: z.string().optional(),
      funcion: z.string().optional(),
      fuente: z.string().optional(),
      rubro: z.string().optional(),
      generica: z.string().optional(),
      ubicacion: z.string().optional(),
    })
    .optional(),
  scope: z.enum(["todo", "actividades", "proyectos"]).optional(),
  sort: z.string().optional(),
  top: z.number().int().min(1).max(30).optional(),
});

const QuerySeriesArgs = z.object({
  entity: z.string().optional(),
  from: z.number().int().min(2016).max(2026).optional(),
  to: z.number().int().min(2016).max(2026).optional(),
  freq: z.enum(["anual", "mensual"]).optional(),
  source: z.enum(["diario", "mensual"]).optional(),
  filters: z
    .object({
      categoria: z.string().optional(),
      proyecto: z.string().optional(),
      funcion: z.string().optional(),
      fuente: z.string().optional(),
      rubro: z.string().optional(),
      generica: z.string().optional(),
      ubicacion: z.string().optional(),
    })
    .optional(),
  scope: z.enum(["todo", "actividades", "proyectos"]).optional(),
});

const ProjectAlertsArgs = z.object({
  entity: z.string().min(1),
  year: z.number().int().min(2016).max(2026).optional(),
  source: z.enum(["diario", "mensual"]).optional(),
  top: z.number().int().min(1).max(50).optional(),
  minPim: z.number().min(0).optional(),
  avanceMax: z.number().min(0).max(100).optional(),
});

const GetProjectArgs = z.object({
  cui: z.string().min(4).max(8),
  year: z.number().int().min(2016).max(2026).optional(),
});

const GetMethodologyArgs = z.object({
  doc: z.enum(["ejecucion", "trampas", "reglas", "dimensiones"]).optional(),
});

function escapeMd(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/`/g, "\\`")
    .replace(/[\r\n]+/g, " ");
}

function decToHuman(dec: string | null): string {
  if (dec === null) return "n/a";
  const c = parseCentavos(dec);
  return c === null ? dec : formatCentavosHuman(c);
}

function toolErrorResult(err: unknown): Record<string, unknown> {
  if (err instanceof AmigableError) {
    const body = err.toJSON();
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `[${err.code}] ${err.message}\n${JSON.stringify(body, null, 2)}`,
        },
      ],
      structuredContent: body as unknown as Record<string, unknown>,
    };
  }
  const msg = err instanceof Error ? err.message : String(err);
  const body = {
    ok: false,
    schemaVersion: "1",
    error: {
      code: "INTERNAL_ERROR",
      message: msg,
      exitCode: 1,
      retryable: false,
    },
    nextSteps: [],
  };
  return {
    isError: true,
    content: [{ type: "text", text: `[INTERNAL_ERROR] ${msg}` }],
    structuredContent: body,
  };
}

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error("Request cancelled");
    err.name = "AbortError";
    throw err;
  }
}

async function callTool(
  name: string,
  rawArgs: unknown,
  runtime: DispatchRuntime,
): Promise<Record<string, unknown>> {
  assertNotAborted(runtime.signal);
  try {
    switch (name) {
      case "search_entity": {
        const parsed = SearchEntityArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          throw new ProtocolError(-32602, parsed.error.message);
        }
        const catalog = loadCatalog(DEFAULT_YEAR);
        const res = searchEntities(catalog, {
          query: parsed.data.query,
          type: parsed.data.type,
          departamento: parsed.data.departamento,
          limit: parsed.data.limit ?? 8,
        });
        const payload = {
          ok: true,
          schemaVersion: "1",
          catalog_year: catalog.year,
          catalog_as_of: catalog.as_of,
          exact_match: res.exact_match,
          territorial_disambiguation: res.territorial_disambiguation,
          candidates: res.candidates,
        };
        const lines = res.exact_match
          ? [
              `Coincidencia única: ${escapeMd(res.exact_match.id)} | ${escapeMd(res.exact_match.nombre)} (${res.exact_match.kind})`,
            ]
          : [
              `Candidatos para "${escapeMd(parsed.data.query)}" (${res.candidates.length}):`,
              ...res.candidates.map(
                (c) =>
                  `- \`${escapeMd(c.id)}\` (${c.kind}): ${escapeMd(c.nombre)}`,
              ),
            ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: payload as unknown as Record<string, unknown>,
        };
      }

      case "query_budget": {
        const parsed = QueryBudgetArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          throw new ProtocolError(-32602, parsed.error.message);
        }
        const res = await queryBudget({
          ...parsed.data,
          top: Math.min(parsed.data.top ?? 15, 50),
          onProgress: runtime.onProgress,
        });
        assertNotAborted(runtime.signal);
        const title = res.entity
          ? `${escapeMd(res.entity.nombre)} (${escapeMd(res.entity.id)})`
          : "Total Nacional";
        const lines = [
          `### ${title} — ${String(res.query.year)} (corte ${res.provenance.as_of})`,
          ...(res.summary
            ? [
                `- PIM: ${decToHuman(res.summary.pim)} | Devengado: ${decToHuman(res.summary.devengado)} (${res.summary.avance_pct ?? "n/a"}%) | Saldo: ${decToHuman(res.summary.fases.saldo_por_devengar)}`,
              ]
            : []),
          "",
          "| Código | Concepto | PIM | Devengado | Avance % |",
          "|---|---|---:|---:|---:|",
          ...res.rows
            .slice(0, 15)
            .map(
              (r) =>
                `| ${escapeMd(r.alias ?? r.code)} | ${escapeMd(r.label)} | ${decToHuman(r.pim)} | ${decToHuman(r.devengado)} | ${r.avance_pct ?? "n/a"} |`,
            ),
          "",
          `Fuente (no oficial): ${res.provenance.citation}`,
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: { "pe.crafter.amigable/provenance": res.provenance },
        };
      }

      case "compare_entities": {
        const parsed = CompareEntitiesArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          throw new ProtocolError(-32602, parsed.error.message);
        }
        const res = await compareEntities({
          ...parsed.data,
          top: parsed.data.top ?? 15,
          onProgress: runtime.onProgress,
        });
        assertNotAborted(runtime.signal);
        const comp = res.data?.comparison ?? [];
        const lines = [
          `### Comparativo (${String(res.query.year)}, corte ${res.provenance.as_of})`,
          "",
          "| # | Entidad | PIM | Devengado | Avance % | Saldo |",
          "|---:|---|---:|---:|---:|---:|",
          ...comp.map(
            (c) =>
              `| ${c.rank} | ${escapeMd(c.entity.nombre)} (${escapeMd(c.entity.id)}) | ${decToHuman(c.summary.pim)} | ${decToHuman(c.summary.devengado)} | ${c.summary.avance_pct ?? "n/a"} | ${decToHuman(c.summary.fases.saldo_por_devengar)} |`,
          ),
          "",
          `Fuente (no oficial): ${res.provenance.citation}`,
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: { "pe.crafter.amigable/provenance": res.provenance },
        };
      }

      case "query_series": {
        const parsed = QuerySeriesArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          throw new ProtocolError(-32602, parsed.error.message);
        }
        const res = await querySeries({
          ...parsed.data,
          onProgress: runtime.onProgress,
        });
        assertNotAborted(runtime.signal);
        const pts = res.data?.series ?? [];
        const lines = [
          `### Serie ${res.data?.freq} ${res.data?.from}-${res.data?.to} (${res.entity ? `${escapeMd(res.entity.nombre)} (${res.entity.id})` : "Total Nacional"})`,
          "",
          "| Periodo | PIM | Devengado | Avance % | YoY Dev. |",
          "|---|---:|---:|---:|---:|",
          ...pts
            .slice(-24)
            .map(
              (pt) =>
                `| ${pt.period} | ${decToHuman(pt.pim)} | ${decToHuman(pt.devengado)} | ${pt.avance_acumulado_pct ?? pt.avance_pct ?? "n/a"} | ${pt.yoy_devengado_pct !== null ? `${pt.yoy_devengado_pct}%` : "-"} |`,
            ),
          "",
          `Fuente (no oficial): ${res.provenance.citation}`,
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: { "pe.crafter.amigable/provenance": res.provenance },
        };
      }

      case "project_alerts": {
        const parsed = ProjectAlertsArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          throw new ProtocolError(-32602, parsed.error.message);
        }
        const res = await getProjectAlerts({
          ...parsed.data,
          top: Math.min(parsed.data.top ?? 15, 50),
        });
        assertNotAborted(runtime.signal);
        const lines = [
          `### Alertas de inversión — ${escapeMd(res.entity?.nombre ?? parsed.data.entity)} (corte ${res.provenance.as_of})`,
          ...res.rows.map(
            (r) =>
              `- \`${escapeMd(r.cui ?? r.code)}\`: ${escapeMd(r.label)} · PIM ${decToHuman(r.pim)} · Avance ${r.avance_pct ?? "n/a"}% · Saldo ${decToHuman(r.fases.saldo_por_devengar)}`,
          ),
          "",
          `Fuente (no oficial): ${res.provenance.citation}`,
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: { "pe.crafter.amigable/provenance": res.provenance },
        };
      }

      case "get_project": {
        const parsed = GetProjectArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          throw new ProtocolError(-32602, parsed.error.message);
        }
        const res = await getProjectByCui(parsed.data);
        assertNotAborted(runtime.signal);
        const ssi = res.data?.ssi;
        const lines = [
          `### Proyecto CUI ${escapeMd(parsed.data.cui)} (${String(res.query.year)}, corte ${res.provenance.as_of})`,
          ...(ssi
            ? [
                `- Obra (Invierte.pe SSI): ${escapeMd(ssi.nombre)}`,
                `- Estado: ${escapeMd(ssi.situacion ?? "n/a")} / ${escapeMd(ssi.estado ?? "n/a")} · Avance físico F12-B: ${ssi.avance_fisico_pct ?? "n/a"}% · Avance financiero acum.: ${ssi.avance_financiero_acum_pct ?? "n/a"}%`,
                `- Costo viable: ${decToHuman(ssi.monto_viable)} · Costo actualizado: ${decToHuman(ssi.costo_actualizado)}${ssi.variacion_costo_pct !== null ? ` (${ssi.variacion_costo_pct >= 0 ? "+" : ""}${ssi.variacion_costo_pct}%)` : ""} · Devengado acum.: ${decToHuman(ssi.devengado_acumulado)}`,
                ...(ssi.fecha_inicio_ejecucion || ssi.fecha_fin_ejecucion
                  ? [
                      `- Plazo: ${ssi.fecha_inicio_ejecucion ?? "?"} -> ${ssi.fecha_fin_ejecucion ?? "?"}${ssi.beneficiarios ? ` · Beneficiarios: ${ssi.beneficiarios.toLocaleString("en-US")}` : ""}`,
                    ]
                  : []),
              ]
            : []),
          `- Invierte.pe SSI: ${res.data?.ssi_url ?? "n/a"}`,
          `- Niveles ${String(res.query.year)}: ${(res.data?.por_nivel ?? []).map((n) => `${n.code} (${n.avance_pct ?? "n/a"}%)`).join(", ") || "sin asignación en el año"}`,
          `- Fuente (no oficial): ${res.provenance.citation}`,
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: { "pe.crafter.amigable/provenance": res.provenance },
        };
      }

      case "get_methodology": {
        const parsed = GetMethodologyArgs.safeParse(rawArgs ?? {});
        if (!parsed.success) {
          throw new ProtocolError(-32602, parsed.error.message);
        }
        const doc = getMethodologyDoc(parsed.data.doc);
        return {
          content: [{ type: "text", text: doc.markdown }],
          structuredContent: doc as unknown as Record<string, unknown>,
        };
      }

      default:
        throw new ProtocolError(-32602, `Unknown tool: ${name}`, { name });
    }
  } catch (err) {
    if (err instanceof ProtocolError) throw err;
    if (runtime.signal?.aborted) throw err;
    return toolErrorResult(err);
  }
}

export async function dispatchMcpRequest(
  session: McpSession,
  method: string,
  params: unknown,
  runtime: DispatchRuntime = {},
): Promise<Record<string, unknown>> {
  const context: RequestContext = session.resolve(method, params);

  switch (method) {
    case "initialize":
      return initializeResult(context);

    case "server/discover":
      return discoverResult();

    case "ping":
      return session.wrapResult(context, {});

    case "tools/list": {
      const payload: Record<string, unknown> = {
        tools: TOOL_CATALOG,
        ...(context.era === "modern"
          ? { ttlMs: LIST_TTL_MS, cacheScope: "public" }
          : {}),
      };
      return session.wrapResult(context, payload);
    }

    case "tools/call": {
      if (!isObject(params) || typeof params.name !== "string") {
        throw new ProtocolError(
          -32602,
          "tools/call requires string params.name",
        );
      }
      const result = await callTool(params.name, params.arguments, runtime);
      return session.wrapResult(context, result);
    }

    case "resources/list": {
      const resources = [
        ...LEGACY_RESOURCES.map(({ docId: _docId, ...rest }) => rest),
        ...listAllSkillResources(),
      ];
      const payload: Record<string, unknown> = {
        resources,
        ...(context.era === "modern"
          ? { ttlMs: LIST_TTL_MS, cacheScope: "public" }
          : {}),
      };
      return session.wrapResult(context, payload);
    }

    case "resources/read": {
      if (!isObject(params) || typeof params.uri !== "string") {
        throw new ProtocolError(
          -32602,
          "resources/read requires string params.uri",
        );
      }
      const uri = params.uri;
      const skillFile = readSkillResource(uri);
      if (skillFile) {
        return session.wrapResult(context, {
          contents: [
            {
              uri: skillFile.uri,
              mimeType: skillFile.mimeType,
              text: skillFile.text,
            },
          ],
        });
      }
      const legacy = LEGACY_RESOURCES.find((r) => r.uri === uri);
      if (legacy) {
        const doc = getMethodologyDoc(legacy.docId);
        return session.wrapResult(context, {
          contents: [
            {
              uri: legacy.uri,
              mimeType: legacy.mimeType,
              text: doc.markdown,
            },
          ],
        });
      }
      throw new ProtocolError(-32602, `Unknown resource URI: ${uri}`, { uri });
    }

    case "resources/directory/read": {
      if (!isObject(params) || typeof params.uri !== "string") {
        throw new ProtocolError(
          -32602,
          "resources/directory/read requires string params.uri",
        );
      }
      const children = readSkillDirectory(params.uri);
      return session.wrapResult(context, { resources: children });
    }

    case "skills/list": {
      const skills = listMcpSkills();
      const payload: Record<string, unknown> = {
        skills,
        ...(context.era === "modern"
          ? { ttlMs: LIST_TTL_MS, cacheScope: "public" }
          : {}),
      };
      return session.wrapResult(context, payload);
    }

    case "skills/get": {
      if (!isObject(params) || typeof params.uri !== "string") {
        throw new ProtocolError(
          -32602,
          "skills/get requires string params.uri",
        );
      }
      const skill = getMcpSkill(params.uri);
      return session.wrapResult(context, { skill });
    }

    default:
      throw new ProtocolError(-32601, `Method not found: ${method}`, {
        method,
      });
  }
}

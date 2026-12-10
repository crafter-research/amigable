import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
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
import type { AmigableEnvelope } from "../../core/src/types.ts";
import { type FeedbackHandler, runSubmitFeedback } from "./mcp-feedback.ts";
import {
  COMPARE_MAX_ENTITIES,
  SUBMIT_FEEDBACK_DESCRIPTION,
  SubmitFeedbackArgs,
} from "./mcp-tools-schema.ts";

function decToHuman(dec: string | null): string {
  if (dec === null) return "n/a";
  const c = parseCentavos(dec);
  return formatCentavosHuman(c, false);
}

function escapeMd(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/[\r\n]+/g, " ");
}

function renderMarkdownSummary(env: AmigableEnvelope, maxRows = 15): string {
  const lines: string[] = [];
  const title = env.entity
    ? `${escapeMd(env.entity.nombre)} (${escapeMd(env.entity.id)})`
    : env.command === "project.get"
      ? `Proyecto CUI ${escapeMd(String(env.query.cui ?? ""))}`
      : "Total Nacional";
  lines.push(`### ${title}`);
  lines.push(
    `Corte SIAF: ${env.provenance.as_of} | Año: ${String(env.query.year ?? DEFAULT_YEAR)} | Alcance: ${String(env.query.ap ?? "ActProy")}`,
  );
  lines.push("");

  if (env.summary) {
    lines.push(
      `- PIM: S/ ${decToHuman(env.summary.pim)} | Certificado: S/ ${decToHuman(env.summary.certificacion)} (${env.summary.pct_certificado ?? "n/a"}%) | Devengado: S/ ${decToHuman(env.summary.devengado)} (${env.summary.avance_pct ?? "n/a"}%)`,
    );
    lines.push(
      `- Por certificar: S/ ${decToHuman(env.summary.fases.por_certificar)} | Por devengar: S/ ${decToHuman(env.summary.fases.saldo_por_devengar)} | Cuello: ${env.summary.cuello ?? "ninguno"}`,
    );
    lines.push("");
  }

  if (env.rows.length > 0) {
    lines.push(
      "| Código | Concepto | PIM | Devengado | Avance % | Por devengar | Alertas |",
    );
    lines.push("|---|---|---:|---:|---:|---:|---|");
    for (const r of env.rows.slice(0, maxRows)) {
      const code = escapeMd(r.alias ? `${r.alias} (${r.code})` : r.code);
      const rawLbl =
        r.label.length > 52 ? `${r.label.slice(0, 49)}...` : r.label;
      const lbl = escapeMd(rawLbl);
      lines.push(
        `| ${code} | ${lbl} | ${decToHuman(r.pim)} | ${decToHuman(r.devengado)} | ${r.avance_pct ?? "n/a"} | ${decToHuman(r.fases.saldo_por_devengar)} | ${escapeMd(r.alertas.join(", ") || "-")} |`,
      );
    }
    if (env.page.rest) {
      lines.push(
        `| ... | Otros (${env.page.rest.rows_omitted} filas omitidas) | ${decToHuman(env.page.rest.pim)} | ${decToHuman(env.page.rest.devengado)} | ${env.page.rest.avance_pct ?? "n/a"} | - | - |`,
      );
    }
    lines.push("");
  }

  if (env.warnings.length > 0) {
    for (const w of env.warnings) {
      lines.push(`ADVERTENCIA [${w.code}]: ${escapeMd(w.message)}`);
    }
    lines.push("");
  }

  lines.push(`Fuente (no oficial): ${env.provenance.citation}`);
  return lines.join("\n");
}

function errorResult(err: unknown) {
  if (err instanceof AmigableError) {
    const payload = err.toJSON();
    return {
      isError: true as const,
      content: [
        { type: "text" as const, text: JSON.stringify(payload, null, 2) },
      ],
      structuredContent: payload as unknown as Record<string, unknown>,
    };
  }
  const msg = err instanceof Error ? err.message : String(err);
  const payload = {
    ok: false as const,
    schemaVersion: "1" as const,
    error: {
      code: "INTERNAL_ERROR" as const,
      message: msg,
      exitCode: 1 as const,
      retryable: false,
      details: null,
    },
    nextSteps: [],
  };
  return {
    isError: true as const,
    content: [
      { type: "text" as const, text: JSON.stringify(payload, null, 2) },
    ],
    structuredContent: payload as unknown as Record<string, unknown>,
  };
}

export function createAmigableMcpServer(
  opts: { feedbackHandler?: FeedbackHandler } = {},
): McpServer {
  const server = new McpServer({
    name: "amigable-presupuesto-peru",
    version: "0.2.0",
  });

  // 4 MCP resources (single source of truth from methodology/*.md)
  for (const id of METHODOLOGY_DOCS) {
    const uri =
      id === "dimensiones"
        ? "amigable://catalog/dimensiones"
        : `amigable://methodology/${id}`;
    server.resource(
      `methodology-${id}`,
      uri,
      {
        description: `Guía metodológica MEF/SIAF (${id}) de amigable (no oficial).`,
        mimeType: "text/markdown",
      },
      async () => {
        const doc = getMethodologyDoc(id);
        return {
          contents: [{ uri, mimeType: "text/markdown", text: doc.markdown }],
        };
      },
    );
  }

  // Tool 1: search_entity (offline catalog lookup, 0 GETs)
  server.registerTool(
    "search_entity",
    {
      title: "Buscar entidad publica del Peru (MEF)",
      description:
        "Resuelve texto libre, sigla (MINSA, GORE Cusco, MML), UBIGEO o SEC_EJEC a un entity_id canonico sin hacer llamadas de red. Detecta entidades fuera de Consulta Amigable (EsSalud/FONAFE) y ambiguedades territoriales (Cusco/Lima/Callao).",
      inputSchema: {
        query: z
          .string()
          .min(1)
          .describe(
            "Nombre, sigla, UBIGEO, SEC_EJEC o entity_id (ej. 'minsa', 'san miguel, lima', 'cusco')",
          ),
        type: z
          .string()
          .optional()
          .describe(
            "Filtro opcional: nivel, sector, pliego, gore, ejecutora, municipalidad, mancomunidad, munis, territorio",
          ),
        departamento: z
          .string()
          .optional()
          .describe("Filtro opcional por departamento (ej. 'Lima', 'Cusco')"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe("Maximo de candidatos (default 8)"),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ query, type, departamento, limit }) => {
      try {
        const catalog = loadCatalog(DEFAULT_YEAR);
        const res = searchEntities(catalog, {
          query,
          type,
          departamento,
          limit: limit ?? 8,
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
              `Coincidencia única: ${res.exact_match.id} | ${res.exact_match.nombre} (${res.exact_match.kind})`,
            ]
          : [
              `Candidatos para "${query}" (${res.candidates.length}):`,
              ...res.candidates.map(
                (c) =>
                  `- ${c.id} | ${c.nombre} (${c.kind}${c.departamento ? `, ${c.departamento}` : ""}${c.pim_ref ? `, PIM S/ ${decToHuman(c.pim_ref)}` : ""})`,
              ),
            ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: payload as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // Tool 2: query_budget
  server.registerTool(
    "query_budget",
    {
      title: "Consultar ejecucion presupuestal (MEF Consulta Amigable)",
      description:
        "Consulta PIA, PIM, Certificacion, Compromiso, Devengado, Girado, avance % y brechas por fase al centavo exacto (2016-2026) con validacion en runtime, corte as_of y enlace reproducible al portal MEF.",
      inputSchema: {
        entity: z
          .string()
          .optional()
          .describe(
            "entity_id (ej. 'E.11.011', 'MUNI.300684') o texto unico (ej. 'minsa'). Omitir para Total Nacional.",
          ),
        year: z
          .number()
          .int()
          .min(2016)
          .max(2026)
          .optional()
          .describe("Ano fiscal 2016-2026 (default 2026)"),
        source: z
          .enum(["diario", "mensual"])
          .optional()
          .describe(
            "Fuente MEF: diario (corte D-1, default) o mensual (cierre mensual)",
          ),
        by: z
          .string()
          .optional()
          .describe(
            "Dimension de desagregacion: nivel, sector, pliego, ejecutora, municipalidad, departamento, provincia, categoria, proyecto, funcion, fuente, rubro, generica, subgenerica, ubicacion, trimestre, mes",
          ),
        filters: z
          .object({
            generica: z.string().optional(),
            fuente: z.string().optional(),
            rubro: z.string().optional(),
            funcion: z.string().optional(),
            categoria: z.string().optional(),
            ubicacion: z.string().optional(),
            trimestre: z.string().optional(),
          })
          .optional()
          .describe(
            "Filtros cruzados opcionales (acepta alias: 2.3, 2.6, RO, RDR, FONCOMUN, CANON)",
          ),
        scope: z
          .enum(["todo", "actividades", "proyectos"])
          .optional()
          .describe("Alcance del gasto (default: todo)"),
        sort: z
          .string()
          .optional()
          .describe(
            "Ordenamiento: pim, devengado, certificacion, avance, saldo (prefijo - desc, + asc; default -pim)",
          ),
        top: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Maximo de filas a devolver (default 15, max 50 en MCP)"),
        compareYear: z
          .number()
          .int()
          .min(2016)
          .max(2026)
          .optional()
          .describe(
            "Ano a comparar (con by='mes' genera curva acumulada mensual y brecha en pp)",
          ),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const res = await queryBudget({
          entity: args.entity,
          year: args.year,
          source: args.source,
          by: args.by,
          filters: args.filters,
          scope: args.scope,
          sort: args.sort,
          top: Math.min(args.top ?? 15, 50),
          compareYear: args.compareYear,
        });
        return {
          content: [{ type: "text", text: renderMarkdownSummary(res, 15) }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: {
            "pe.crafter.amigable/provenance": res.provenance,
          },
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // Tool 3: project_alerts
  server.registerTool(
    "project_alerts",
    {
      title: "Alertas de proyectos de inversion por saldo por devengar",
      description:
        "Lista proyectos de inversion (ap=Proyecto) de una entidad ordenados por mayor saldo por devengar (PIM - Devengado), con banderas mecanicas versionadas (SIN_CERTIFICAR, SIN_DEVENGADO, BAJO_PROMEDIO_ENTIDAD, DEVENGADO_SIN_GIRAR, SECUENCIA_INVERTIDA) y enlace Invierte.pe SSI.",
      inputSchema: {
        entity: z
          .string()
          .min(1)
          .describe("entity_id o texto unico de la entidad (requerido)"),
        year: z
          .number()
          .int()
          .min(2016)
          .max(2026)
          .optional()
          .describe("Ano fiscal 2016-2026 (default 2026)"),
        top: z
          .number()
          .int()
          .min(1)
          .max(30)
          .optional()
          .describe("Cantidad de proyectos a mostrar (default 15, max 30)"),
        minPim: z
          .number()
          .min(0)
          .optional()
          .describe("Filtro opcional de PIM minimo en soles"),
        avanceMax: z
          .number()
          .min(0)
          .max(100)
          .optional()
          .describe("Filtro opcional de avance maximo en %"),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const res = await getProjectAlerts({
          entity: args.entity,
          year: args.year,
          top: Math.min(args.top ?? 15, 30),
          minPim: args.minPim,
          avanceMax: args.avanceMax,
        });
        return {
          content: [{ type: "text", text: renderMarkdownSummary(res, 20) }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: {
            "pe.crafter.amigable/provenance": res.provenance,
          },
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // Tool 4: get_project
  server.registerTool(
    "get_project",
    {
      title: "Consultar proyecto de inversion por CUI",
      description:
        "Desagrega un proyecto de inversion (codigo CUI) por nivel de gobierno (E/R/M) y hasta 20 unidades ejecutoras o municipalidades que lo ejecutan, con enlace a Invierte.pe SSI.",
      inputSchema: {
        cui: z
          .string()
          .min(6)
          .max(8)
          .describe("Codigo Unico de Inversiones CUI (ej. '2001621')"),
        year: z
          .number()
          .int()
          .min(2016)
          .max(2026)
          .optional()
          .describe("Ano fiscal 2016-2026 (default 2026)"),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async ({ cui, year }) => {
      try {
        const res = await getProjectByCui({ cui, year });
        const md = [
          renderMarkdownSummary(res, 20),
          `Invierte.pe SSI: ${res.data?.ssi_url ?? ""}`,
        ].join("\n");
        return {
          content: [{ type: "text", text: md }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: {
            "pe.crafter.amigable/provenance": res.provenance,
          },
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // Tool 5: get_methodology
  server.registerTool(
    "get_methodology",
    {
      title: "Consultar metodologia SIAF, trampas y reglas de amigable",
      description:
        "Devuelve los playbooks oficiales de amigable (ejecucion, trampas, reglas, dimensiones) como fallback para clientes MCP que no leen resources.",
      inputSchema: {
        id: z
          .enum(["ejecucion", "trampas", "reglas", "dimensiones"])
          .optional()
          .describe("Documento a leer (default: ejecucion)"),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      try {
        const doc = getMethodologyDoc(id);
        return {
          content: [{ type: "text", text: doc.markdown }],
          structuredContent: doc as unknown as Record<string, unknown>,
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // Tool 6: compare_entities
  server.registerTool(
    "compare_entities",
    {
      title: `Comparar y rankear 2 a ${COMPARE_MAX_ENTITIES} entidades y sus programas (MEF)`,
      description: `Compara entre 2 y ${COMPARE_MAX_ENTITIES} entidades publicas lado a lado en el mismo corte SIAF (rankeadas por avance, PIM, devengado o saldo) y opcionalmente cruza sus programas/categorias presupuestales o genericas en comun.`,
      inputSchema: {
        entities: z
          .array(z.string().min(1))
          .min(2)
          .max(COMPARE_MAX_ENTITIES)
          .describe(
            `Lista de 2 a ${COMPARE_MAX_ENTITIES} entity_id o nombres unicos (ej. ['minsa','minedu','mtc'])`,
          ),
        year: z
          .number()
          .int()
          .min(2016)
          .max(2026)
          .optional()
          .describe("Ano fiscal 2016-2026 (default 2026)"),
        source: z
          .enum(["diario", "mensual"])
          .optional()
          .describe("Fuente MEF: diario o mensual"),
        by: z
          .string()
          .optional()
          .describe(
            "Opcional: cruzar matriz por categoria (programa), funcion, generica, fuente, rubro o ubicacion",
          ),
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
        sort: z
          .string()
          .optional()
          .describe(
            "Ranking: -avance, -pim, -devengado, -saldo (default -avance)",
          ),
        top: z
          .number()
          .int()
          .min(1)
          .max(30)
          .optional()
          .describe("Filas de matriz cruzada (default 15)"),
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const res = await compareEntities({
          entities: args.entities,
          year: args.year,
          source: args.source,
          by: args.by,
          filters: args.filters,
          scope: args.scope,
          sort: args.sort,
          top: args.top ?? 15,
        });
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
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  // Tool 7: query_series
  server.registerTool(
    "query_series",
    {
      title: "Consultar serie temporal presupuestal (anual o mensual)",
      description:
        "Devuelve una serie temporal anual (2016-2026) o mensual continua (YYYY-MM, max 5 anos) filtrada por entidad y cualquiera de los 6 grupos de filtros oficiales del MEF (categoria/programa, proyecto CUI, funcion, fuente, rubro, generica, ubicacion).",
      inputSchema: {
        entity: z
          .string()
          .optional()
          .describe("entity_id o nombre unico (omitir para Total Nacional)"),
        from: z
          .number()
          .int()
          .min(2016)
          .max(2026)
          .optional()
          .describe("Ano inicial"),
        to: z
          .number()
          .int()
          .min(2016)
          .max(2026)
          .optional()
          .describe("Ano final (default 2026)"),
        freq: z
          .enum(["anual", "mensual"])
          .optional()
          .describe("Frecuencia temporal: anual o mensual (default anual)"),
        source: z
          .enum(["diario", "mensual"])
          .optional()
          .describe("Fuente MEF: diario o mensual"),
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
      },
      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        const res = await querySeries({
          entity: args.entity,
          from: args.from,
          to: args.to,
          freq: args.freq,
          source: args.source,
          filters: args.filters,
          scope: args.scope,
        });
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
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "submit_feedback",
    {
      title: "Reportar un problema de amigable a los mantenedores (anonimo)",
      description: SUBMIT_FEEDBACK_DESCRIPTION,
      inputSchema: SubmitFeedbackArgs.shape,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (args) => {
      try {
        return (await runSubmitFeedback(
          args,
          opts.feedbackHandler,
        )) as unknown as {
          content: Array<{ type: "text"; text: string }>;
          structuredContent?: Record<string, unknown>;
        };
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}

import type { z } from "zod";
import {
  AMIGABLE_VERSION,
  AmigableError,
  type AmigableErrorCode,
  DEFAULT_YEAR,
  type ExportDescriptor,
  type NextStep,
  type TidyBudgetRow,
  type WarningItem,
  compareEntities,
  defaultTransport,
  getAvance,
  getCsvExportById,
  getEvidenceBySha256,
  getMethodologyDoc,
  getProjectAlerts,
  getProjectByCui,
  listCatalogDimension,
  listRecentEvidence,
  listRecentExports,
  loadCatalog,
  parseCentavos,
  queryBudget,
  queryBudgetCross2D,
  querySeries,
  querySeriesByDimension,
  runDoctor,
  searchEntities,
  suggestClosest,
} from "../../core/src/index.ts";
import { type FeedbackHandler, runSubmitFeedback } from "./mcp-feedback.ts";
import { PROMPT_CATALOG, buildPromptMessages } from "./mcp-prompts.ts";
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
import {
  CompareEntitiesArgs,
  GetMethodologyArgs,
  GetOverviewArgs,
  GetProjectArgs,
  ListCatalogArgs,
  ProjectAlertsArgs,
  QueryBudgetArgs,
  QuerySeriesArgs,
  SearchEntityArgs,
  ServerStatusArgs,
  SubmitFeedbackArgs,
  TOOL_CATALOG,
} from "./mcp-tools-schema.ts";

export { TOOL_CATALOG, type ToolDescriptor } from "./mcp-tools-schema.ts";
export type { FeedbackHandler } from "./mcp-feedback.ts";

export interface DispatchRuntime {
  signal?: AbortSignal;
  onProgress?: (message: string) => void;
  /** Receives sanitized submit_feedback payloads; defaults to HTTPS relay. */
  feedbackHandler?: FeedbackHandler;
}

/** Tool-result `_meta` key carrying the failing parameter path (never values). */
export const ERROR_PARAM_META_KEY = "pe.crafter.amigable/error_param";

const SAFE_PARAM_SEGMENT_RX = /^[A-Za-z_][A-Za-z0-9_]{0,40}$/;
const SAFE_PARAM_PATH_RX = /^[A-Za-z_(][A-Za-z0-9_.,*()]{0,199}$/;
const YEAR_ARG_KEYS = ["year", "compareYear", "from", "to"] as const;

const PARAM_BY_CODE: Partial<Record<AmigableErrorCode, string>> = {
  INVALID_DIMENSION: "by",
  UNSUPPORTED_YEAR: "year",
  INVALID_SORT: "sort",
  INVALID_CUI: "cui",
  ENTITY_NOT_FOUND: "entity",
  AMBIGUOUS_ENTITY: "entity",
  ENTITY_NOT_IN_SOURCE: "entity",
  CURSOR_STALE: "cursor",
  MISSING_PARENT_FILTER: "filters",
  UNKNOWN_ALIAS: "filters",
  AMBIGUOUS_ALIAS: "filters",
  CONFIRMATION_REQUIRED: "user_confirmed",
};

function safeParamPath(path: ReadonlyArray<string | number>): string {
  if (path.length === 0) return "(root)";
  return path
    .map((seg) =>
      typeof seg === "number"
        ? String(seg)
        : SAFE_PARAM_SEGMENT_RX.test(seg)
          ? seg
          : "*",
    )
    .join(".");
}

function paramsFromZodError(zodError: z.ZodError): string {
  const out: string[] = [];
  for (const issue of zodError.issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        out.push(safeParamPath([...issue.path, key]));
      }
    } else {
      out.push(safeParamPath(issue.path));
    }
  }
  return [...new Set(out)].slice(0, 5).join(",").slice(0, 200);
}

function allowedKeysAt(
  toolName: string,
  path: ReadonlyArray<string | number>,
): string[] | undefined {
  const tool = TOOL_CATALOG.find((t) => t.name === toolName);
  let node: unknown = tool?.inputSchema;
  for (const seg of path) {
    if (!isObject(node) || !isObject(node.properties)) return undefined;
    node = node.properties[String(seg)];
  }
  return isObject(node) && isObject(node.properties)
    ? Object.keys(node.properties)
    : undefined;
}

/**
 * Unambiguous, lossless coercions applied before strict validation:
 * compare_year -> compareYear, "2026" -> 2026, "minsa,minedu" -> ["minsa","minedu"].
 */
export function coerceToolArgs(name: string, raw: unknown): unknown {
  if (!isObject(raw)) return raw;
  let out: Record<string, unknown> = { ...raw };
  if (
    name === "query_budget" &&
    Object.hasOwn(out, "compare_year") &&
    !Object.hasOwn(out, "compareYear")
  ) {
    const { compare_year: compareYear, ...rest } = out;
    out = { ...rest, compareYear };
  }
  for (const key of YEAR_ARG_KEYS) {
    const value = out[key];
    if (typeof value === "string" && /^\s*\d{4}\s*$/.test(value)) {
      out[key] = Number(value.trim());
    }
  }
  if (name === "compare_entities" && typeof out.entities === "string") {
    out.entities = out.entities
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return out;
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

function escapeMd(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/`/g, "\\`")
    .replace(/[\r\n]+/g, " ");
}

/**
 * Formats exact decimal soles consistently with amigable.crafter.ing:
 * always prefixes `S/` and uses unambiguous `mil M` instead of `MM`.
 */
function decToHuman(dec: string | null): string {
  if (dec === null) return "n/a";
  const c = parseCentavos(dec);
  if (c === null) return dec;
  const soles = c / 100;
  const abs = Math.abs(soles);
  const sign = soles < 0 ? "-" : "";
  if (abs >= 1_000_000_000) {
    return `${sign}S/ ${(abs / 1_000_000_000).toFixed(2)} mil M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}S/ ${(abs / 1_000_000).toFixed(1)} M`;
  }
  if (abs >= 1_000) {
    return `${sign}S/ ${(abs / 1_000).toFixed(1)} mil`;
  }
  return `${sign}S/ ${abs.toFixed(0)}`;
}

function renderWarningsLines(warnings: WarningItem[] | undefined): string[] {
  if (!warnings || warnings.length === 0) return [];
  return [
    "",
    "Avisos:",
    ...warnings.map((w) => `- [${w.code}] ${escapeMd(w.message)}`),
  ];
}

function invalidInputResult(
  toolName: string,
  zodError: z.ZodError,
): Record<string, unknown> {
  const issues = zodError.issues.map((i) => {
    const path = i.path.length > 0 ? i.path.join(".") : "(raíz)";
    if (i.code === "unrecognized_keys") {
      const allowed = allowedKeysAt(toolName, i.path) ?? [];
      const hints = i.keys
        .map((k) => {
          const close = suggestClosest(k, allowed, 3);
          return close ? `"${k}" → ¿quisiste decir "${close}"?` : undefined;
        })
        .filter(Boolean);
      return `${path}: claves no admitidas ${i.keys.map((k) => `"${k}"`).join(", ")}${hints.length > 0 ? ` (${hints.join("; ")})` : ""}${allowed.length > 0 ? `. Claves válidas: ${allowed.join(", ")}` : ""}`;
    }
    return `${path}: ${i.message}`;
  });
  return toolErrorResult(
    new AmigableError({
      code: "INVALID_PARAMS",
      message: `Argumentos inválidos para ${toolName}: ${issues.join("; ")}`,
      exitCode: 2,
      details: {
        tool: toolName,
        param: paramsFromZodError(zodError),
        issues: zodError.issues,
      },
    }),
    toolName,
  );
}

function errorParamFor(err: AmigableError, toolName?: string): string {
  const fromDetails = err.details?.param;
  let param =
    typeof fromDetails === "string" && SAFE_PARAM_PATH_RX.test(fromDetails)
      ? fromDetails
      : (PARAM_BY_CODE[err.code] ?? "");
  if (toolName === "compare_entities" && param === "entity") {
    param = "entities";
  }
  return param;
}

function feedbackHintStep(toolName: string, code: string): NextStep {
  return {
    why:
      code === "ENTITY_NOT_FOUND"
        ? "Si la entidad existe y sigue sin aparecer tras 2 búsquedas distintas, pide confirmación al usuario y repórtalo a los mantenedores"
        : "Si estás seguro de que debería haber datos (misma entidad/año/source), pide confirmación al usuario y repórtalo a los mantenedores",
    cli: `amigable feedback --type data_quality --tool ${toolName} --error-code ${code} --dry-run "<qué esperabas y qué obtuviste>"`,
    mcp: {
      tool: "submit_feedback",
      arguments: {
        type: "data_quality",
        tool: toolName,
        error_code: code,
        note: "<qué esperabas y qué obtuviste, sin datos personales>",
        user_confirmed: false,
        dry_run: true,
      },
    },
  };
}

function toolErrorResult(
  err: unknown,
  toolName?: string,
): Record<string, unknown> {
  if (err instanceof AmigableError) {
    const body = err.toJSON();
    const nextSteps: NextStep[] = body.nextSteps.map((step) =>
      err.code === "INVALID_DIMENSION" &&
      step.mcp?.tool === "query_budget" &&
      (toolName === "compare_entities" || toolName === "query_series")
        ? { ...step, mcp: { ...step.mcp, tool: toolName } }
        : step,
    );
    if (
      toolName &&
      toolName !== "submit_feedback" &&
      (err.code === "ENTITY_NOT_FOUND" || err.code === "EMPTY_RESULT")
    ) {
      nextSteps.push(feedbackHintStep(toolName, err.code));
    }
    const finalBody = { ...body, nextSteps };
    const param = errorParamFor(err, toolName);
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `[${err.code}] ${err.message}\n${JSON.stringify(finalBody, null, 2)}`,
        },
      ],
      structuredContent: finalBody as unknown as Record<string, unknown>,
      ...(param ? { _meta: { [ERROR_PARAM_META_KEY]: param } } : {}),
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
  const args = coerceToolArgs(name, rawArgs ?? {});
  try {
    switch (name) {
      case "search_entity": {
        const parsed = SearchEntityArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);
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
          ruc_matched_count: catalog.ruc_matched_count ?? null,
          exact_match: res.exact_match,
          related_sector: res.related_sector ?? null,
          territorial_disambiguation: res.territorial_disambiguation,
          fuzzy_match: Boolean(res.fuzzy_match),
          candidates: res.candidates,
        };
        const fmtTags = (item: {
          kind: string;
          ruc?: string;
          historical?: boolean;
          active_years?: [number, number];
        }) => {
          const tags = [item.kind];
          if (item.ruc) tags.push(`RUC ${item.ruc}`);
          if (item.historical) {
            tags.push(
              item.active_years
                ? `histórica ${item.active_years[0]}-${item.active_years[1]}`
                : "histórica",
            );
          }
          return tags.join(", ");
        };
        const lines = res.exact_match
          ? [
              `Coincidencia única: \`${escapeMd(res.exact_match.id)}\` | ${escapeMd(res.exact_match.nombre)} (${fmtTags(res.exact_match)})${res.exact_match.replaced_by ? `\n- Nota histórica: ${escapeMd(res.exact_match.replaced_by.note)}` : ""}`,
              ...(res.related_sector
                ? [
                    `- Sector padre (cifras distintas; agrupa todos los pliegos del sector): \`${escapeMd(res.related_sector.id)}\` | ${escapeMd(res.related_sector.nombre)} (usa \`type: "sector"\` o \`entity: "${escapeMd(res.related_sector.id)}"\`)`,
                  ]
                : []),
              `- Web citable: https://amigable.crafter.ing/e/${encodeURIComponent(res.exact_match.id)}`,
            ]
          : [
              `${res.fuzzy_match ? "Sugerencias por similitud (errata detectada; confirma el entity_id)" : "Candidatos"} para "${escapeMd(parsed.data.query)}" (${res.candidates.length}):`,
              ...res.candidates.map(
                (c) =>
                  `- \`${escapeMd(c.id)}\` (${fmtTags(c)}): ${escapeMd(c.nombre)}${c.replaced_by ? ` [reemplazada por ${escapeMd(c.replaced_by.id)}]` : ""}`,
              ),
            ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: payload as unknown as Record<string, unknown>,
        };
      }

      case "get_overview": {
        const parsed = GetOverviewArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);
        const res = await getAvance({
          entity: parsed.data.entity,
          year: parsed.data.year,
          source: parsed.data.source,
        });
        assertNotAborted(runtime.signal);
        const title = res.entity
          ? `${escapeMd(res.entity.nombre)} (${escapeMd(res.entity.id)}${res.entity.ruc ? `, RUC ${res.entity.ruc}` : ""})`
          : "Total Nacional";
        const s = res.summary;
        const topProy = res.data?.top_proyectos_saldo ?? [];
        const lines = [
          `### Resumen ejecutivo: ${title} (${String(res.query.year)}, corte ${res.provenance.as_of})`,
          ...(s
            ? [
                `- PIA: ${decToHuman(s.pia)} | PIM: ${decToHuman(s.pim)} | Certificado: ${decToHuman(s.certificacion)} (${s.pct_certificado ?? "n/a"}%) | Compromiso anual: ${decToHuman(s.comp_anual)} (${s.pct_comprometido ?? "n/a"}%)`,
                `- Devengado: ${decToHuman(s.devengado)} (${s.avance_pct ?? "n/a"}%) | Girado: ${decToHuman(s.girado)} | Saldo por devengar: ${decToHuman(s.fases.saldo_por_devengar)}`,
                `- Cuello de botella: ${s.cuello ?? "ninguno (o secuencia invertida)"} | Por certificar: ${decToHuman(s.fases.por_certificar)} | Cert. sin comprometer: ${decToHuman(s.fases.certificado_sin_comprometer)} | Comp. sin devengar: ${decToHuman(s.fases.comprometido_sin_devengar)}`,
              ]
            : []),
          "",
          "| Código | Concepto | PIM | Devengado | Avance % | Saldo |",
          "|---|---|---:|---:|---:|---:|",
          ...res.rows
            .slice(0, 15)
            .map(
              (r) =>
                `| ${escapeMd(r.alias ?? r.code)} | ${escapeMd(r.label)} | ${decToHuman(r.pim)} | ${decToHuman(r.devengado)} | ${r.avance_pct ?? "n/a"} | ${decToHuman(r.fases.saldo_por_devengar)} |`,
            ),
          ...(topProy.length > 0
            ? [
                "",
                "Top proyectos de inversión por saldo por gastar:",
                ...topProy.map(
                  (p) =>
                    `- \`${escapeMd(p.cui ?? p.code)}\`: ${escapeMd(p.label)} | PIM ${decToHuman(p.pim)} | Avance ${p.avance_pct ?? "n/a"}% | Saldo ${decToHuman(p.fases.saldo_por_devengar)}${p.alertas.length > 0 ? ` | Alertas: [${p.alertas.join(", ")}]` : ""}`,
                ),
              ]
            : []),
          ...renderWarningsLines(res.warnings),
          "",
          ...(res.entity
            ? [
                `Ficha web citable: https://amigable.crafter.ing/e/${encodeURIComponent(res.entity.id)}${Number(res.query.year) !== DEFAULT_YEAR ? `/${String(res.query.year)}` : ""}`,
              ]
            : [
                "Ranking web citable: https://amigable.crafter.ing/cierre-2026",
              ]),
          `Fuente (no oficial): ${res.provenance.citation}`,
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: { "pe.crafter.amigable/provenance": res.provenance },
        };
      }

      case "query_budget": {
        const parsed = QueryBudgetArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);

        // 2D Cross-tab: by = [dimA, dimB]
        if (Array.isArray(parsed.data.by)) {
          const crossRes = await queryBudgetCross2D({
            entity: parsed.data.entity,
            year: parsed.data.year,
            source: parsed.data.source,
            by: parsed.data.by,
            filters: parsed.data.filters,
            scope: parsed.data.scope,
            cursor: parsed.data.cursor,
            limit:
              typeof parsed.data.top === "number" ? parsed.data.top : undefined,
            output: parsed.data.output,
            onProgress: runtime.onProgress,
          });
          assertNotAborted(runtime.signal);
          const title = crossRes.entity
            ? `${escapeMd(crossRes.entity.nombre)} (${escapeMd(crossRes.entity.id)})`
            : "Total Nacional";
          const exp = crossRes.data?.export;
          const preview = crossRes.data?.tidy_rows ?? [];
          const [dimA, dimB] = crossRes.data?.cross ?? parsed.data.by;
          const lines = [
            `### Cruce 2D (${dimA} x ${dimB}): ${title} (${String(crossRes.query.year)}, corte ${crossRes.provenance.as_of})`,
            `- Filas generadas: ${crossRes.page.total} (eje exterior ${crossRes.data?.outer_processed}/${crossRes.data?.outer_total})`,
            ...(exp
              ? [
                  `- Recurso CSV descargable (\`resources/read\`): \`${exp.uri}\` (${exp.row_count} filas, ${exp.size_bytes} bytes, sha256=${exp.csv_sha256.slice(0, 16)}...)`,
                  `- Columnas: \`${exp.columns.join(", ")}\``,
                ]
              : []),
            "",
            `| ${dimA} | ${dimB} | PIM | Devengado |`,
            "|---|---|---:|---:|",
            ...preview
              .slice(0, 20)
              .map(
                (r) =>
                  `| ${escapeMd(r.code)}: ${escapeMd(r.label)} | ${escapeMd(r.b_code ?? "")}: ${escapeMd(r.b_label ?? "")} | ${decToHuman(r.pim)} | ${decToHuman(r.devengado)} |`,
              ),
            ...(crossRes.page.next_cursor
              ? [
                  "",
                  `- Más páginas disponibles -> \`next_cursor\`: \`${crossRes.page.next_cursor}\``,
                ]
              : []),
            ...renderWarningsLines(crossRes.warnings),
            "",
            `Fuente (no oficial): ${crossRes.provenance.citation}`,
          ];
          return {
            content: [{ type: "text", text: lines.join("\n") }],
            structuredContent: crossRes as unknown as Record<string, unknown>,
            _meta: { "pe.crafter.amigable/provenance": crossRes.provenance },
          };
        }

        const res = await queryBudget({
          ...parsed.data,
          by: parsed.data.by,
          top: parsed.data.top ?? 20,
          onProgress: runtime.onProgress,
        });
        assertNotAborted(runtime.signal);
        const title = res.entity
          ? `${escapeMd(res.entity.nombre)} (${escapeMd(res.entity.id)}${res.entity.ruc ? `, RUC ${res.entity.ruc}` : ""})`
          : "Total Nacional";
        const cmp = res.compare;
        const extraData = res.data as
          | {
              format?: string;
              tidy_rows?: TidyBudgetRow[];
              export?: ExportDescriptor;
            }
          | undefined;
        const exp = extraData?.export;
        const tidy = extraData?.tidy_rows;
        const isMeta = res.rows.some((r) => Boolean(r.meta_fisica));
        const shownRows = res.rows.slice(0, 50);

        const lines = [
          `### ${title} (${String(res.query.year)}, corte ${res.provenance.as_of})`,
          ...(res.summary
            ? [
                `- PIM: ${decToHuman(res.summary.pim)} | Devengado: ${decToHuman(res.summary.devengado)} (${res.summary.avance_pct ?? "n/a"}%) | Saldo: ${decToHuman(res.summary.fases.saldo_por_devengar)}`,
              ]
            : []),
          `- Mostrando ${res.page.returned} de ${res.page.total} filas${res.page.next_cursor ? " (usa `cursor` para continuar)" : ""}`,
          ...(exp
            ? [
                `- Recurso CSV descargable (\`resources/read\`): \`${exp.uri}\` (${exp.row_count} filas, ${exp.size_bytes} bytes, sha256=${exp.csv_sha256.slice(0, 16)}...)`,
              ]
            : []),
          "",
          ...(tidy && res.rows.length === 0
            ? [
                "| Código | Concepto | PIM | Devengado |",
                "|---|---|---:|---:|",
                ...tidy
                  .slice(0, 20)
                  .map(
                    (r) =>
                      `| ${escapeMd(r.code)} | ${escapeMd(r.label)} | ${decToHuman(r.pim)} | ${decToHuman(r.devengado)} |`,
                  ),
              ]
            : isMeta
              ? [
                  "| Código | Meta | PIM | Devengado | Avance Fin. | Meta Física Anual (Cant. / UM / Avance del año) |",
                  "|---|---|---:|---:|---:|---|",
                  ...shownRows.map((r) => {
                    const mf = r.meta_fisica;
                    const mfStr = mf
                      ? `${mf.cantidad ?? "-"} ${escapeMd(mf.unidad_medida ?? "")} · ${mf.avance_fisico ?? "-"} (${mf.avance_fisico_pct ?? "-"}% del año)`
                      : "-";
                    return `| ${escapeMd(r.code)} | ${escapeMd(r.label)} | ${decToHuman(r.pim)} | ${decToHuman(r.devengado)} | ${r.avance_pct ?? "n/a"}% | ${mfStr} |`;
                  }),
                ]
              : [
                  "| Código | Concepto | PIM | Devengado | Avance % |",
                  "|---|---|---:|---:|---:|",
                  ...shownRows.map(
                    (r) =>
                      `| ${escapeMd(r.code)} | ${escapeMd(r.label)} | ${decToHuman(r.pim)} | ${decToHuman(r.devengado)} | ${r.avance_pct ?? "n/a"} |`,
                  ),
                ]),
          ...(res.page?.truncated && res.page.rest
            ? [
                `- Resto (${res.page.rest.rows_omitted} filas omitidas): PIM ${decToHuman(res.page.rest.pim)} | Devengado ${decToHuman(res.page.rest.devengado)} (${res.page.rest.avance_pct ?? "n/a"}%)`,
              ]
            : []),
          ...(res.page?.next_cursor
            ? [`- \`next_cursor\`: \`${res.page.next_cursor}\``]
            : []),
          ...(cmp
            ? [
                "",
                `Comparativa interanual vs ${cmp.compare_year} (corte ${cmp.compare_as_of}): PIM ${cmp.compare_year}: ${decToHuman(cmp.compare_pim)} | PIM ${String(res.query.year)}: ${decToHuman(cmp.current_pim)}`,
                ...(cmp.months.length > 0
                  ? [
                      "",
                      `| Mes | ${String(res.query.year)} acum. % | ${String(cmp.compare_year)} acum. % | Brecha pp |`,
                      "|---|---:|---:|---:|",
                      ...cmp.months.map(
                        (m) =>
                          `| ${escapeMd(m.label)} | ${m.current_avance_pct ?? "n/a"} | ${m.compare_avance_pct ?? "n/a"} | ${m.brecha_pp !== null ? `${m.brecha_pp >= 0 ? "+" : ""}${m.brecha_pp}` : "n/a"} |`,
                      ),
                    ]
                  : []),
              ]
            : []),
          ...renderWarningsLines(res.warnings),
          "",
          ...(res.entity
            ? [
                `Ficha web citable: https://amigable.crafter.ing/e/${encodeURIComponent(res.entity.id)}${Number(res.query.year) !== DEFAULT_YEAR ? `/${String(res.query.year)}` : ""}`,
              ]
            : [
                "Ranking web citable: https://amigable.crafter.ing/cierre-2026",
              ]),
          `Fuente (no oficial): ${res.provenance.citation}`,
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: { "pe.crafter.amigable/provenance": res.provenance },
        };
      }

      case "compare_entities": {
        const parsed = CompareEntitiesArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);
        const res = await compareEntities({
          ...parsed.data,
          top: parsed.data.top ?? 15,
          onProgress: runtime.onProgress,
        });
        assertNotAborted(runtime.signal);
        const comp = res.data?.comparison ?? [];
        const matrix = res.data?.matrix ?? [];
        const lines = [
          `### Comparativo (${String(res.query.year)}, corte ${res.provenance.as_of})`,
          "",
          "| # | Entidad | PIM | Devengado | Avance % | Saldo |",
          "|---:|---|---:|---:|---:|---:|",
          ...comp.map(
            (c) =>
              `| ${c.rank} | ${escapeMd(c.entity.nombre)} (${escapeMd(c.entity.id)}) | ${decToHuman(c.summary.pim)} | ${decToHuman(c.summary.devengado)} | ${c.summary.avance_pct ?? "n/a"} | ${decToHuman(c.summary.fases.saldo_por_devengar)} |`,
          ),
          ...(matrix.length > 0
            ? [
                "",
                `Cruce por ${String(res.data?.by ?? "dimensión")} (top ${Math.min(matrix.length, 10)}):`,
                `| Código | Concepto | Entidades | PIM total | ${comp.map((c) => escapeMd(c.entity.id)).join(" | ")} |`,
                `|---|---|---:|---:|${comp.map(() => "---:").join("|")}|`,
                ...matrix.slice(0, 10).map((m) => {
                  const cells = comp.map((c) => {
                    const cell = m.by_entity[c.entity.id];
                    return cell
                      ? `${decToHuman(cell.pim)} (${cell.avance_pct ?? "n/a"}%)`
                      : "-";
                  });
                  return `| ${escapeMd(m.code)} | ${escapeMd(m.label)} | ${m.shared_count}/${comp.length} | ${decToHuman(m.total_pim)} | ${cells.join(" | ")} |`;
                }),
              ]
            : []),
          ...renderWarningsLines(res.warnings),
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
        const parsed = QuerySeriesArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);

        if (parsed.data.by) {
          const panelRes = await querySeriesByDimension({
            entity: parsed.data.entity,
            from: parsed.data.from,
            to: parsed.data.to,
            freq: parsed.data.freq,
            source: parsed.data.source,
            by: parsed.data.by,
            cursor: parsed.data.cursor,
            filters: parsed.data.filters,
            scope: parsed.data.scope,
            output: parsed.data.output,
            onProgress: runtime.onProgress,
          });
          assertNotAborted(runtime.signal);
          const exp = panelRes.data?.export;
          const preview = panelRes.data?.tidy_rows ?? [];
          const pending = panelRes.data?.pending_years ?? [];
          const coveredRange =
            panelRes.data?.actual_from !== undefined &&
            panelRes.data?.actual_to !== undefined
              ? `${panelRes.data.actual_from}-${panelRes.data.actual_to}`
              : `${panelRes.data?.from}-${panelRes.data?.to}`;
          const partialTag =
            pending.length > 0
              ? ` (parcial de ${panelRes.data?.from}-${panelRes.data?.to}; pendientes: ${pending.join(", ")})`
              : "";
          const lines = [
            `### Panel ${panelRes.data?.freq} ${coveredRange}${partialTag} por ${panelRes.data?.by} (${panelRes.entity ? `${escapeMd(panelRes.entity.nombre)} (${panelRes.entity.id})` : "Total Nacional"})`,
            `- Filas en panel largo: ${panelRes.page.total} (mostrando ${Math.min(20, preview.length)})${exp ? ` | CSV descargable: \`${exp.uri}\` (${exp.row_count} filas)` : ""}${panelRes.page.next_cursor ? ` | \`next_cursor\`: \`${panelRes.page.next_cursor}\`` : ""}`,
            "",
            "| Periodo | Código | Concepto | PIM | Devengado |",
            "|---|---|---|---:|---:|",
            ...preview
              .slice(0, 20)
              .map(
                (r) =>
                  `| ${r.period ?? r.year} | ${escapeMd(r.code)} | ${escapeMd(r.label)} | ${decToHuman(r.pim ?? r.pim_anual ?? null)} | ${decToHuman(r.devengado)} |`,
              ),
            ...renderWarningsLines(panelRes.warnings),
            "",
            `Fuente (no oficial): ${panelRes.provenance.citation}`,
          ];
          return {
            content: [{ type: "text", text: lines.join("\n") }],
            structuredContent: panelRes as unknown as Record<string, unknown>,
            _meta: { "pe.crafter.amigable/provenance": panelRes.provenance },
          };
        }

        const res = await querySeries({
          ...parsed.data,
          onProgress: runtime.onProgress,
        });
        assertNotAborted(runtime.signal);
        const pts = res.data?.series ?? [];
        const pending = res.data?.pending_years ?? [];
        const coveredRange =
          res.data?.actual_from !== undefined &&
          res.data?.actual_to !== undefined
            ? `${res.data.actual_from}-${res.data.actual_to}`
            : `${res.data?.from}-${res.data?.to}`;
        const partialTag =
          pending.length > 0
            ? ` (parcial de ${res.data?.from}-${res.data?.to}; pendientes: ${pending.join(", ")})`
            : "";
        const lines = [
          `### Serie ${res.data?.freq} ${coveredRange}${partialTag} (${res.entity ? `${escapeMd(res.entity.nombre)} (${res.entity.id})` : "Total Nacional"})`,
          ...(res.page.next_cursor
            ? [`- \`next_cursor\`: \`${res.page.next_cursor}\``]
            : []),
          "",
          "| Periodo | PIM | Devengado | Avance % | YoY Dev. |",
          "|---|---:|---:|---:|---:|",
          ...pts
            .slice(-24)
            .map(
              (pt) =>
                `| ${pt.period} | ${decToHuman(pt.pim)} | ${decToHuman(pt.devengado)} | ${pt.avance_acumulado_pct ?? pt.avance_pct ?? "n/a"} | ${pt.yoy_devengado_pct !== null ? `${pt.yoy_devengado_pct}%` : "-"} |`,
            ),
          ...renderWarningsLines(res.warnings),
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
        const parsed = ProjectAlertsArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);
        const res = await getProjectAlerts({
          ...parsed.data,
          top: parsed.data.top ?? 15,
        });
        assertNotAborted(runtime.signal);
        const extraData = res.data as
          | { export?: ExportDescriptor; tidy_rows?: TidyBudgetRow[] }
          | undefined;
        const exp = extraData?.export;
        const lines = [
          `### Alertas de inversión: ${escapeMd(res.entity?.nombre ?? parsed.data.entity)} (corte ${res.provenance.as_of})`,
          ...(res.summary
            ? [
                `- Total inversión entidad: PIM ${decToHuman(res.summary.pim)} | Devengado ${decToHuman(res.summary.devengado)} (${res.summary.avance_pct ?? "n/a"}%) | Saldo ${decToHuman(res.summary.fases.saldo_por_devengar)}`,
              ]
            : []),
          `- Mostrando ${res.page.returned} de ${res.page.total} proyectos${exp ? ` | CSV descargable: \`${exp.uri}\`` : ""}`,
          "",
          ...res.rows
            .slice(0, 50)
            .map(
              (r) =>
                `- \`${escapeMd(r.cui ?? r.code)}\`: ${escapeMd(r.label)} | PIM ${decToHuman(r.pim)} | Avance ${r.avance_pct ?? "n/a"}% | Saldo ${decToHuman(r.fases.saldo_por_devengar)}${r.alertas.length > 0 ? ` | Alertas: [${r.alertas.join(", ")}]` : ""}`,
            ),
          ...(res.page.next_cursor
            ? [`- \`next_cursor\`: \`${res.page.next_cursor}\``]
            : []),
          ...renderWarningsLines(res.warnings),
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
        const parsed = GetProjectArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);
        const res = await getProjectByCui(parsed.data);
        assertNotAborted(runtime.signal);
        const ssi = res.data?.ssi;
        const execs = res.data?.ejecutoras ?? [];
        const lines = [
          `### Proyecto CUI ${escapeMd(parsed.data.cui)} (${String(res.query.year)}, corte ${res.provenance.as_of})`,
          ...(ssi
            ? [
                `- Obra (Invierte.pe SSI): ${escapeMd(ssi.nombre)}`,
                `- Estado: ${escapeMd(ssi.situacion ?? "n/a")} / ${escapeMd(ssi.estado ?? "n/a")} | Avance físico acumulado de la obra (F12-B): ${ssi.avance_fisico_pct ?? "n/a"}% | Avance financiero acumulado: ${ssi.avance_financiero_acum_pct ?? "n/a"}%`,
                `- Costo viable: ${decToHuman(ssi.monto_viable)} | Costo actualizado: ${decToHuman(ssi.costo_actualizado)}${ssi.variacion_costo_pct !== null ? ` (${ssi.variacion_costo_pct >= 0 ? "+" : ""}${ssi.variacion_costo_pct}%)` : ""} | Devengado acum.: ${decToHuman(ssi.devengado_acumulado)}`,
                ...(ssi.fecha_inicio_ejecucion || ssi.fecha_fin_ejecucion
                  ? [
                      `- Plazo: ${ssi.fecha_inicio_ejecucion ?? "?"} -> ${ssi.fecha_fin_ejecucion ?? "?"}${ssi.beneficiarios ? ` | Beneficiarios: ${ssi.beneficiarios.toLocaleString("en-US")}` : ""}`,
                    ]
                  : []),
              ]
            : []),
          `- Invierte.pe SSI: ${res.data?.ssi_url ?? "n/a"}`,
          `- Ficha web citable: https://amigable.crafter.ing/cui/${encodeURIComponent(parsed.data.cui)}`,
          `- Niveles ${String(res.query.year)}: ${(res.data?.por_nivel ?? []).map((n) => `${n.code} (PIM ${decToHuman(n.pim)}, ${n.avance_pct ?? "n/a"}%)`).join(", ") || "sin asignación en el año"}`,
          ...(execs.length > 0
            ? [
                "",
                `Ejecutoras (mostrando ${execs.length} de ${res.page.total}):`,
                ...execs
                  .slice(0, 30)
                  .map(
                    (e) =>
                      `- [${e.nivel}] \`${escapeMd(e.row.code)}\` ${escapeMd(e.row.label)} | PIM ${decToHuman(e.row.pim)} | Devengado ${decToHuman(e.row.devengado)} (${e.row.avance_pct ?? "n/a"}%)`,
                  ),
              ]
            : []),
          ...renderWarningsLines(res.warnings),
          "",
          `Fuente (no oficial): ${res.provenance.citation}`,
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: res as unknown as Record<string, unknown>,
          _meta: { "pe.crafter.amigable/provenance": res.provenance },
        };
      }

      case "list_catalog": {
        const parsed = ListCatalogArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);
        const res = listCatalogDimension(
          parsed.data.kind,
          DEFAULT_YEAR,
          parsed.data.filter,
        );
        const limit = parsed.data.limit ?? 50;
        const shown = res.items.slice(0, limit);
        const lines = [
          `### Catálogo offline: ${res.kind} (${shown.length} de ${res.items.length}, año ${res.year})`,
          "",
          "| Código | Nombre |",
          "|---|---|",
          ...shown.map(
            (i) => `| \`${escapeMd(i.code)}\` | ${escapeMd(i.nombre)} |`,
          ),
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: {
            ...res,
            total: res.items.length,
            items: shown,
          } as unknown as Record<string, unknown>,
        };
      }

      case "server_status": {
        const parsed = ServerStatusArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);
        const year = parsed.data.year ?? DEFAULT_YEAR;
        const doctor = await runDoctor({ full: parsed.data.full, year });
        let mensualAsOf: string | null = null;
        try {
          mensualAsOf = await defaultTransport.getCurrentCutoff(
            year,
            false,
            "mensual",
          );
        } catch {
          mensualAsOf = null;
        }
        const cat = loadCatalog(year);
        const payload = {
          ok: doctor.ok,
          schemaVersion: "1",
          version: AMIGABLE_VERSION,
          year,
          cutoffs: {
            diario: doctor.as_of,
            mensual: mensualAsOf,
          },
          catalog: {
            year: cat.year,
            as_of: cat.as_of,
            entities: cat.entities.length,
            ruc_matched_count: cat.ruc_matched_count ?? 0,
            categorias: cat.dimensions?.categorias?.length ?? 0,
            funciones: cat.dimensions?.funciones?.length ?? 0,
            pliegos_parity_ok: cat.integrity.pliegos_parity_ok,
          },
          checks: doctor.checks,
        };
        const lines = [
          `### Estado del servidor amigable v${AMIGABLE_VERSION} (${doctor.ok ? "OK" : "DEGRADED"})`,
          `- Corte diario SIAF (${year}): ${doctor.as_of ?? "no disponible"}`,
          `- Corte mensual SIAF (${year}): ${mensualAsOf ?? "no disponible"}`,
          `- Catálogo local ${cat.year}: ${cat.entities.length} entidades (${cat.ruc_matched_count ?? 0} con RUC SUNAT), ${cat.dimensions?.categorias?.length ?? 0} programas, ${cat.dimensions?.funciones?.length ?? 0} funciones`,
          ...doctor.checks.map(
            (c) =>
              `- [${c.ok ? "PASS" : "FAIL"}] ${c.name}: ${escapeMd(c.detail)}`,
          ),
        ];
        return {
          content: [{ type: "text", text: lines.join("\n") }],
          structuredContent: payload as unknown as Record<string, unknown>,
        };
      }

      case "get_methodology": {
        const parsed = GetMethodologyArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);
        const doc = getMethodologyDoc(parsed.data.doc);
        return {
          content: [{ type: "text", text: doc.markdown }],
          structuredContent: doc as unknown as Record<string, unknown>,
        };
      }

      case "submit_feedback": {
        const parsed = SubmitFeedbackArgs.safeParse(args);
        if (!parsed.success) return invalidInputResult(name, parsed.error);
        return await runSubmitFeedback(parsed.data, runtime.feedbackHandler);
      }

      default:
        throw new ProtocolError(-32602, `Unknown tool: ${name}`, {
          name,
          param: "name",
        });
    }
  } catch (err) {
    if (err instanceof ProtocolError) throw err;
    if (runtime.signal?.aborted) throw err;
    return toolErrorResult(err, name);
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
      const recentEvidence = listRecentEvidence().map((ev) => ({
        uri: `amigable://evidence/${ev.body_sha256}`,
        name: `evidence-${ev.body_sha256.slice(0, 12)}`,
        description: `HTML crudo verificable MEF (corte ${ev.as_of}, ${ev.size_bytes} bytes, sha256=${ev.body_sha256})`,
        mimeType: "text/html",
      }));
      const recentExports = listRecentExports().map((ex) => ({
        uri: ex.uri,
        name: `export-${ex.id.slice(0, 12)}.csv`,
        description: `CSV descargable (${ex.row_count} filas, ${ex.size_bytes} bytes, corte ${ex.as_of}, sha256=${ex.csv_sha256.slice(0, 16)}...)`,
        mimeType: "text/csv",
      }));
      const resources = [
        ...LEGACY_RESOURCES.map(({ docId: _docId, ...rest }) => rest),
        ...listAllSkillResources(),
        ...recentExports,
        ...recentEvidence,
      ];
      const payload: Record<string, unknown> = {
        resources,
        ...(context.era === "modern"
          ? { ttlMs: LIST_TTL_MS, cacheScope: "public" }
          : {}),
      };
      return session.wrapResult(context, payload);
    }

    case "resources/templates/list": {
      const resourceTemplates = [
        {
          uriTemplate: "amigable://evidence/{sha256}",
          name: "mef-raw-evidence",
          description:
            "HTML crudo original de MEF Consulta Amigable cuyo SHA-256 coincide con provenance.body_sha256 (verificación independiente OCI).",
          mimeType: "text/html",
        },
        {
          uriTemplate: "amigable://export/{id}",
          name: "mef-csv-export",
          description:
            "Archivo CSV UTF-8 BOM generado por consultas grandes, cruces 2D o output='resource'.",
          mimeType: "text/csv",
        },
      ];
      return session.wrapResult(context, { resourceTemplates });
    }

    case "resources/read": {
      if (!isObject(params) || typeof params.uri !== "string") {
        throw new ProtocolError(
          -32602,
          "resources/read requires string params.uri",
        );
      }
      const uri = params.uri;
      if (uri.startsWith("amigable://export/")) {
        const id = uri.slice("amigable://export/".length);
        let rec: ReturnType<typeof getCsvExportById>;
        try {
          rec = getCsvExportById(id);
        } catch (err) {
          throw new ProtocolError(
            -32602,
            err instanceof Error ? err.message : `Invalid export URI: ${uri}`,
            { uri },
          );
        }
        if (!rec) {
          throw new ProtocolError(
            -32602,
            `[EXPORT_NOT_FOUND] Exportación "${id}" no encontrada o expirada. Vuelve a ejecutar la consulta con output="resource" para regenerarla.`,
            { uri, id, code: "EXPORT_NOT_FOUND" },
          );
        }
        return session.wrapResult(context, {
          contents: [
            {
              uri,
              mimeType: "text/csv",
              text: rec.csv,
              _meta: {
                csv_sha256: rec.csv_sha256,
                row_count: rec.row_count,
                columns: rec.columns,
                as_of: rec.as_of,
                expires_at: rec.expires_at,
              },
            },
          ],
        });
      }
      if (uri.startsWith("amigable://evidence/")) {
        const hash = uri.slice("amigable://evidence/".length);
        const rec = getEvidenceBySha256(hash);
        if (!rec) {
          throw new ProtocolError(
            -32602,
            `Evidencia no encontrada en memoria reciente para sha256 "${hash}". Ejecuta primero la consulta o usa CLI --evidence-dir para guardar recibos persistentes.`,
            { uri, sha256: hash },
          );
        }
        return session.wrapResult(context, {
          contents: [
            {
              uri,
              mimeType: "text/html",
              text: rec.html,
              _meta: {
                body_sha256: rec.body_sha256,
                url: rec.url,
                portal_url: rec.portal_url,
                as_of: rec.as_of,
                fetched_at: rec.fetched_at,
              },
            },
          ],
        });
      }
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

    case "prompts/list": {
      const payload: Record<string, unknown> = {
        prompts: PROMPT_CATALOG,
        ...(context.era === "modern"
          ? { ttlMs: LIST_TTL_MS, cacheScope: "public" }
          : {}),
      };
      return session.wrapResult(context, payload);
    }

    case "prompts/get": {
      if (!isObject(params) || typeof params.name !== "string") {
        throw new ProtocolError(
          -32602,
          "prompts/get requires string params.name",
        );
      }
      const rawArgs = isObject(params.arguments) ? params.arguments : {};
      const strArgs: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawArgs)) {
        if (typeof v === "string") strArgs[k] = v;
      }
      const built = buildPromptMessages(params.name, strArgs);
      return session.wrapResult(context, built);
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
      const payload: Record<string, unknown> = {
        skill,
        ...(context.era === "modern"
          ? { ttlMs: LIST_TTL_MS, cacheScope: "public" }
          : {}),
      };
      return session.wrapResult(context, payload);
    }

    default:
      throw new ProtocolError(-32601, `Method not found: ${method}`, {
        method,
      });
  }
}

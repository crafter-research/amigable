#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { Command } from "commander";
import {
  AMIGABLE_VERSION,
  AmigableError,
  DEFAULT_YEAR,
  FEEDBACK_IMPACTS,
  FEEDBACK_TOOL_NAMES,
  FEEDBACK_TYPES,
  type FeedbackInput,
  buildNavegarQuery,
  compareEntities,
  defaultTransport,
  feedbackEndpoint,
  getAvance,
  getBundledSkill,
  getCliSchema,
  getMethodologyDoc,
  getProjectAlerts,
  getProjectByCui,
  isFeedbackDisabled,
  listBundledSkills,
  listCatalogDimension,
  loadCatalog,
  normalizeFeedbackInput,
  parseDimensionKey,
  parseSortSpec,
  queryBudget,
  queryRaw,
  querySeries,
  resolveEntityOrThrow,
  runDoctor,
  searchEntities,
  submitFeedbackToEndpoint,
  syncCatalogSnapshot,
} from "../../core/src/index.ts";
import type {
  AmigableEnvelope,
  QueryFilters,
  ScopeKind,
  SourceFeed,
} from "../../core/src/types.ts";
import { startMcpHttp } from "../../mcp/src/http.ts";
import { startMcpStdio } from "../../mcp/src/stdio.ts";
import { printBanner } from "./cligentic/foundation/banner.ts";
import { detectMode, shouldColor } from "./cligentic/platform/detect.ts";
import {
  bold,
  danger,
  info,
  muted,
  ok,
  strong,
  truncateVisible,
} from "./cligentic/platform/style.ts";
import {
  fmtMoney,
  projectFields,
  renderBudgetCsv,
  renderBudgetHuman,
  renderBudgetMarkdown,
  renderCompareCsv,
  renderCompareHuman,
  renderErrorHuman,
  renderSeriesCsv,
  renderSeriesHuman,
  renderTable,
  renderTopProjectsHuman,
} from "./format.ts";

interface GlobalOpts {
  json?: boolean;
  params?: string;
  fields?: string;
  noCache?: boolean;
  evidenceDir?: string;
}

const BANNER_CONFIG = {
  name: "amigable",
  tagline:
    "Consulta Amigable, por fin amigable · MEF / SIAF · amigable.crafter.ing",
  version: AMIGABLE_VERSION,
  gradient: ["#1B6B4A", "#C4831D"] as [string, string],
};

function isJsonOutput(g: GlobalOpts, explicitFormat?: string): boolean {
  if (explicitFormat === "json") return true;
  if (explicitFormat && explicitFormat !== "json") return false;
  return detectMode({ json: g.json }) === "json";
}

function makeProgressLogger(
  g: GlobalOpts,
): ((msg: string) => void) | undefined {
  if (isJsonOutput(g)) return undefined;
  return (msg: string) => {
    process.stderr.write(`  ${muted(msg)}\n`);
  };
}

function parseParamsJson<T>(raw?: string): Partial<T> {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Partial<T>;
  } catch (err) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `JSON inválido en --params: ${err instanceof Error ? err.message : String(err)}`,
      exitCode: 2,
    });
  }
}

function emitEnvelope(
  env: AmigableEnvelope,
  g: GlobalOpts,
  opts: { format?: string; out?: string; exact?: boolean } = {},
): void {
  const fmt = opts.format?.toLowerCase();
  let output: string;

  if (fmt === "csv") {
    output = renderBudgetCsv(env);
  } else if (fmt === "md" || fmt === "markdown") {
    output = renderBudgetMarkdown(env, opts.exact);
  } else if (isJsonOutput(g, fmt)) {
    output = `${JSON.stringify(projectFields(env, g.fields), null, 2)}\n`;
  } else {
    output = `${renderBudgetHuman(env, { exact: opts.exact })}\n`;
  }

  if (opts.out) {
    writeFileSync(opts.out, output, "utf8");
    const check = shouldColor() ? ok("✓") : "ok";
    process.stderr.write(`  ${check} Exportado en ${opts.out}\n`);
    return;
  }
  process.stdout.write(output);
}

function handleError(err: unknown, g: GlobalOpts): void {
  const jsonMode = detectMode({ json: g.json }) === "json";
  if (err instanceof AmigableError) {
    if (jsonMode) {
      process.stdout.write(`${JSON.stringify(err.toJSON(), null, 2)}\n`);
    } else {
      process.stderr.write(`\n${renderErrorHuman(err)}\n\n`);
    }
    process.exitCode = err.exitCode;
    return;
  }

  const message = err instanceof Error ? err.message : String(err);
  if (jsonMode) {
    process.stdout.write(
      `${JSON.stringify(
        {
          ok: false,
          schemaVersion: "1",
          error: {
            code: "INTERNAL_ERROR",
            message,
            exitCode: 1,
            retryable: false,
            details: null,
          },
          nextSteps: [],
        },
        null,
        2,
      )}\n`,
    );
  } else {
    const cross = shouldColor() ? "✗" : "x";
    process.stderr.write(
      `\n  ${danger(`${cross} Error`)} ${muted("[INTERNAL_ERROR]")} ${message}\n\n`,
    );
  }
  process.exitCode = 1;
}

const program = new Command();

program
  .name("amigable")
  .description(
    "CLI y servidor MCP (no oficial) para MEF Consulta Amigable / SIAF con integridad al centavo",
  )
  .version(AMIGABLE_VERSION)
  .option(
    "--json",
    "Salida estructurada JSON (automática cuando stdout no es TTY)",
  )
  .option(
    "--params <json>",
    "Parámetros canónicos en JSON (prevalecen sobre flags)",
  )
  .option("--fields <csv>", "Proyección de campos JSON separados por coma")
  .option("--no-cache", "Ignorar caché en disco y consultar MEF en vivo")
  .option(
    "--evidence-dir <dir>",
    "Guardar HTML crudo y receipt.json con SHA-256 para auditoría OCI",
  )
  .addHelpText(
    "after",
    `
Ejemplos rápidos:
  $ amigable avance minsa
  $ amigable budget compare --entities "minsa,minedu,mtc" --by categoria
  $ amigable budget series --entity minsa --from 2020 --to 2026 --freq anual
  $ amigable budget get --entity E.11.011 --categoria "materno" --by mes --compare-year 2025
  $ amigable catalog list categorias --filter salud
  $ amigable skills get core
  $ amigable doctor --full
  $ amigable mcp
  $ amigable feedback --help
`,
  );

// 1. Shorthand: amigable avance [entity]
program
  .command("avance [entity]")
  .description(
    "Atajo ejecutivo: saldos por fase, cuello, genéricas y top 5 proyectos por saldo",
  )
  .option("-y, --year <year>", "Año fiscal (2016-2026)", String(DEFAULT_YEAR))
  .option("--source <feed>", "Fuente MEF: diario|mensual", "diario")
  .option("--exact", "Mostrar soles completos con centavos en modo tabla")
  .option("--format <fmt>", "Formato de salida: table|json|md|csv")
  .option("--out <file>", "Guardar resultado en archivo")
  .action(async (entity: string | undefined, opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const p = parseParamsJson<{
        entity?: string;
        year?: number;
        source?: SourceFeed;
      }>(g.params);
      const year = p.year ?? Number(opts.year);
      const res = await getAvance({
        entity: p.entity ?? entity,
        year,
        source: (p.source ?? opts.source) as SourceFeed,
        noCache: g.noCache,
        evidenceDir: g.evidenceDir,
      });
      emitEnvelope(res, g, {
        format: opts.format,
        out: opts.out,
        exact: opts.exact,
      });
      const resolvedFmt = (opts.format as string | undefined)?.toLowerCase();
      const isTableOut =
        resolvedFmt === "table" || (!resolvedFmt && !isJsonOutput(g));
      if (isTableOut && !opts.out && res.data?.top_proyectos_saldo?.length) {
        process.stdout.write(
          `${renderTopProjectsHuman(res.data.top_proyectos_saldo, res.provenance.as_of, year, Boolean(opts.exact))}\n\n`,
        );
      }
    } catch (err) {
      handleError(err, g);
    }
  });

// 2. entity search
const entityCmd = program
  .command("entity")
  .description("Buscar y resolver entidades públicas");

entityCmd
  .command("search <query>")
  .description(
    "Busca entidades en el catálogo empaquetado 2026 (0 llamadas de red)",
  )
  .option(
    "--type <kind>",
    "Tipo: nivel|sector|pliego|gore|ejecutora|municipalidad|mancomunidad|munis|territorio",
  )
  .option("--dep <departamento>", "Filtrar por departamento")
  .option("--limit <n>", "Máximo de candidatos", "8")
  .action((query: string, opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const catalog = loadCatalog(DEFAULT_YEAR);
      const res = searchEntities(catalog, {
        query,
        type: opts.type,
        departamento: opts.dep,
        limit: Number(opts.limit),
      });
      const payload = {
        ok: true,
        schemaVersion: "1",
        command: "entity.search",
        query,
        catalog_year: catalog.year,
        catalog_as_of: catalog.as_of,
        exact_match: res.exact_match,
        territorial_disambiguation: res.territorial_disambiguation,
        candidates: res.candidates,
      };
      if (isJsonOutput(g)) {
        process.stdout.write(
          `${JSON.stringify(projectFields(payload, g.fields), null, 2)}\n`,
        );
        return;
      }
      if (res.candidates.length === 0) {
        handleError(
          new AmigableError({
            code: "EMPTY_RESULT",
            message: `Sin coincidencias para "${query}" en el catálogo ${catalog.year}.`,
            exitCode: 3,
          }),
          g,
        );
        return;
      }

      const lines: string[] = [""];
      const heading = res.exact_match
        ? `${ok("✓")} ${bold(strong(`Coincidencia única para "${query}"`))}`
        : res.territorial_disambiguation
          ? bold(strong(`4 interpretaciones territoriales para "${query}"`))
          : bold(
              strong(`Candidatos para "${query}" (${res.candidates.length})`),
            );
      lines.push(
        `  ${heading}  ${muted(`catálogo ${catalog.year} · al ${catalog.as_of}`)}`,
      );
      lines.push("");

      const rows = res.candidates.map((c) => [
        info(c.id),
        muted(c.kind),
        truncateVisible(c.nombre, 46),
        c.departamento ?? muted("-"),
        c.pim_ref ? fmtMoney(c.pim_ref, false) : muted("-"),
      ]);
      const tbl = renderTable(
        ["entity_id", "Tipo", "Entidad", "Dpto", "PIM ref"],
        rows,
        [false, false, false, false, true],
      );
      for (const l of tbl.split("\n")) lines.push(`  ${l}`);
      const arrow = shouldColor() ? "→" : "->";
      const firstId = res.candidates[0]?.id;
      if (firstId) {
        lines.push("");
        lines.push(`  ${muted(`${arrow} amigable avance ${firstId}`)}`);
        lines.push(
          `  ${muted(`${arrow} Web:`)} ${info(`https://amigable.crafter.ing/e/${encodeURIComponent(firstId)}`)}`,
        );
      }
      lines.push("");
      process.stdout.write(`${lines.join("\n")}\n`);
    } catch (err) {
      handleError(err, g);
    }
  });

// 3. budget get
const budgetCmd = program
  .command("budget")
  .description("Consultar ejecución presupuestal");

budgetCmd
  .command("get")
  .description(
    "Consulta ejecución presupuestal con desagregación (--by), filtros y comparativo",
  )
  .option(
    "-e, --entity <idOrText>",
    "entity_id o texto único (default: AMIGABLE_ENTITY o Total Nacional)",
  )
  .option("-y, --year <year>", "Año fiscal 2016-2026", String(DEFAULT_YEAR))
  .option("--source <feed>", "Fuente MEF: diario|mensual", "diario")
  .option(
    "--by <dimension>",
    "Dimensión de desagregación (generica, fuente, rubro, funcion, proyecto, mes, etc.)",
  )
  .option(
    "--funcion <codeOrText>",
    "Filtro por función (código o nombre, ej. 20 o salud)",
  )
  .option(
    "--categoria <codeOrText>",
    "Filtro por categoría presupuestal / programa (ej. 0002 o materno)",
  )
  .option(
    "--fuente <codeOrAlias>",
    "Filtro por fuente (1-5, RO, RDR, ROOC, DyT, RD)",
  )
  .option(
    "--rubro <codeOrAlias>",
    "Filtro por rubro (00, 07/FONCOMUN, 09/RDR, 15/FONCOR, 18/CANON)",
  )
  .option(
    "--generica <codeOrAlias>",
    "Filtro por genérica (2.1, 2.2, 2.3, 2.6, 2.7, 2.8 o código completo)",
  )
  .option("--ubicacion <dep>", "Filtro por departamento de meta (21=)")
  .option("--trimestre <1..4>", "Filtro por trimestre (22=)")
  .option("--scope <scope>", "Alcance: todo|actividades|proyectos", "todo")
  .option(
    "--sort <spec>",
    "Ordenamiento: [-]pia|pim|certificacion|devengado|girado|avance|saldo",
  )
  .option("--top <n>", "Máximo de filas (1-1000)", "20")
  .option("--min-pim <soles>", "Filtro cliente de PIM mínimo en soles")
  .option("--avance-max <pct>", "Filtro cliente de avance máximo en %")
  .option(
    "--compare-year <year>",
    "Año para comparar ritmo mensual acumulado (con --by mes)",
  )
  .option("--format <fmt>", "Formato: table|json|md|csv")
  .option("--out <file>", "Escribir salida en archivo")
  .option("--exact", "Mostrar soles exactos en modo tabla/md")
  .option(
    "--explain",
    "Imprimir solo la URL canónica y portal_url sin consultar MEF",
  )
  .action(async (opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const p = parseParamsJson<{
        entity?: string;
        year?: number;
        by?: string;
        filters?: QueryFilters;
        scope?: ScopeKind;
        sort?: string;
        top?: number;
        minPim?: number;
        avanceMax?: number;
        compareYear?: number;
      }>(g.params);

      const year = p.year ?? Number(opts.year);
      const scope = (p.scope ?? opts.scope) as ScopeKind;
      const filters: QueryFilters = {
        ...(opts.funcion ? { funcion: opts.funcion } : {}),
        ...(opts.categoria ? { categoria: opts.categoria } : {}),
        ...(opts.fuente ? { fuente: opts.fuente } : {}),
        ...(opts.rubro ? { rubro: opts.rubro } : {}),
        ...(opts.generica ? { generica: opts.generica } : {}),
        ...(opts.ubicacion ? { ubicacion: opts.ubicacion } : {}),
        ...(opts.trimestre ? { trimestre: opts.trimestre } : {}),
        ...(p.filters ?? {}),
      };

      if (opts.explain) {
        const rawEnt = p.entity ?? opts.entity ?? process.env.AMIGABLE_ENTITY;
        const catalog = loadCatalog(year);
        const resolved = rawEnt ? resolveEntityOrThrow(catalog, rawEnt) : null;
        const byKey =
          (p.by ?? opts.by)
            ? parseDimensionKey((p.by ?? opts.by) as string)
            : resolved
              ? "generica"
              : "nivel";
        const sortSpec = parseSortSpec(p.sort ?? opts.sort);
        const built = buildNavegarQuery({
          year,
          scope,
          entity: resolved,
          by: byKey,
          filters,
          sortField: sortSpec.field === "saldo" ? "pim" : sortSpec.field,
          sortOrder: sortSpec.order,
          cpage: 1,
          psize: Math.min(p.top ?? Number(opts.top), 1000),
        });
        const out = {
          ok: true,
          schemaVersion: "1",
          command: "budget.explain",
          entity: resolved,
          ...built,
        };
        process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
        return;
      }

      const res = await queryBudget({
        entity: p.entity ?? opts.entity,
        year,
        source: opts.source as SourceFeed,
        by: p.by ?? opts.by,
        filters,
        scope,
        sort: p.sort ?? opts.sort,
        top: p.top ?? Number(opts.top),
        minPim:
          p.minPim ??
          (opts.minPim !== undefined ? Number(opts.minPim) : undefined),
        avanceMax:
          p.avanceMax ??
          (opts.avanceMax !== undefined ? Number(opts.avanceMax) : undefined),
        compareYear:
          p.compareYear ??
          (opts.compareYear !== undefined
            ? Number(opts.compareYear)
            : undefined),
        noCache: g.noCache,
        evidenceDir: g.evidenceDir,
        onProgress: makeProgressLogger(g),
      });
      emitEnvelope(res, g, {
        format: opts.format,
        out: opts.out,
        exact: opts.exact,
      });
    } catch (err) {
      handleError(err, g);
    }
  });

budgetCmd
  .command("compare")
  .description(
    "Compara 2 a 25 entidades lado a lado y cruza sus programas/dimensiones (--by categoria|generica|funcion)",
  )
  .requiredOption(
    "--entities <csv>",
    "Lista de 2 a 25 entidades separadas por coma (ej. 'minsa,minedu,mtc' o IDs)",
  )
  .option("-y, --year <year>", "Año fiscal 2016-2026", String(DEFAULT_YEAR))
  .option("--source <feed>", "Fuente MEF: diario|mensual", "diario")
  .option(
    "--by <dim>",
    "Cruzar por dimensión común: categoria|funcion|generica|fuente|rubro|ubicacion",
  )
  .option(
    "--categoria <codeOrText>",
    "Filtro por programa/categoría presupuestal",
  )
  .option("--funcion <codeOrText>", "Filtro por función")
  .option(
    "--fuente <codeOrAlias>",
    "Filtro por fuente (RO, RDR, ROOC, DyT, RD)",
  )
  .option("--rubro <codeOrAlias>", "Filtro por rubro (FONCOMUN, CANON, etc.)")
  .option(
    "--generica <codeOrAlias>",
    "Filtro por genérica (2.1, 2.3, 2.6, etc.)",
  )
  .option("--ubicacion <dep>", "Filtro por departamento de meta")
  .option("--scope <scope>", "Alcance: todo|actividades|proyectos", "todo")
  .option(
    "--sort <spec>",
    "Ranking por: [-]avance|pim|devengado|saldo",
    "-avance",
  )
  .option("--top <n>", "Filas en la matriz cruzada (--by)", "15")
  .option("--format <fmt>", "Formato: table|json|csv")
  .option("--out <file>", "Guardar en archivo")
  .option("--exact", "Mostrar soles exactos en modo tabla")
  .action(async (opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const filters: QueryFilters = {
        ...(opts.categoria ? { categoria: opts.categoria } : {}),
        ...(opts.funcion ? { funcion: opts.funcion } : {}),
        ...(opts.fuente ? { fuente: opts.fuente } : {}),
        ...(opts.rubro ? { rubro: opts.rubro } : {}),
        ...(opts.generica ? { generica: opts.generica } : {}),
        ...(opts.ubicacion ? { ubicacion: opts.ubicacion } : {}),
      };
      const entityList = String(opts.entities)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await compareEntities({
        entities: entityList,
        year: Number(opts.year),
        source: opts.source as SourceFeed,
        by: opts.by,
        filters,
        scope: opts.scope as ScopeKind,
        sort: opts.sort,
        top: Number(opts.top),
        noCache: g.noCache,
        onProgress: makeProgressLogger(g),
      });
      const fmt = (opts.format as string | undefined)?.toLowerCase();
      let output: string;
      if (fmt === "csv") {
        output = renderCompareCsv(res);
      } else if (isJsonOutput(g, fmt)) {
        output = `${JSON.stringify(projectFields(res, g.fields), null, 2)}\n`;
      } else {
        output = renderCompareHuman(res, { exact: opts.exact });
      }
      if (opts.out) {
        writeFileSync(opts.out, output, "utf8");
        const check = shouldColor() ? ok("✓") : "ok";
        process.stderr.write(`  ${check} Exportado en ${opts.out}\n`);
        return;
      }
      process.stdout.write(output);
    } catch (err) {
      handleError(err, g);
    }
  });

budgetCmd
  .command("series")
  .description(
    "Serie temporal filtrable (anual 2016-2026 o mensual continua YYYY-MM) sobre los 6 grupos de filtros MEF",
  )
  .option(
    "-e, --entity <idOrText>",
    "Entidad (default: AMIGABLE_ENTITY o Total Nacional)",
  )
  .option("--from <year>", "Año inicial (2016-2026)")
  .option("--to <year>", "Año final (2016-2026)", String(DEFAULT_YEAR))
  .option("--freq <freq>", "Frecuencia: anual|mensual", "anual")
  .option("--source <feed>", "Fuente MEF: diario|mensual", "diario")
  .option(
    "--categoria <codeOrText>",
    "Filtro por programa/categoría presupuestal",
  )
  .option("--proyecto <cui>", "Filtro por CUI / producto-proyecto")
  .option("--funcion <codeOrText>", "Filtro por función")
  .option("--fuente <codeOrAlias>", "Filtro por fuente")
  .option("--rubro <codeOrAlias>", "Filtro por rubro")
  .option("--generica <codeOrAlias>", "Filtro por genérica")
  .option("--ubicacion <dep>", "Filtro por departamento de meta")
  .option("--scope <scope>", "Alcance: todo|actividades|proyectos", "todo")
  .option("--format <fmt>", "Formato: table|json|csv")
  .option("--out <file>", "Guardar en archivo")
  .option("--exact", "Mostrar soles exactos en modo tabla")
  .action(async (opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const filters: QueryFilters = {
        ...(opts.categoria ? { categoria: opts.categoria } : {}),
        ...(opts.proyecto ? { proyecto: opts.proyecto } : {}),
        ...(opts.funcion ? { funcion: opts.funcion } : {}),
        ...(opts.fuente ? { fuente: opts.fuente } : {}),
        ...(opts.rubro ? { rubro: opts.rubro } : {}),
        ...(opts.generica ? { generica: opts.generica } : {}),
        ...(opts.ubicacion ? { ubicacion: opts.ubicacion } : {}),
      };
      const res = await querySeries({
        entity: opts.entity,
        from: opts.from !== undefined ? Number(opts.from) : undefined,
        to: Number(opts.to),
        freq: opts.freq as "anual" | "mensual",
        source: opts.source as SourceFeed,
        filters,
        scope: opts.scope as ScopeKind,
        noCache: g.noCache,
        onProgress: makeProgressLogger(g),
      });
      const fmt = (opts.format as string | undefined)?.toLowerCase();
      let output: string;
      if (fmt === "csv") {
        output = renderSeriesCsv(res);
      } else if (isJsonOutput(g, fmt)) {
        output = `${JSON.stringify(projectFields(res, g.fields), null, 2)}\n`;
      } else {
        output = renderSeriesHuman(res, { exact: opts.exact });
      }
      if (opts.out) {
        writeFileSync(opts.out, output, "utf8");
        const check = shouldColor() ? ok("✓") : "ok";
        process.stderr.write(`  ${check} Exportado en ${opts.out}\n`);
        return;
      }
      process.stdout.write(output);
    } catch (err) {
      handleError(err, g);
    }
  });

// 4. project get & alerts
const projectCmd = program
  .command("project")
  .description("Consultar proyectos de inversión pública (CUI)");

projectCmd
  .command("get <cui>")
  .description(
    "Desagrega un CUI por nivel de gobierno (E/R/M) y ejecutoras/municipalidades con enlace SSI",
  )
  .option("-y, --year <year>", "Año fiscal 2016-2026", String(DEFAULT_YEAR))
  .option("--exact", "Mostrar soles exactos")
  .option("--format <fmt>", "Formato: table|json|md|csv")
  .option("--out <file>", "Guardar en archivo")
  .action(async (cui: string, opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const res = await getProjectByCui({
        cui,
        year: Number(opts.year),
        noCache: g.noCache,
        evidenceDir: g.evidenceDir,
      });
      const resolvedFmt = (opts.format as string | undefined)?.toLowerCase();
      if (
        !opts.out &&
        !isJsonOutput(g, resolvedFmt) &&
        resolvedFmt !== "md" &&
        resolvedFmt !== "csv" &&
        res.data?.ssi
      ) {
        const ssi = res.data.ssi;
        const lines: string[] = [
          "",
          `  ${bold(strong(`Obra CUI ${ssi.cui}`))}  ${muted(`${ssi.situacion ?? "-"} · ${ssi.estado ?? "-"} · Invierte.pe SSI`)}`,
          `  ${ssi.nombre}`,
          "",
          `  ${muted("Costo viable")}      ${fmtMoney(ssi.monto_viable, Boolean(opts.exact))}    ${muted("Costo actual.")}  ${bold(fmtMoney(ssi.costo_actualizado, Boolean(opts.exact)))}${ssi.variacion_costo_pct !== null ? ` (${ssi.variacion_costo_pct >= 0 ? "+" : ""}${ssi.variacion_costo_pct}%)` : ""}`,
          `  ${muted("Devengado acum.")}   ${fmtMoney(ssi.devengado_acumulado, Boolean(opts.exact))}    ${muted("Avance físico")}  ${bold(ssi.avance_fisico_pct !== null ? `${ssi.avance_fisico_pct}%` : "n/a")} ${muted(`(financiero acum. ${ssi.avance_financiero_acum_pct ?? "n/a"}%)`)}`,
          ...(ssi.fecha_inicio_ejecucion || ssi.fecha_fin_ejecucion
            ? [
                `  ${muted("Plazo ejecución")}   ${ssi.fecha_inicio_ejecucion ?? "?"} -> ${ssi.fecha_fin_ejecucion ?? "?"}${ssi.beneficiarios ? `    ${muted("Beneficiarios")}  ${ssi.beneficiarios.toLocaleString("en-US")}` : ""}`,
              ]
            : []),
          ...(ssi.uei ? [`  ${muted("UEI")}               ${ssi.uei}`] : []),
          `  ${muted("Ficha SSI")}         ${info(ssi.ssi_url)}`,
          `  ${muted("Web citable")}       ${info(`https://amigable.crafter.ing/cui/${encodeURIComponent(ssi.cui)}`)}`,
        ];
        process.stdout.write(`${lines.join("\n")}\n`);
      }
      emitEnvelope(res, g, {
        format: opts.format,
        out: opts.out,
        exact: opts.exact,
      });
    } catch (err) {
      handleError(err, g);
    }
  });

projectCmd
  .command("alerts")
  .description(
    "Lista proyectos de inversión ordenados por saldo por devengar con banderas mecánicas",
  )
  .requiredOption("-e, --entity <idOrText>", "Entidad a auditar")
  .option("-y, --year <year>", "Año fiscal 2016-2026", String(DEFAULT_YEAR))
  .option("--top <n>", "Máximo de proyectos", "15")
  .option("--min-pim <soles>", "PIM mínimo en soles")
  .option("--avance-max <pct>", "Avance máximo en %")
  .option("--exact", "Mostrar soles exactos")
  .option("--format <fmt>", "Formato: table|json|md|csv")
  .option("--out <file>", "Guardar en archivo")
  .action(async (opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const res = await getProjectAlerts({
        entity: opts.entity,
        year: Number(opts.year),
        top: Number(opts.top),
        minPim: opts.minPim !== undefined ? Number(opts.minPim) : undefined,
        avanceMax:
          opts.avanceMax !== undefined ? Number(opts.avanceMax) : undefined,
        noCache: g.noCache,
        evidenceDir: g.evidenceDir,
      });
      emitEnvelope(res, g, {
        format: opts.format,
        out: opts.out,
        exact: opts.exact,
      });
    } catch (err) {
      handleError(err, g);
    }
  });

// 5. catalog sync / status
const catalogCmd = program
  .command("catalog")
  .description("Gestionar snapshot local de entidades MEF");

catalogCmd
  .command("list <kind>")
  .description(
    "Lista offline categorías presupuestales (programas), funciones, fuentes, rubros o genéricas (0 GETs)",
  )
  .option("--filter <text>", "Filtrar por texto o código")
  .option("-y, --year <year>", "Año fiscal", String(DEFAULT_YEAR))
  .action((kind: string, opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const res = listCatalogDimension(kind, Number(opts.year), opts.filter);
      if (isJsonOutput(g)) {
        process.stdout.write(
          `${JSON.stringify(projectFields(res, g.fields), null, 2)}\n`,
        );
        return;
      }
      const lines: string[] = [
        "",
        `  ${bold(strong(`Catálogo MEF: ${res.kind}`))}  ${muted(`${res.items.length} ítems (${res.year})`)}`,
        "",
      ];
      const tbl = renderTable(
        ["Código", "Alias", "Descripción"],
        res.items.map((it) => [
          info(it.code),
          muted(it.alias ?? "-"),
          it.nombre,
        ]),
        [false, false, false],
      );
      for (const l of tbl.split("\n")) lines.push(`  ${l}`);
      lines.push("");
      process.stdout.write(`${lines.join("\n")}\n`);
    } catch (err) {
      handleError(err, g);
    }
  });

catalogCmd
  .command("status")
  .description("Muestra estado e integridad del catálogo cargado")
  .option("-y, --year <year>", "Año fiscal", String(DEFAULT_YEAR))
  .action((opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const cat = loadCatalog(Number(opts.year), defaultTransport);
      const summary = {
        ok: true,
        schemaVersion: "1",
        command: "catalog.status",
        year: cat.year,
        built_at: cat.built_at,
        as_of: cat.as_of,
        total_entities: cat.entities.length,
        counts: cat.counts,
        integrity: cat.integrity,
      };
      if (isJsonOutput(g)) {
        process.stdout.write(
          `${JSON.stringify(projectFields(summary, g.fields), null, 2)}\n`,
        );
        return;
      }
      const badge = cat.integrity.pliegos_parity_ok
        ? ok("✓ paridad OK")
        : danger("✗ paridad FALLO");
      process.stdout.write(
        `\n  ${bold(strong(`Catálogo MEF ${cat.year}`))}  ${badge}\n` +
          `  ${muted(`Corte SIAF: ${cat.as_of} · generado: ${cat.built_at}`)}\n\n` +
          `  ${renderTable(
            ["Grupo", "Total"],
            [
              ["Sectores nacionales", String(cat.counts.sectores_nacionales)],
              ["Pliegos nacionales", String(cat.counts.pliegos_nacionales)],
              [
                "Ejecutoras nacionales",
                String(cat.counts.ejecutoras_nacionales),
              ],
              ["Pliegos regionales", String(cat.counts.pliegos_regionales)],
              [
                "Ejecutoras regionales",
                String(cat.counts.ejecutoras_regionales),
              ],
              ["Municipalidades", String(cat.counts.municipalidades)],
              ["Mancomunidades", String(cat.counts.mancomunidades)],
              [bold("Total entidades"), bold(String(cat.entities.length))],
            ],
            [false, true],
          )
            .split("\n")
            .join("\n  ")}\n\n`,
      );
    } catch (err) {
      handleError(err, g);
    }
  });

catalogCmd
  .command("sync")
  .description(
    "Reconstruye el catálogo desde MEF recorriendo sectores (~40 GETs a 1 req/s)",
  )
  .option("-y, --year <year>", "Año fiscal", String(DEFAULT_YEAR))
  .action(async (opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      process.stderr.write(
        `  ${muted("Sincronizando catálogo MEF (~40 GETs seriales a 1 req/s)...")}\n`,
      );
      const snap = await syncCatalogSnapshot(
        defaultTransport,
        Number(opts.year),
        {
          onProgress: (m) => process.stderr.write(`  ${muted(m)}\n`),
        },
      );
      const out = {
        ok: true,
        schemaVersion: "1",
        command: "catalog.sync",
        year: snap.year,
        as_of: snap.as_of,
        total_entities: snap.entities.length,
        counts: snap.counts,
        integrity: snap.integrity,
      };
      if (isJsonOutput(g)) {
        process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
        return;
      }
      process.stdout.write(
        `  ${ok("✓")} Catálogo ${snap.year} sincronizado: ${bold(String(snap.entities.length))} entidades (corte ${snap.as_of})\n`,
      );
    } catch (err) {
      handleError(err, g);
    }
  });

// 6. methodology
program
  .command("methodology [id]")
  .description(
    "Imprime guía metodológica SIAF/MEF (ejecucion|trampas|reglas|dimensiones)",
  )
  .action((id?: string) => {
    const g = program.opts<GlobalOpts>();
    try {
      const doc = getMethodologyDoc(id);
      if (isJsonOutput(g)) {
        process.stdout.write(
          `${JSON.stringify(projectFields({ ok: true, schemaVersion: "1", ...doc }, g.fields), null, 2)}\n`,
        );
        return;
      }
      process.stdout.write(`${doc.markdown}\n`);
    } catch (err) {
      handleError(err, g);
    }
  });

// 7. schema
program
  .command("schema [command]")
  .description(
    "Introspección de esquema para agentes (comandos, flags, dimensiones y exit codes)",
  )
  .action((cmd?: string) => {
    const g = program.opts<GlobalOpts>();
    try {
      const schema = getCliSchema(cmd);
      process.stdout.write(
        `${JSON.stringify(projectFields(schema, g.fields), null, 2)}\n`,
      );
    } catch (err) {
      handleError(err, g);
    }
  });

// 8. doctor
program
  .command("doctor")
  .description(
    "Verifica conectividad MEF, corte as_of, integridad grp1==td y canarios (--full)",
  )
  .option(
    "--full",
    "Ejecutar canarios completos (orden col8, colisión MINSA 011, paridad mensual)",
  )
  .option("-y, --year <year>", "Año fiscal", String(DEFAULT_YEAR))
  .action(async (opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const report = await runDoctor({
        full: Boolean(opts.full),
        year: Number(opts.year),
      });
      if (isJsonOutput(g)) {
        process.stdout.write(
          `${JSON.stringify(projectFields(report, g.fields), null, 2)}\n`,
        );
        process.exitCode = report.exitCode;
        return;
      }
      const badge = report.ok ? ok("✓ OK") : danger("✗ FALLOS");
      const lines: string[] = [
        "",
        `  ${bold(strong("amigable doctor"))}  ${badge}  ${muted(`corte SIAF: ${report.as_of ?? "n/a"}`)}`,
        "",
      ];
      const rows = report.checks.map((c) => [
        c.ok
          ? ok(shouldColor() ? "✓ PASS" : "PASS")
          : danger(shouldColor() ? "✗ FAIL" : "FAIL"),
        bold(c.name),
        c.detail,
      ]);
      const tbl = renderTable(["Estado", "Check", "Detalle"], rows, [
        false,
        false,
        false,
      ]);
      for (const l of tbl.split("\n")) lines.push(`  ${l}`);
      lines.push("");
      process.stdout.write(`${lines.join("\n")}\n`);
      process.exitCode = report.exitCode;
    } catch (err) {
      handleError(err, g);
    }
  });

// 9. query raw (CLI-only, strictly validated)
const queryCmd = program
  .command("query")
  .description("Consultas avanzadas validadas (solo CLI)");
queryCmd
  .command("raw <querystring>")
  .description(
    "Consulta directa validada contra Navegar_7.aspx (bloquea pliego sin sector, col0/col9 y años no soportados)",
  )
  .action(async (querystring: string) => {
    const g = program.opts<GlobalOpts>();
    try {
      const res = await queryRaw(querystring, {
        noCache: g.noCache,
        evidenceDir: g.evidenceDir,
      });
      emitEnvelope(res, g);
    } catch (err) {
      handleError(err, g);
    }
  });

// 10. skills (evergreen binary-hosted agent guides, matching agent-browser / surfacer)
const skillsCmd = program
  .command("skills")
  .description(
    "Guías agent-first embebidas y versionadas con el binario (skills list / skills get core)",
  );

skillsCmd
  .command("list")
  .description(
    "Lista los skills y referencias embebidas en esta versión de amigable",
  )
  .action(() => {
    const g = program.opts<GlobalOpts>();
    try {
      const items = listBundledSkills();
      if (g.json) {
        process.stdout.write(
          `${JSON.stringify({ ok: true, schemaVersion: "1", version: AMIGABLE_VERSION, skills: items }, null, 2)}\n`,
        );
        return;
      }
      if (!process.stdout.isTTY) {
        for (const s of items) {
          process.stdout.write(`  ${s.name.padEnd(14)} ${s.description}\n`);
        }
        return;
      }
      const lines = [
        "",
        `  ${bold(strong("amigable skills"))}  ${muted(`v${AMIGABLE_VERSION}`)}`,
        "",
        ...renderTable(
          ["Skill", "Referencias", "Descripción"],
          items.map((s) => [
            info(s.name),
            muted(s.refs.join(", ")),
            s.description,
          ]),
          [false, false, false],
        )
          .split("\n")
          .map((l) => `  ${l}`),
        "",
        `  ${muted("→ amigable skills get core")}`,
        "",
      ];
      process.stdout.write(`${lines.join("\n")}\n`);
    } catch (err) {
      handleError(err, g);
    }
  });

skillsCmd
  .command("get <name>")
  .description(
    "Imprime el manual Markdown versionado del skill (core|operario|auditoria)",
  )
  .option("--full", "Incluir todas las referencias metodológicas del skill")
  .option(
    "--ref <ref>",
    "Anexar una referencia metodológica (repetible: ejecucion|trampas|reglas|dimensiones)",
    (val: string, prev: string[]) => [...prev, val],
    [] as string[],
  )
  .action((name: string, opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      const skill = getBundledSkill(name, {
        full: Boolean(opts.full),
        refs: opts.ref as string[],
      });
      // Unlike data commands, `skills get` emits raw Markdown even when piped so agents read it directly,
      // emitting JSON only when explicit --json is requested (matches agent-browser skills get core).
      if (g.json) {
        process.stdout.write(
          `${JSON.stringify(projectFields({ ok: true, schemaVersion: "1", ...skill }, g.fields), null, 2)}\n`,
        );
        return;
      }
      process.stdout.write(skill.markdown);
    } catch (err) {
      handleError(err, g);
    }
  });

// 11. mcp
program
  .command("mcp")
  .description(
    "Inicia servidor MCP (stdio por defecto; --http para Streamable HTTP local)",
  )
  .option("--http", "Iniciar transporte Streamable HTTP en lugar de stdio")
  .option("--port <port>", "Puerto HTTP (con --http)", "8787")
  .action(async (opts) => {
    const g = program.opts<GlobalOpts>();
    try {
      if (opts.http) {
        await startMcpHttp(Number(opts.port));
      } else {
        await startMcpStdio();
      }
    } catch (err) {
      handleError(err, g);
    }
  });

// 12. feedback (agent-first, anonymous, explicit consent)
const FEEDBACK_FIELD_KEYS = new Set([
  "type",
  "tool",
  "task",
  "expected",
  "actual",
  "impact",
  "model",
  "error_code",
  "as_of",
  "note",
]);

async function readStdinText(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseFeedbackFields(raw: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const pair of raw) {
    const idx = pair.indexOf("=");
    const key = (idx === -1 ? pair : pair.slice(0, idx))
      .trim()
      .toLowerCase()
      .replace(/-/g, "_");
    if (idx === -1 || !FEEDBACK_FIELD_KEYS.has(key)) {
      throw new AmigableError({
        code: "INVALID_PARAMS",
        message: `--field inválido: "${pair}". Usa key=value con key en: ${[...FEEDBACK_FIELD_KEYS].join(", ")}.`,
        exitCode: 2,
        details: { param: "field" },
      });
    }
    out[key] = pair.slice(idx + 1);
  }
  return out;
}

function parseContextJson(raw?: string): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `JSON inválido en --context-json: ${err instanceof Error ? err.message : String(err)}`,
      exitCode: 2,
      details: { param: "context_json" },
    });
  }
}

async function confirmOnTty(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    const answer = await rl.question(question);
    return /^(y|yes|s|si|sí)$/i.test(answer.trim());
  } finally {
    rl.close();
  }
}

program
  .command("feedback [note]")
  .description(
    "Envía un reporte anónimo a los mantenedores (cifras dudosas o defectos de amigable). Usa --dry-run para ver el payload exacto",
  )
  .option("--type <type>", `Tipo: ${FEEDBACK_TYPES.join("|")}`)
  .option("--tool <tool>", `Tool involucrado: ${FEEDBACK_TOOL_NAMES.join("|")}`)
  .option("--task <text>", "Qué intentabas lograr (máx. 280)")
  .option("--expected <text>", "Lo esperado (máx. 1000)")
  .option("--actual <text>", "Lo obtenido (máx. 1000)")
  .option("--impact <impact>", `Impacto: ${FEEDBACK_IMPACTS.join("|")}`)
  .option("--model <model>", "Modelo del agente (opcional)")
  .option("--error-code <code>", "Código de error (ej. INVALID_DIMENSION)")
  .option("--as-of <date>", "provenance.as_of de la respuesta involucrada")
  .option(
    "--context-json <json>",
    "Parámetros de la consulta en JSON (entity, year, by, filters...)",
  )
  .option(
    "--field <key=value>",
    "Campo estilo `vercel feedback` (repetible): type, tool, task, expected, actual, impact, model, error_code, as_of",
    (val: string, prev: string[]) => [...prev, val],
    [] as string[],
  )
  .option("--dry-run", "Imprime el payload sanitizado exacto y sale sin enviar")
  .option("--yes", "Envía sin preguntar (obligatorio cuando no hay TTY)")
  .addHelpText(
    "after",
    `
Nota: usa "-" como nota para leerla desde stdin. --json (global) fuerza salida JSON.

Ejemplos:
  $ amigable feedback "by=programa devolvió INVALID_DIMENSION" --type bug --tool query_budget --dry-run
  $ amigable feedback "PIM de MINSA difiere entre web y MCP con igual as_of" \\
      --type data_quality --tool get_overview --field as_of=2026-12-08 --impact wrong_data --yes
  $ echo "nota larga..." | amigable feedback - --type friction --yes

Privacidad: se envían solo los campos del payload mostrado por --dry-run
(schema, app, appVersion, surface, type, tool, note, task, expected, actual,
impact, queryContext sanitizado, errorCode, asOf, model, userConfirmed).
Emails, teléfonos, DNI, URLs no MEF, tokens y rutas locales se redactan.
Desactívalo con AMIGABLE_FEEDBACK=0 o DO_NOT_TRACK=1.
`,
  )
  .action(async (noteArg: string | undefined, opts) => {
    const g = program.opts<GlobalOpts>();
    const jsonMode = detectMode({ json: g.json }) === "json";
    try {
      const fields = parseFeedbackFields(opts.field as string[]);
      let note = noteArg ?? fields.note;
      if (note === "-") note = await readStdinText();
      const input: FeedbackInput = {
        type: opts.type ?? fields.type ?? "bug",
        tool: opts.tool ?? fields.tool,
        note,
        task: opts.task ?? fields.task,
        expected: opts.expected ?? fields.expected,
        actual: opts.actual ?? fields.actual,
        impact: opts.impact ?? fields.impact,
        model: opts.model ?? fields.model,
        errorCode: opts.errorCode ?? fields.error_code,
        asOf: opts.asOf ?? fields.as_of,
        queryContext: parseContextJson(opts.contextJson),
        surface: "cli",
      };
      const preview = normalizeFeedbackInput(input, { surface: "cli" });
      const endpoint = feedbackEndpoint();

      if (opts.dryRun) {
        process.stdout.write(
          `${JSON.stringify({ ok: true, dry_run: true, endpoint, payload: preview }, null, 2)}\n`,
        );
        return;
      }

      if (isFeedbackDisabled()) {
        const body = {
          ok: false,
          status: "disabled",
          message:
            "Feedback desactivado por AMIGABLE_FEEDBACK=0 o DO_NOT_TRACK=1; no se envió nada.",
        };
        if (jsonMode) {
          process.stdout.write(`${JSON.stringify(body, null, 2)}\n`);
        } else {
          process.stderr.write(`  ${muted(body.message)}\n`);
        }
        return;
      }

      if (!opts.yes) {
        const interactive =
          Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY);
        if (!interactive) {
          const err = new AmigableError({
            code: "CONFIRMATION_REQUIRED",
            message:
              "Sin TTY no se envía nada sin --yes. Revisa la vista previa y reintenta con --yes si el usuario aceptó el envío.",
            exitCode: 2,
            details: { param: "yes" },
          });
          if (jsonMode) {
            process.stdout.write(
              `${JSON.stringify({ ...err.toJSON(), preview }, null, 2)}\n`,
            );
          } else {
            process.stderr.write(
              `${JSON.stringify(preview, null, 2)}\n\n${renderErrorHuman(err)}\n\n`,
            );
          }
          process.exitCode = 2;
          return;
        }
        process.stderr.write(
          `\n  ${bold("Vista previa del reporte anónimo")} ${muted(`→ ${endpoint}`)}\n${JSON.stringify(preview, null, 2)}\n\n`,
        );
        const accepted = await confirmOnTty(
          "  ¿Enviar este reporte anónimo? [y/N] ",
        );
        if (!accepted) {
          process.stderr.write(`  ${muted("Cancelado; no se envió nada.")}\n`);
          return;
        }
      }

      const receipt = await submitFeedbackToEndpoint({
        endpoint,
        payload: { ...preview, userConfirmed: true },
      });
      if (jsonMode) {
        process.stdout.write(
          `${JSON.stringify({ schemaVersion: "1", ...receipt }, null, 2)}\n`,
        );
      } else {
        const check = shouldColor() ? ok("✓") : "ok";
        process.stderr.write(
          `  ${check} Reporte recibido${receipt.id ? `: ${strong(receipt.id)}` : ""} ${muted(`(${receipt.status})`)}\n`,
        );
      }
      if (!receipt.ok) process.exitCode = 1;
    } catch (err) {
      handleError(err, g);
    }
  });

// Show TTY-only branded banner strictly on stderr for bare invoke or top-level --help
const rawArgs = process.argv.slice(2);
const isTopHelp =
  rawArgs.length === 1 && (rawArgs[0] === "--help" || rawArgs[0] === "-h");

if (rawArgs.length === 0) {
  if (process.stdout.isTTY) {
    printBanner(BANNER_CONFIG);
  }
  process.stderr.write(program.helpInformation());
  process.exitCode = 2;
} else {
  if (isTopHelp && process.stdout.isTTY) {
    printBanner(BANNER_CONFIG);
  }
  program
    .parseAsync(process.argv)
    .catch((err) => handleError(err, program.opts<GlobalOpts>()));
}

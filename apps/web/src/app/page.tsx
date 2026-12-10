import { CierreBoard } from "@/components/CierreBoard";
import { ConnectStrip } from "@/components/ConnectStrip";
import { FreshnessBadge } from "@/components/FreshnessBadge";
import { HeroSearch } from "@/components/HeroSearch";
import { PipelineBar } from "@/components/PipelineBar";
import { WorkbenchRoot } from "@/components/workbench/WorkbenchRoot";
import {
  type SummaryLike,
  cierreMetrics,
  diasRestantes,
  fmtMilMillones,
  fmtPct,
} from "@/lib/format";
import { getCierreDataset, getLiveSnapshot } from "@/lib/server/data";
import type { Metadata } from "next";
import Link from "next/link";

export const revalidate = 3600;

export const metadata: Metadata = {
  title: "amigable · Consulta Amigable, por fin amigable",
  description:
    "Busca cualquiera de las 3,262 entidades del Estado peruano (con RUC SUNAT y UEs históricas 2016-2026) y mira cuánto gastó, cuánto le falta y dónde se traba. Web citable, CLI y 10 tools MCP.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "amigable · Consulta Amigable, por fin amigable",
    description:
      "El presupuesto público del Perú al centavo exacto (2016-2026). Web citable, CLI y 10 tools MCP con integridad fail-closed.",
    url: "https://amigable.crafter.ing",
    siteName: "amigable · Crafter Research",
    locale: "es_PE",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "amigable · Consulta Amigable, por fin amigable",
    description:
      "El presupuesto público del Perú al centavo exacto (MEF / SIAF). Web citable, CLI y 10 tools MCP.",
  },
};

interface TrapItem {
  stat: string;
  statTone: "brass" | "accent";
  span: "wide" | "narrow";
  title: string;
  mef: string;
  amigable: string;
  tech: string;
}

const TRAPS: TrapItem[] = [
  {
    stat: "81",
    statTone: "brass",
    span: "wide",
    title: "El total aparece como un porcentaje",
    mef: "Sin _uhc=yes, table.History imprime el avance redondeado (81) en vez de los S/ 285.1 mil M certificados.",
    amigable:
      "Fuerza _uhc=yes en cada consulta, ignora table.History y valida el total sumando filas verificadas.",
    tech: "Inv. I2: query.ts fija _uhc=yes y parse.ts prohíbe selectores .History bajo CI.",
  },
  {
    stat: "+S/ 25.6 M",
    statTone: "brass",
    span: "wide",
    title: "MINSA mezclado con Despacho Presidencial",
    mef: "Consultar pliego 011 sin sector 11 suma silenciosamente S/ 25.6 M de otro pliego.",
    amigable:
      "Resuelve siempre la cadena completa (1=E&2=11&3=011) desde un catálogo verificado con paridad al centavo.",
    tech: "Inv. I1: validateAncestryParams rechaza cualquier 3= sin 1= y 2=, y bloquea --by en el mismo nivel.",
  },
  {
    stat: "< S/ 1.00",
    statTone: "accent",
    span: "narrow",
    title: "Centavos verificados en cada celda",
    mef: "La tabla visible redondea montos a soles enteros y oculta decimales.",
    amigable:
      "Lee los 8 campos exactos de grp1 y compara fila por fila contra cada celda visible.",
    tech: "Inv. I3: parseNavegarHtml aborta con PARSE_MISMATCH (exit 5) si diff >= 100 centavos.",
  },
  {
    stat: "0 filas",
    statTone: "brass",
    span: "narrow",
    title: "Errores disfrazados de éxito",
    mef: "Años o columnas fuera de rango responden HTTP 200 con páginas vacías o de error.",
    amigable:
      "Enruta solo años válidos y rechaza cualquier respuesta sin fecha de corte oficial.",
    tech: "Inv. I4: parseNavegarHtml clasifica páginas sin LblLastUpdate como UPSTREAM_SOFT_404 (exit 4).",
  },
  {
    stat: "exit 5",
    statTone: "accent",
    span: "narrow",
    title: "Si el corte cambia, paramos",
    mef: "Consultas multipágina pueden mezclar datos de ayer con datos de hoy sin avisar.",
    amigable:
      "Verifica la fecha de corte as_of en cada página y aborta si cambia a mitad de consulta.",
    tech: "Inv. I6: assertSameCutoff corta con MIXED_CUTOFF (exit 5) antes de combinar totales.",
  },
];

export default function HomePage() {
  const snapshot = getLiveSnapshot();
  const cierre = getCierreDataset();
  const nat = snapshot.national_diario as {
    summary: SummaryLike;
    provenance: { as_of: string; portal_url: string };
  };
  const summary = nat.summary;
  const asOf = snapshot.as_of_diario;
  const dias = diasRestantes(asOf);
  const ritmo = cierreMetrics(summary, asOf);
  const nationalAvance = summary.avance_pct ?? 80.7;

  return (
    <main className="mx-auto max-w-[1220px] px-5 sm:px-6">
      {/* HERO "CIERRE 2026" */}
      <section className="pt-12 pb-16 sm:pt-16 sm:pb-20 lg:pt-20 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left 7 cols */}
          <div className="lg:col-span-7 space-y-6">
            <FreshnessBadge
              asOf={asOf}
              origin="snapshot"
              portalUrl={nat.provenance.portal_url}
            />

            <h1 className="text-[38px] leading-[1.07] sm:text-[54px] lg:text-[62px] lg:leading-[1.03] font-semibold tracking-[-0.045em] text-ink">
              {dias !== null && dias > 0 ? (
                <>
                  Quedan {dias} días y{" "}
                  <span className="text-brass-ink">
                    {fmtMilMillones(summary.fases.saldo_por_devengar, {
                      long: true,
                    })}
                  </span>{" "}
                  sin gastar.
                  <br />
                  <span className="text-accent">
                    ¿Quién se está quedando atrás?
                  </span>
                </>
              ) : (
                <>
                  El año fiscal {cierre.year} cerró con{" "}
                  <span className="text-brass-ink">
                    {fmtMilMillones(summary.fases.saldo_por_devengar, {
                      long: true,
                    })}
                  </span>{" "}
                  sin gastar.
                  <br />
                  <span className="text-accent">
                    Esto quedó en cada entidad.
                  </span>
                </>
              )}
            </h1>

            <p className="max-w-[58ch] text-[17px] sm:text-[19px] leading-[1.55] text-ink-2">
              El Estado lleva{" "}
              <span className="font-semibold text-ink tabular-nums">
                {fmtPct(summary.avance_pct)}
              </span>{" "}
              de su presupuesto {cierre.year}.
              {ritmo ? (
                <>
                  {" "}
                  Para cerrar al 100% tendría que gastar{" "}
                  <span className="font-semibold text-ink tabular-nums">
                    {ritmo.ritmoNecesarioStr} al día
                  </span>
                  , {ritmo.multiplicador} veces su ritmo del año.
                </>
              ) : null}
            </p>

            {/* Instant search right in Hero -> navigates straight to /e/[id] or /cui/[cui] */}
            <div className="max-w-xl">
              <HeroSearch />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
              <a
                href="#cierre"
                className="inline-flex h-11 px-5 items-center justify-center rounded-control bg-accent text-[14px] font-medium text-white hover:bg-accent-strong transition-colors"
              >
                Ver ranking del cierre
              </a>
              <Link
                href="/conectar"
                className="inline-flex h-11 px-5 items-center justify-center rounded-control border border-rule-strong bg-paper-card text-[14px] font-medium text-ink hover:border-accent hover:text-accent transition-colors"
              >
                Úsalo en Claude o ChatGPT →
              </Link>
            </div>

            <p className="text-[13px] text-ink-3">
              Fuente: MEF Consulta Amigable / SIAF e Invierte.pe · Proyecto
              independiente, no oficial ·{" "}
              <Link
                href="/metodologia"
                className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent hover:decoration-accent transition-colors"
              >
                Cómo verificamos →
              </Link>
            </p>
          </div>

          {/* Right 5 cols: Live Cierre 2026 Card */}
          <div className="lg:col-span-5">
            <div className="rounded-card border border-rule bg-paper-card shadow-card p-6 sm:p-7 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-medium text-ink">
                  Perú · Presupuesto {cierre.year}
                </span>
                {dias !== null && dias > 0 && (
                  <span className="font-mono text-xs font-medium text-brass-ink tabular-nums">
                    Faltan {dias} días
                  </span>
                )}
              </div>

              <div>
                <div className="text-[54px] sm:text-[68px] leading-none font-semibold tracking-[-0.04em] text-accent tabular-nums">
                  {fmtPct(summary.avance_pct)}
                </div>
                <div className="mt-2 text-[15px] text-ink-2">
                  gastado (devengado / PIM)
                </div>
                <div className="mt-1 text-[14px] text-ink-3 tabular-nums">
                  <span className="font-medium text-ink">
                    {fmtMilMillones(summary.devengado)}
                  </span>{" "}
                  de{" "}
                  <span className="font-medium text-ink">
                    {fmtMilMillones(summary.pim)}
                  </span>
                </div>
              </div>

              <PipelineBar summary={summary} compact />

              {ritmo && (
                <dl className="grid grid-cols-2 gap-3 rounded-control bg-paper-well px-4 py-3 text-[13px]">
                  <div>
                    <dt className="text-[11px] font-mono uppercase tracking-[0.06em] text-ink-3">
                      Ritmo necesario
                    </dt>
                    <dd className="mt-0.5 font-semibold text-brass-ink tabular-nums">
                      {ritmo.ritmoNecesarioStr}/día
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-mono uppercase tracking-[0.06em] text-ink-3">
                      Ritmo del año
                    </dt>
                    <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                      {ritmo.ritmoAnualStr}/día
                    </dd>
                  </div>
                </dl>
              )}

              <div className="flex items-center justify-between text-[12px] text-ink-3 pt-1">
                <span>Cálculo derivado al centavo</span>
                <Link
                  href="/cierre-2026"
                  className="font-medium text-accent hover:text-accent-strong transition-colors"
                >
                  Ver ranking →
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Single-line Trust Strip */}
        <div className="mt-12 pt-5 border-t border-rule overflow-x-auto">
          <div className="flex items-center justify-start lg:justify-center gap-x-4 gap-y-1 font-mono text-[12px] text-ink-3 whitespace-nowrap">
            <span>3,262 entidades (2016-2026)</span>
            <span aria-hidden="true">·</span>
            <span>1,835 con RUC SUNAT</span>
            <span aria-hidden="true">·</span>
            <span>centavos verificados contra HTML del MEF</span>
            <span aria-hidden="true">·</span>
            <span>5 errores silenciosos bloqueados</span>
            <span aria-hidden="true">·</span>
            <span>Web, CLI y MCP para Claude y ChatGPT</span>
          </div>
        </div>
      </section>

      <div className="space-y-24 lg:space-y-32 pb-24">
        {/* CIERRE 2026 INTERACTIVE RANKING BOARD */}
        <CierreBoard cierre={cierre} nationalAvancePct={nationalAvance} />

        {/* WORKBENCH AVANZADO */}
        <section id="explorar" className="space-y-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-accent">
              Explorador interactivo
            </div>
            <h2 className="text-[28px] leading-[1.15] sm:text-[40px] sm:leading-[1.1] font-semibold tracking-[-0.03em] text-ink">
              Explora, compara y cruza programas
            </h2>
            <p className="text-[15px] leading-[1.6] text-ink-2">
              Filtra gasto operativo vs obras, compara hasta 10 entidades y
              revisa series históricas 2020-2026 con el comando CLI y enlace MEF
              reproducible.
            </p>
          </div>
          <WorkbenchRoot />
        </section>

        {/* 5 ERRORES SILENCIOSOS DEL MEF */}
        <section id="trampas" className="space-y-8">
          <div className="space-y-2.5 max-w-2xl">
            <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-brass-ink">
              Integridad fail-closed
            </div>
            <h2 className="text-[28px] leading-[1.15] sm:text-[40px] sm:leading-[1.1] font-semibold tracking-[-0.03em] text-ink">
              5 errores silenciosos del portal MEF que amigable bloquea
            </h2>
            <p className="text-[15px] leading-[1.6] text-ink-2">
              Responden HTTP 200 y parecen datos válidos. Los detectamos en
              código y, si algo no cuadra, paramos en vez de inventar cifras.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-6 gap-4">
            {TRAPS.map((t) => (
              <article
                key={t.title}
                className={`rounded-card border border-rule bg-paper-card shadow-card p-6 flex flex-col justify-between gap-4 ${
                  t.span === "wide" ? "lg:col-span-3" : "lg:col-span-2"
                }`}
              >
                <div className="space-y-3">
                  <div
                    className={`text-[36px] sm:text-[42px] leading-none font-semibold tracking-[-0.035em] tabular-nums ${
                      t.statTone === "brass" ? "text-brass-ink" : "text-accent"
                    }`}
                  >
                    {t.stat}
                  </div>
                  <h3 className="text-[18px] leading-[1.33] font-semibold tracking-[-0.015em] text-ink">
                    {t.title}
                  </h3>
                  <div className="space-y-2 text-[14px] leading-[1.55] text-ink-2">
                    <p>
                      <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-3 mr-1.5">
                        MEF:
                      </span>
                      {t.mef}
                    </p>
                    <p>
                      <span className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-accent mr-1.5">
                        amigable:
                      </span>
                      {t.amigable}
                    </p>
                  </div>
                </div>

                <details className="pt-2 border-t border-rule text-xs text-ink-3">
                  <summary className="cursor-pointer font-medium text-ink-2 select-none">
                    Detalle técnico
                  </summary>
                  <p className="mt-2 font-mono text-[12px] leading-relaxed text-ink-3">
                    {t.tech}
                  </p>
                </details>
              </article>
            ))}
          </div>
        </section>

        {/* CONECTAR CLI / MCP / SKILLS */}
        <ConnectStrip />

        {/* FOOTER */}
        <footer className="pt-8 border-t border-rule flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[13px] text-ink-3">
          <div className="space-y-1">
            <div className="font-medium text-ink">
              amigable · Crafter Research
            </div>
            <div>
              Proyecto independiente y no oficial. Datos públicos del Ministerio
              de Economía y Finanzas (MEF / SIAF e Invierte.pe).
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-ink-2">
            <Link
              href="/cierre-2026"
              className="hover:text-ink transition-colors"
            >
              Cierre 2026
            </Link>
            <Link
              href="/metodologia"
              className="hover:text-ink transition-colors"
            >
              Metodología
            </Link>
            <Link
              href="/changelog"
              className="hover:text-ink transition-colors"
            >
              Changelog
            </Link>
            <a
              href="https://www.npmjs.com/package/amigable"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink transition-colors"
            >
              npm
            </a>
            <a
              href="https://github.com/crafter-research/amigable"
              target="_blank"
              rel="noreferrer"
              className="hover:text-ink transition-colors"
            >
              GitHub
            </a>
          </div>
        </footer>
      </div>
    </main>
  );
}

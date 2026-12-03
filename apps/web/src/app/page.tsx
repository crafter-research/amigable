import Link from "next/link";
import { ConnectStrip } from "@/components/ConnectStrip";
import { CopyCommand } from "@/components/CopyCommand";
import { PipelineBar } from "@/components/PipelineBar";
import { WorkbenchRoot } from "@/components/workbench/WorkbenchRoot";
import snapshotData from "@/data/live-snapshot.json";
import {
  diasRestantes,
  fmtFechaCorte,
  fmtMilMillones,
  fmtPct,
} from "@/lib/format";

interface TrapItem {
  span: string;
  stat: string;
  statSub?: string;
  statTone: "error" | "guarantee";
  title: string;
  mef: string;
  amigable: string;
  tech: string;
}

const TRAPS: TrapItem[] = [
  {
    span: "lg:col-span-3",
    stat: "81",
    statSub: "en vez de S/ 285.1 mil M",
    statTone: "error",
    title: "El total aparece como un porcentaje",
    mef: "Sin _uhc=yes, la fila TOTAL imprime el avance redondeado dentro de Certificación.",
    amigable: "Fuerza _uhc=yes en cada consulta e ignora esa tabla por invariante de CI.",
    tech: "En GET directo sin _uhc=yes, table.History coloca 81 en la columna Certificación (en vez de S/ 285,146,328,331). Verificado en vivo el 2026-12-03.",
  },
  {
    span: "lg:col-span-3",
    stat: "+S/ 25.6 M",
    statSub: "de error silencioso en MINSA",
    statTone: "error",
    title: "MINSA mezclado con otro pliego",
    mef: "Filtrar pliego 3=011 sin sector 2=11 suma Despacho Presidencial bajo HTTP 200.",
    amigable: "Construye el catálogo por sector y valida paridad exacta al centavo.",
    tech: "3=011 sin 1=E&2=11 devuelve PIA S/ 6,360.1 M en la genérica 2.1 frente a S/ 6,334.4 M reales del MINSA. amigable bloquea rutas sin ancestros completos (exit 2).",
  },
  {
    span: "lg:col-span-2",
    stat: "< S/ 1.00",
    statSub: "tolerancia por celda",
    statTone: "guarantee",
    title: "Centavos verificados en cada fila",
    mef: "Las celdas HTML redondean a enteros mientras los centavos viven en grp1.",
    amigable: "Lee input[name='grp1'] y compara contra el td visible fila por fila.",
    tech: "grp1 trae 8 campos con Certificación al final. Si abs(grp1 - td) >= S/ 1.00 en cualquier columna, abortamos con PARSE_MISMATCH (exit 5).",
  },
  {
    span: "lg:col-span-2",
    stat: "0 filas",
    statSub: "bajo HTTP 200",
    statTone: "error",
    title: "Errores disfrazados de éxito",
    mef: "Un año incompatible o un orden inválido responde HTTP 200 vacío.",
    amigable: "Enruta 2016-2026 y rechaza derivas de esquema antes de devolver datos.",
    tech: "Navegar_7.aspx?y=2011 y of=col9 devuelven 200 sin filas útiles. amigable clasifica páginas .NET sin tabla de datos como UPSTREAM_SOFT_404 (exit 4).",
  },
  {
    span: "lg:col-span-2",
    stat: "exit 5",
    statSub: "fail-closed",
    statTone: "guarantee",
    title: "Si el corte cambia, paramos",
    mef: "Un comparativo largo puede mezclar cifras de dos días D-1 distintos.",
    amigable: "Invalida caché por fecha as_of y aborta si detecta cortes mezclados.",
    tech: "Diario (Navegar_7.aspx) y mensual (mensual/Navegar_6.aspx) mantienen sondas separadas. Cualquier cambio de corte entre subconsultas dispara MIXED_CUTOFF (exit 5).",
  },
];

export default function HomePage() {
  const nat = snapshotData.national_diario;
  const summary = nat.summary;
  const fechaCorta = fmtFechaCorte(snapshotData.as_of_diario, false);
  const fechaLarga = fmtFechaCorte(snapshotData.as_of_diario, true);
  const dias = diasRestantes(snapshotData.as_of_diario);
  const devengadoLong = fmtMilMillones(summary?.devengado, {
    long: true,
    decimals: 1,
  });
  const pimLong = fmtMilMillones(summary?.pim, { long: true, decimals: 1 });
  const saldoLong = fmtMilMillones(summary?.fases.saldo_por_devengar, {
    long: true,
    decimals: 1,
  });

  return (
    <div className="mx-auto max-w-[1220px] px-5 sm:px-6">
      <main className="space-y-24 lg:space-y-32 pb-20">
        {/* HERO: vender en 3 segundos */}
        <section className="pt-12 pb-2 sm:pt-16 lg:pt-24 grid gap-10 lg:grid-cols-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-2">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-accent opacity-60" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-accent" />
              </span>
              <span>En vivo · corte SIAF {fechaLarga}</span>
            </div>

            <h1 className="text-[40px] leading-[1.08] tracking-[-0.035em] sm:text-[56px] lg:text-[64px] lg:leading-[1.03] lg:tracking-[-0.045em] font-semibold text-ink">
              Consulta Amigable,
              <br />
              <span className="text-accent">por fin amigable.</span>
            </h1>

            <p className="text-[17px] leading-[1.55] sm:text-[19px] sm:leading-[1.58] text-ink-2 max-w-[58ch]">
              Busca cualquiera de las 3,177 entidades del Estado y mira cuánto
              gastó, cuánto le falta y dónde se traba. Desde la web, tu terminal
              o tu agente de IA.
            </p>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
              <a
                href="#buscar"
                className="inline-flex items-center justify-center h-12 px-5 rounded-control bg-accent text-accent-ink text-[14px] font-medium tracking-[-0.005em] hover:bg-accent-strong transition-colors w-full sm:w-auto"
              >
                Buscar una entidad
              </a>
              <CopyCommand
                command="npx amigable avance minsa"
                variant="dark"
                className="w-full sm:w-auto sm:min-w-[290px]"
              />
            </div>

            <p className="text-[13px] text-ink-3 leading-relaxed">
              Fuente: MEF Consulta Amigable / SIAF · Proyecto independiente, no
              oficial ·{" "}
              <Link
                href="/metodologia"
                className="text-ink-2 underline underline-offset-4 hover:text-ink transition-colors"
              >
                Cómo verificamos →
              </Link>
            </p>
          </div>

          {/* Card en vivo del Perú 2026 */}
          <div className="lg:col-span-5 rounded-card border border-rule bg-paper-card shadow-card p-6 sm:p-7 space-y-5">
            <div className="flex items-center justify-between gap-2 text-xs text-ink-3">
              <span className="font-medium text-ink-2">
                Perú · Presupuesto 2026
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-accent">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                {fechaCorta}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="text-[56px] sm:text-[68px] leading-none font-semibold tracking-[-0.04em] tabular-nums text-ink">
                {fmtPct(summary?.avance_pct)}
              </div>
              <p className="text-[15px] text-ink-2">
                del presupuesto 2026 ya se gastó
              </p>
              <p className="text-[14px] text-ink-3 tabular-nums">
                {devengadoLong} de {pimLong}
              </p>
            </div>

            <PipelineBar summary={summary} compact />

            <div className="rounded-control bg-paper-well px-3.5 py-2.5 text-[13px] leading-snug text-ink-2">
              Quedan{" "}
              <strong className="font-semibold text-ink tabular-nums">
                {saldoLong}
              </strong>{" "}
              por gastar
              {dias !== null ? (
                <>
                  {" "}
                  y{" "}
                  <strong className="font-semibold text-ink tabular-nums">
                    {dias} días
                  </strong>{" "}
                  para cerrar el año.
                </>
              ) : (
                "."
              )}
            </div>
          </div>
        </section>

        {/* WORKBENCH UNIFICADO */}
        <WorkbenchRoot />

        {/* 5 ERRORES SILENCIOSOS DEL PORTAL MEF */}
        <section id="trampas" className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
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
            <Link
              href="/metodologia#trampas"
              className="text-sm font-medium text-accent hover:underline shrink-0"
            >
              Ver evidencia técnica →
            </Link>
          </div>

          <div className="grid gap-4 lg:grid-cols-6">
            {TRAPS.map((t) => (
              <article
                key={t.title}
                className={`${t.span} rounded-card border border-rule bg-paper-card shadow-card p-6 flex flex-col justify-between gap-5`}
              >
                <div className="space-y-4">
                  <div className="space-y-1">
                    <div
                      className={`text-[36px] sm:text-[42px] leading-none font-semibold tracking-[-0.035em] tabular-nums ${
                        t.statTone === "error"
                          ? "text-brass-ink"
                          : "text-accent"
                      }`}
                    >
                      {t.stat}
                    </div>
                    {t.statSub && (
                      <div className="text-xs text-ink-3">{t.statSub}</div>
                    )}
                  </div>

                  <h3 className="text-[18px] leading-[1.33] font-semibold tracking-[-0.015em] text-ink">
                    {t.title}
                  </h3>

                  <dl className="space-y-2 text-[14px] leading-[1.5]">
                    <div>
                      <dt className="inline font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-brass-ink mr-2">
                        MEF:
                      </dt>
                      <dd className="inline text-ink-2">{t.mef}</dd>
                    </div>
                    <div>
                      <dt className="inline font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-accent mr-2">
                        amigable:
                      </dt>
                      <dd className="inline text-ink">{t.amigable}</dd>
                    </div>
                  </dl>
                </div>

                <details className="border-t border-rule pt-3 text-xs text-ink-3">
                  <summary className="cursor-pointer font-medium text-ink-2 hover:text-ink select-none">
                    Detalle técnico
                  </summary>
                  <p className="mt-2 font-mono text-[12px] leading-relaxed text-ink-2">
                    {t.tech}
                  </p>
                </details>
              </article>
            ))}
          </div>
        </section>

        {/* CONECTAR CLI / MCP / SKILLS */}
        <ConnectStrip />
      </main>

      <footer className="border-t border-rule py-8 text-[13px] text-ink-3 flex flex-wrap items-center justify-between gap-4">
        <span>
          Crafter Research · Proyecto independiente (no oficial) · Fuente: MEF
          Perú (Consulta Amigable / SIAF) · Apache-2.0.
        </span>
        <div className="flex flex-wrap items-center gap-5">
          <Link href="/metodologia" className="hover:text-ink transition-colors">
            Metodología
          </Link>
          <a
            href="https://apps5.mineco.gob.pe/transparencia/Navegador/default.aspx"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-ink transition-colors"
          >
            Portal oficial MEF ↗
          </a>
          <a
            href="https://research.crafter.ing"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-ink transition-colors"
          >
            research.crafter.ing ↗
          </a>
        </div>
      </footer>
    </div>
  );
}

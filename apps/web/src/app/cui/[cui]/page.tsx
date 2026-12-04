import { CitableActions } from "@/components/CitableActions";
import { CitationBox } from "@/components/CitationBox";
import { FreshnessBadge } from "@/components/FreshnessBadge";
import { PipelineBar } from "@/components/PipelineBar";
import type { BudgetEnvelope } from "@/components/workbench/types";
import { displayName, sentenceCaseObra } from "@/lib/display";
import {
  fmtFechaCorte,
  fmtMilMillones,
  fmtMillonesCelda,
  fmtPct,
} from "@/lib/format";
import { getProjectCached } from "@/lib/server/data";
import { DEFAULT_YEAR } from "@amigable/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

export const revalidate = 3600;
export const dynamicParams = true;
export const preferredRegion = ["gru1"];
export const maxDuration = 30;

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ cui: string }>;
}): Promise<Metadata> {
  const { cui } = await params;
  if (!/^\d{6,8}$/.test(cui)) {
    return { title: "Obra no encontrada", robots: { index: false } };
  }
  const res = await getProjectCached(cui, DEFAULT_YEAR);
  if (res.state === "not_found" || res.state === "unavailable") {
    return { title: `Obra CUI ${cui}`, robots: { index: false } };
  }
  const ssi = res.env.data?.ssi;
  const title = ssi
    ? `${sentenceCaseObra(ssi.nombre).slice(0, 68)} · CUI ${cui}`
    : `Obra CUI ${cui}`;
  const desc =
    ssi &&
    ssi.brecha_financiero_fisico_pp !== null &&
    ssi.brecha_financiero_fisico_pp > 15
      ? `La plata va ${Math.round(ssi.brecha_financiero_fisico_pp)} puntos por delante de la obra. Costo actualizado: ${fmtMilMillones(ssi.costo_actualizado)}. Fuente: MEF SIAF e Invierte.pe.`
      : `Ejecución ${DEFAULT_YEAR}: ${fmtPct(res.env.summary?.avance_pct)} · ${fmtMilMillones(res.env.summary?.fases.saldo_por_devengar)} por gastar. Fuente: MEF SIAF e Invierte.pe.`;
  const fullUrl = `https://amigable.crafter.ing/cui/${cui}`;
  return {
    title,
    description: desc,
    alternates: { canonical: `/cui/${cui}` },
    openGraph: {
      title: `${title} · amigable`,
      description: desc,
      url: fullUrl,
      siteName: "amigable · Crafter Research",
      locale: "es_PE",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} · amigable`,
      description: desc,
    },
  };
}

export default async function CuiProjectPage({
  params,
}: {
  params: Promise<{ cui: string }>;
}) {
  const { cui } = await params;
  if (!/^\d{6,8}$/.test(cui)) notFound();

  const result = await getProjectCached(cui, DEFAULT_YEAR);
  if (result.state === "not_found") notFound();

  if (result.state === "unavailable") {
    return (
      <main className="mx-auto max-w-[840px] px-5 sm:px-6 py-16 space-y-5">
        <div className="font-mono text-xs uppercase tracking-[0.08em] text-brass-ink">
          Obra pública · CUI {cui}
        </div>
        <h1 className="text-[30px] font-semibold tracking-[-0.03em] text-ink">
          No pudimos consultar el proyecto ahora mismo
        </h1>
        <p className="text-sm text-ink-2">{result.reason}</p>
        <div className="flex flex-wrap gap-3">
          <a
            href={`https://ofi5.mef.gob.pe/ssi/Ssi/Index?codigo=${cui}&tipo=2`}
            target="_blank"
            rel="noreferrer"
            className="h-10 px-4 inline-flex items-center rounded-control bg-accent text-white text-xs font-medium hover:bg-accent-strong"
          >
            Abrir ficha oficial Invierte.pe SSI ↗
          </a>
          <Link
            href="/cierre-2026"
            className="h-10 px-4 inline-flex items-center rounded-control border border-rule-strong text-xs font-medium text-ink hover:bg-paper-well"
          >
            Ver ranking Cierre {DEFAULT_YEAR}
          </Link>
        </div>
      </main>
    );
  }

  const env = result.env;
  const ssi = env.data?.ssi ?? null;
  const porNivel = env.data?.por_nivel ?? [];
  const ejecutoras = (env.data?.ejecutoras ?? []).map((e) => e.row);
  const ssiUrl =
    env.data?.ssi_url ??
    `https://ofi5.mef.gob.pe/ssi/Ssi/Index?codigo=${cui}&tipo=2`;

  const prettyTitle = ssi
    ? sentenceCaseObra(ssi.nombre)
    : `Obra pública con CUI ${cui}`;

  const gap = ssi?.brecha_financiero_fisico_pp ?? null;
  const gapSentence =
    gap !== null
      ? gap > 15
        ? `La plata va ${Math.round(gap)} puntos por delante de la obra.`
        : gap < -15
          ? `La obra va ${Math.round(Math.abs(gap))} puntos por delante de los pagos.`
          : "Pagos acumulados y avance físico van parejos."
      : null;

  const syntheticEnvelope: BudgetEnvelope = {
    entity: { id: `CUI.${cui}`, nombre: prettyTitle, kind: "proyecto" },
    summary: env.summary,
    rows: ejecutoras.length > 0 ? ejecutoras : porNivel,
    provenance: env.provenance,
  };

  return (
    <main className="mx-auto max-w-[1100px] px-5 sm:px-6 py-10 sm:py-14 space-y-8">
      {/* Breadcrumb */}
      <nav
        aria-label="Ruta"
        className="flex items-center gap-2 font-mono text-xs text-ink-3"
      >
        <Link href="/" className="hover:text-ink transition-colors">
          amigable
        </Link>
        <span>/</span>
        <Link href="/cierre-2026" className="hover:text-ink transition-colors">
          Obras
        </Link>
        <span>/</span>
        <span className="text-ink">CUI {cui}</span>
      </nav>

      {/* Header */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-brass-ink uppercase tracking-[0.08em]">
          <span>Obra pública · CUI {cui}</span>
          {ssi?.estado && (
            <span className="px-2 py-0.5 rounded-full bg-paper-well text-ink-2">
              {ssi.situacion ?? ssi.estado}
            </span>
          )}
        </div>

        <h1 className="text-[28px] sm:text-[40px] leading-[1.12] font-semibold tracking-[-0.035em] text-ink">
          {prettyTitle}
        </h1>

        {ssi && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
            {ssi.uei && <span>UEI: {displayName(ssi.uei)}</span>}
            {ssi.departamento && <span>· {displayName(ssi.departamento)}</span>}
            {ssi.modalidad_ejecucion && (
              <span>· {displayName(ssi.modalidad_ejecucion)}</span>
            )}
            {ssi.beneficiarios && (
              <span>
                · {ssi.beneficiarios.toLocaleString("en-US")} beneficiarios
              </span>
            )}
          </div>
        )}

        <FreshnessBadge
          asOf={env.provenance.as_of}
          origin={result.state === "live" ? "live" : "snapshot"}
          portalUrl={env.provenance.portal_url}
        />
      </header>

      {/* HERO BLOCK: Financial vs Physical F12-B Gap */}
      <section className="rounded-card border border-rule bg-paper-card shadow-card p-6 sm:p-7 space-y-6">
        {ssi ? (
          <>
            <div className="space-y-4">
              <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
                Invierte.pe SSI · Avance acumulado de la obra
              </div>

              {/* Bar 1: Financial */}
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium text-ink">
                    Pagado acumulado (financiero)
                  </span>
                  <span className="font-semibold text-accent tabular-nums">
                    {fmtPct(ssi.avance_financiero_acum_pct)}
                  </span>
                </div>
                <div className="h-3.5 w-full rounded-full bg-paper-well overflow-hidden">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{
                      width: `${Math.min(100, Math.max(0, ssi.avance_financiero_acum_pct ?? 0))}%`,
                    }}
                  />
                </div>
              </div>

              {/* Bar 2: Physical F12-B */}
              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium text-ink">
                    Avance físico reportado (Formato 12-B)
                  </span>
                  <span className="font-semibold text-brass-ink tabular-nums">
                    {ssi.avance_fisico_pct !== null
                      ? fmtPct(ssi.avance_fisico_pct)
                      : "Sin reporte F12-B"}
                  </span>
                </div>
                <div className="h-3.5 w-full rounded-full bg-paper-well overflow-hidden">
                  <div
                    className="h-full rounded-full bg-brass"
                    style={{
                      width: `${Math.min(100, Math.max(0, ssi.avance_fisico_pct ?? 0))}%`,
                    }}
                  />
                </div>
              </div>

              {gapSentence && (
                <div
                  className={`rounded-control px-4 py-3 text-[16px] sm:text-[18px] font-semibold tracking-[-0.02em] ${
                    gap !== null && gap > 15
                      ? "bg-brass-tint text-brass-ink"
                      : "bg-paper-well text-ink"
                  }`}
                >
                  {gapSentence}
                </div>
              )}

              <div className="text-xs text-ink-3">
                {ssi.fecha_ult_act_f12b
                  ? `Última actualización F12-B: ${fmtFechaCorte(ssi.fecha_ult_act_f12b)}`
                  : "Sin fecha de actualización F12-B registrada"}
                {ssi.fecha_inicio_ejecucion || ssi.fecha_fin_ejecucion
                  ? ` · Plazo: ${ssi.fecha_inicio_ejecucion ?? "?"} a ${ssi.fecha_fin_ejecucion ?? "?"}`
                  : ""}
              </div>
            </div>

            {/* Cost Delta */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-rule">
              <div>
                <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-ink-3">
                  Costo viable inicial
                </div>
                <div className="mt-1 text-[24px] font-semibold text-ink tabular-nums">
                  {fmtMilMillones(ssi.monto_viable)}
                </div>
              </div>
              <div>
                <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-ink-3">
                  Costo actualizado
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-[24px] font-semibold text-ink tabular-nums">
                    {fmtMilMillones(ssi.costo_actualizado)}
                  </span>
                  {ssi.variacion_costo_pct !== null && (
                    <span
                      className={`px-2 py-0.5 rounded-full font-mono text-xs font-semibold tabular-nums ${
                        ssi.variacion_costo_pct > 20
                          ? "bg-brass-tint text-brass-ink"
                          : "bg-paper-well text-ink-2"
                      }`}
                    >
                      {ssi.variacion_costo_pct >= 0 ? "+" : ""}
                      {ssi.variacion_costo_pct.toFixed(1)}%
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className="font-mono text-[11px] uppercase tracking-[0.06em] text-ink-3">
                  Devengado acumulado histórico
                </div>
                <div className="mt-1 text-[24px] font-semibold text-accent tabular-nums">
                  {fmtMilMillones(ssi.devengado_acumulado)}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="rounded-control bg-paper-well/80 p-4 text-sm text-ink-2 space-y-2">
            <div className="font-medium text-ink">
              Ficha de Invierte.pe SSI no disponible desde la nube para este CUI
            </div>
            <p className="text-xs text-ink-3">
              El portal ofi5.mef.gob.pe restringe IPs de datacenter. Puedes ver
              el avance físico F12-B en la ficha oficial o ejecutando{" "}
              <code className="font-mono text-ink">
                npx amigable project get {cui}
              </code>{" "}
              localmente.
            </p>
            <a
              href={ssiUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex text-xs font-medium text-accent underline underline-offset-4"
            >
              Abrir ficha oficial Invierte.pe SSI ↗
            </a>
          </div>
        )}

        {/* Current year SIAF execution */}
        {env.summary && (
          <div className="space-y-4 pt-5 border-t border-rule">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[18px] font-semibold text-ink">
                Ejecución {DEFAULT_YEAR} (SIAF)
              </h2>
              <div className="text-sm text-ink-2 tabular-nums">
                <span className="font-semibold text-accent">
                  {fmtPct(env.summary.avance_pct)}
                </span>{" "}
                · PIM {fmtMilMillones(env.summary.pim)} · Por gastar{" "}
                <span className="font-semibold text-ink">
                  {fmtMilMillones(env.summary.fases.saldo_por_devengar)}
                </span>
              </div>
            </div>
            <PipelineBar summary={env.summary} compact />
          </div>
        )}

        {/* Ejecutoras table */}
        {ejecutoras.length > 0 && (
          <div className="space-y-3 pt-4 border-t border-rule">
            <h2 className="text-[16px] font-semibold text-ink">
              Unidades ejecutoras en {DEFAULT_YEAR}
            </h2>
            <div className="overflow-x-auto rounded-control border border-rule">
              <table className="w-full text-left border-collapse text-[13.5px]">
                <thead>
                  <tr className="border-b border-rule bg-paper-well/50 text-[11px] font-mono uppercase tracking-[0.06em] text-ink-3">
                    <th className="py-2.5 pl-4 pr-2">Ejecutora</th>
                    <th className="py-2.5 px-3 text-right">PIM (S/ M)</th>
                    <th className="py-2.5 px-3 text-right">Gastado (S/ M)</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Avance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {ejecutoras.map((r) => (
                    <tr key={r.code} className="hover:bg-paper-well/40">
                      <td className="py-2.5 pl-4 pr-2">
                        <span className="font-mono text-xs text-ink-3 mr-1.5">
                          {r.code}
                        </span>
                        <span className="font-medium text-ink">{r.label}</span>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-ink-2">
                        {fmtMillonesCelda(r.pim)}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-ink-2">
                        {fmtMillonesCelda(r.devengado)}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right font-semibold tabular-nums text-ink">
                        {fmtPct(r.avance_pct)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-2">
          <a
            href={ssiUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center h-9 px-3.5 rounded-control border border-accent text-xs font-medium text-accent hover:bg-accent-tint/60 transition-colors"
          >
            Ficha oficial Invierte.pe SSI ↗
          </a>
        </div>

        <CitableActions
          envelope={syntheticEnvelope}
          permalinkPath={`/cui/${cui}`}
          year={DEFAULT_YEAR}
          scopeSlug="obras"
          by="proyecto"
          cliCommand={`npx amigable project get ${cui} --year ${DEFAULT_YEAR}`}
        />

        <CitationBox
          citation={env.provenance.citation}
          permalink={`https://amigable.crafter.ing/cui/${cui}`}
        />
      </section>
    </main>
  );
}

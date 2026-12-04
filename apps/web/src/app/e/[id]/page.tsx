import { FreshnessBadge } from "@/components/FreshnessBadge";
import { EntityFichaClient } from "@/components/ficha/EntityFichaClient";
import type { BudgetEnvelope } from "@/components/workbench/types";
import { CUELLO_COPY, displayName, kindLabel } from "@/lib/display";
import {
  type SummaryLike,
  fmtFechaCorte,
  fmtMilMillones,
  fmtPct,
} from "@/lib/format";
import { resolveEntityParam } from "@/lib/server/catalog";
import {
  findCierrePeerContext,
  getEntityBudget,
  getLiveSnapshot,
  getSupportedYearsDesc,
} from "@/lib/server/data";
import { DEFAULT_YEAR } from "@amigable/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";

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
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const resolved = resolveEntityParam(id);
  if (resolved.kind === "not_found") {
    return { title: "Entidad no encontrada", robots: { index: false } };
  }
  if (resolved.kind === "ambiguous") {
    return {
      title: `Desambiguación: ${resolved.query}`,
      robots: { index: false },
    };
  }
  const canonicalId =
    resolved.kind === "redirect" ? resolved.id : resolved.entity.id;
  const name =
    resolved.kind === "ok" ? displayName(resolved.entity.nombre) : canonicalId;

  const canonicalPath = `/e/${encodeURIComponent(canonicalId)}`;
  const fullUrl = `https://amigable.crafter.ing${canonicalPath}`;
  const data = await getEntityBudget(canonicalId, DEFAULT_YEAR, "todo");
  if (data.state === "live" || data.state === "snapshot") {
    const s = data.env.summary;
    const avance = fmtPct(s?.avance_pct);
    const saldo = fmtMilMillones(s?.fases.saldo_por_devengar, { long: true });
    const cuello = s?.cuello ? (CUELLO_COPY[s.cuello] ?? s.cuello) : null;
    const title = `${name} gastó ${avance} de su presupuesto ${DEFAULT_YEAR}`;
    const description = `Le quedan ${saldo} por gastar al corte SIAF del ${fmtFechaCorte(data.env.provenance.as_of)}.${cuello ? ` Se traba en: ${cuello}.` : ""} Fuente: MEF Consulta Amigable.`;
    return {
      title,
      description,
      alternates: { canonical: canonicalPath },
      openGraph: {
        title: `${title} · amigable`,
        description,
        url: fullUrl,
        siteName: "amigable · Crafter Research",
        locale: "es_PE",
        type: "website",
      },
      twitter: {
        card: "summary_large_image",
        title: `${title} · amigable`,
        description,
      },
    };
  }
  const fallbackTitle = `${name} · Ficha fiscal`;
  return {
    title: fallbackTitle,
    robots: { index: false },
    alternates: { canonical: canonicalPath },
    openGraph: {
      title: `${fallbackTitle} · amigable`,
      url: fullUrl,
      siteName: "amigable · Crafter Research",
      locale: "es_PE",
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: `${fallbackTitle} · amigable`,
    },
  };
}

export default async function EntityPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const resolved = resolveEntityParam(id);

  if (resolved.kind === "not_found") notFound();
  if (resolved.kind === "redirect") {
    permanentRedirect(`/e/${encodeURIComponent(resolved.id)}`);
  }

  if (resolved.kind === "ambiguous") {
    return (
      <main className="mx-auto max-w-[840px] px-5 sm:px-6 py-14 space-y-6">
        <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-brass-ink">
          Desambiguación territorial
        </div>
        <h1 className="text-[30px] sm:text-[42px] leading-[1.1] font-semibold tracking-[-0.035em] text-ink">
          &ldquo;{resolved.query}&rdquo; puede referirse a varias entidades
        </h1>
        <p className="text-[15px] text-ink-2">
          En Consulta Amigable del MEF, un nombre territorial puede ser el
          Gobierno Regional, la Municipalidad Provincial, el agregado municipal
          o todo el gasto ejecutado en ese departamento. Elige la entidad
          exacta:
        </p>
        <div className="rounded-card border border-rule bg-paper-card shadow-card divide-y divide-rule">
          {resolved.candidates.map((c) => (
            <Link
              key={c.id}
              href={`/e/${encodeURIComponent(c.id)}`}
              className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-paper-well/60 transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[15px] font-medium text-ink">
                  {displayName(c.nombre)}
                </div>
                <div className="text-xs text-ink-3">
                  {kindLabel(c.kind)}
                  {c.departamento ? ` · ${displayName(c.departamento)}` : ""}
                  {c.ruc ? ` · RUC ${c.ruc}` : ""}
                </div>
              </div>
              <span className="font-mono text-xs text-accent shrink-0">
                {c.id} →
              </span>
            </Link>
          ))}
        </div>
      </main>
    );
  }

  const entity = resolved.entity;
  const result = await getEntityBudget(entity.id, DEFAULT_YEAR, "todo");
  const snap = getLiveSnapshot();
  const natSummary = (snap.national_diario as { summary: SummaryLike }).summary;
  const peerCtx = findCierrePeerContext(entity.id);
  const years = getSupportedYearsDesc();

  const prettyName = displayName(entity.nombre);
  const initialEnv =
    result.state === "live" || result.state === "snapshot"
      ? (result.env as unknown as BudgetEnvelope)
      : null;

  return (
    <main className="mx-auto max-w-[1220px] px-5 sm:px-6 py-10 sm:py-14 space-y-8">
      {/* Breadcrumb */}
      <nav
        aria-label="Ruta"
        className="flex flex-wrap items-center gap-2 font-mono text-xs text-ink-3"
      >
        <Link href="/" className="hover:text-ink transition-colors">
          amigable
        </Link>
        <span>/</span>
        <Link href="/cierre-2026" className="hover:text-ink transition-colors">
          Cierre {DEFAULT_YEAR}
        </Link>
        {peerCtx && (
          <>
            <span>/</span>
            <span>{peerCtx.groupLabel}</span>
          </>
        )}
        <span>/</span>
        <span className="text-ink">{entity.id}</span>
      </nav>

      {/* Entity Header */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-ink-3">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-paper-well text-ink-2">
            {kindLabel(entity.kind)}
          </span>
          {entity.departamento && (
            <span>· {displayName(entity.departamento)}</span>
          )}
          <span>· {entity.id}</span>
        </div>

        <h1 className="text-[32px] sm:text-[46px] leading-[1.08] font-semibold tracking-[-0.04em] text-ink">
          {prettyName}
        </h1>

        {prettyName.toUpperCase() !== entity.nombre.toUpperCase() && (
          <p className="text-[13px] text-ink-3">
            Nombre oficial en MEF: {entity.nombre}
          </p>
        )}

        <FreshnessBadge
          asOf={initialEnv?.provenance.as_of ?? snap.as_of_diario}
          origin={result.state === "live" ? "live" : "snapshot"}
          portalUrl={initialEnv?.provenance.portal_url}
        />
      </header>

      <EntityFichaClient
        entityId={entity.id}
        entityName={prettyName}
        ruc={entity.ruc ?? null}
        year={DEFAULT_YEAR}
        maxYear={DEFAULT_YEAR}
        years={years}
        initialEnvelope={initialEnv}
        initialState={result.state}
        initialError={
          result.state === "unavailable" ? result.reason : undefined
        }
        nationalAvancePct={natSummary.avance_pct ?? 80.7}
        nationalAsOf={snap.as_of_diario}
        peerRankText={
          peerCtx
            ? `Puesto #${peerCtx.rank} de ${peerCtx.total} en ${peerCtx.groupLabel} por saldo sin gastar`
            : null
        }
      />

      {/* Compare with peers */}
      {peerCtx && peerCtx.peers.length > 0 && (
        <section className="space-y-3 pt-2">
          <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
            Compara con pares del mismo grupo
          </div>
          <div className="flex flex-wrap gap-2">
            {peerCtx.peers.map((p) => (
              <Link
                key={p.id}
                href={`/e/${encodeURIComponent(p.id)}`}
                className="inline-flex items-center gap-2 rounded-control border border-rule bg-paper-card px-3.5 py-2 text-xs text-ink hover:border-accent hover:text-accent transition-colors"
              >
                <span className="font-medium">{displayName(p.nombre)}</span>
                <span className="font-mono text-ink-3">
                  {fmtPct(p.avance_pct)}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

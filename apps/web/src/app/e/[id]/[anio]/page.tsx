import { FreshnessBadge } from "@/components/FreshnessBadge";
import { EntityFichaClient } from "@/components/ficha/EntityFichaClient";
import type { BudgetEnvelope } from "@/components/workbench/types";
import { displayName, kindLabel } from "@/lib/display";
import {
  type SummaryLike,
  fmtFechaCorte,
  fmtMilMillones,
  fmtPct,
} from "@/lib/format";
import { resolveEntityParam } from "@/lib/server/catalog";
import {
  getEntityBudget,
  getLiveSnapshot,
  getSupportedYearsDesc,
} from "@/lib/server/data";
import {
  DEFAULT_YEAR,
  MAX_SUPPORTED_YEAR,
  MIN_SUPPORTED_YEAR,
} from "@amigable/core";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";

export const revalidate = 604800; // Historical years: 7 days ISR
export const dynamicParams = true;
export const preferredRegion = ["gru1"];
export const maxDuration = 30;

export function generateStaticParams() {
  return [];
}

function parseYearSegment(raw: string): number | null {
  if (!/^\d{4}$/.test(raw)) return null;
  const y = Number(raw);
  if (y < MIN_SUPPORTED_YEAR || y > MAX_SUPPORTED_YEAR) return null;
  return y;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; anio: string }>;
}): Promise<Metadata> {
  const { id, anio } = await params;
  const year = parseYearSegment(anio);
  const resolved = resolveEntityParam(id);
  if (!year || resolved.kind !== "ok") {
    return { title: "Ficha fiscal no encontrada", robots: { index: false } };
  }
  const name = displayName(resolved.entity.nombre);
  const canonicalPath = `/e/${encodeURIComponent(resolved.entity.id)}/${year}`;
  const fullUrl = `https://amigable.crafter.ing${canonicalPath}`;
  const res = await getEntityBudget(resolved.entity.id, year, "todo");
  if (res.state === "live" || res.state === "snapshot") {
    const s = res.env.summary;
    const title = `${name} gastó ${fmtPct(s?.avance_pct)} en ${year}`;
    const description = `Saldo sin gastar en ${year}: ${fmtMilMillones(s?.fases.saldo_por_devengar, { long: true })} (corte ${fmtFechaCorte(res.env.provenance.as_of)}). Fuente: MEF Consulta Amigable.`;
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
  return { title: `${name} (${year})`, robots: { index: false } };
}

export default async function EntityYearPage({
  params,
}: {
  params: Promise<{ id: string; anio: string }>;
}) {
  const { id, anio } = await params;
  const year = parseYearSegment(anio);
  if (!year) notFound();

  const resolved = resolveEntityParam(id);
  if (resolved.kind === "not_found" || resolved.kind === "ambiguous")
    notFound();
  if (resolved.kind === "redirect") {
    permanentRedirect(
      year === DEFAULT_YEAR
        ? `/e/${encodeURIComponent(resolved.id)}`
        : `/e/${encodeURIComponent(resolved.id)}/${year}`,
    );
  }
  if (year === DEFAULT_YEAR) {
    permanentRedirect(`/e/${encodeURIComponent(resolved.entity.id)}`);
  }

  const entity = resolved.entity;
  const result = await getEntityBudget(entity.id, year, "todo");
  const snap = getLiveSnapshot();
  const natSummary = (snap.national_diario as { summary: SummaryLike }).summary;
  const years = getSupportedYearsDesc();
  const prettyName = displayName(entity.nombre);
  const initialEnv =
    result.state === "live" || result.state === "snapshot"
      ? (result.env as unknown as BudgetEnvelope)
      : null;

  return (
    <main className="mx-auto max-w-[1220px] px-5 sm:px-6 py-10 sm:py-14 space-y-8">
      <nav
        aria-label="Ruta"
        className="flex flex-wrap items-center gap-2 font-mono text-xs text-ink-3"
      >
        <Link href="/" className="hover:text-ink transition-colors">
          amigable
        </Link>
        <span>/</span>
        <Link
          href={`/e/${encodeURIComponent(entity.id)}`}
          className="hover:text-ink transition-colors"
        >
          {entity.id}
        </Link>
        <span>/</span>
        <span className="text-ink">{year}</span>
      </nav>

      <header className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-ink-3">
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-paper-well text-ink-2">
            {kindLabel(entity.kind)}
          </span>
          <span>· Año fiscal {year}</span>
          <span>· {entity.id}</span>
        </div>

        <h1 className="text-[32px] sm:text-[46px] leading-[1.08] font-semibold tracking-[-0.04em] text-ink">
          {prettyName} ({year})
        </h1>

        <FreshnessBadge
          asOf={initialEnv?.provenance.as_of ?? `${year}-12-31`}
          origin="live"
          portalUrl={initialEnv?.provenance.portal_url}
        />
      </header>

      <EntityFichaClient
        entityId={entity.id}
        entityName={prettyName}
        ruc={entity.ruc ?? null}
        year={year}
        maxYear={DEFAULT_YEAR}
        years={years}
        initialEnvelope={initialEnv}
        initialState={result.state}
        initialError={
          result.state === "unavailable" ? result.reason : undefined
        }
        nationalAvancePct={natSummary.avance_pct ?? 80.7}
        nationalAsOf={snap.as_of_diario}
        peerRankText={null}
      />
    </main>
  );
}

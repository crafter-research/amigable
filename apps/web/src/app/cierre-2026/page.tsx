import { CierreTable } from "@/components/CierreTable";
import { FreshnessBadge } from "@/components/FreshnessBadge";
import {
  type SummaryLike,
  cierreMetrics,
  diasRestantes,
  fmtFechaCorte,
  fmtMilMillones,
} from "@/lib/format";
import { getCierreDataset, getLiveSnapshot } from "@/lib/server/data";
import type { Metadata } from "next";
import Link from "next/link";

export const revalidate = 3600;

export function generateMetadata(): Metadata {
  const cierre = getCierreDataset();
  const snap = getLiveSnapshot();
  const nat = snap.national_diario as { summary: SummaryLike };
  const dias = diasRestantes(cierre.as_of);
  const saldo = fmtMilMillones(nat.summary.fases.saldo_por_devengar, {
    long: true,
  });
  const title = `Cierre ${cierre.year}: quién deja más plata sin gastar`;
  const description = `${saldo} siguen sin gastar${dias ? ` a ${dias} días del cierre` : ""}. Ranking verificable de sectores, 26 gobiernos regionales, municipalidades y obras con brecha F12-B al corte SIAF del ${fmtFechaCorte(cierre.as_of)}.`;
  return {
    title,
    description,
    alternates: { canonical: "/cierre-2026" },
    openGraph: {
      title: `${title} · amigable`,
      description,
      url: "https://amigable.crafter.ing/cierre-2026",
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

export default function Cierre2026Page() {
  const cierre = getCierreDataset();
  const snap = getLiveSnapshot();
  const nat = snap.national_diario as {
    summary: SummaryLike;
    provenance: { portal_url: string };
  };
  const summary = nat.summary;
  const dias = diasRestantes(cierre.as_of);
  const ritmo = cierreMetrics(summary, cierre.as_of);
  const nationalAvance = summary.avance_pct ?? 80.7;

  return (
    <main className="mx-auto max-w-[1220px] px-5 sm:px-6 py-10 sm:py-14 space-y-8">
      <div className="space-y-4">
        <div className="flex items-center gap-2 font-mono text-xs text-ink-3">
          <Link href="/" className="hover:text-ink transition-colors">
            amigable
          </Link>
          <span>/</span>
          <span className="text-ink">Cierre {cierre.year}</span>
        </div>

        <FreshnessBadge
          asOf={cierre.as_of}
          origin="snapshot"
          portalUrl={nat.provenance.portal_url}
        />

        <h1 className="text-[32px] sm:text-[48px] leading-[1.08] font-semibold tracking-[-0.04em] text-ink max-w-3xl">
          Cierre {cierre.year}: ¿quién deja más plata sin gastar?
        </h1>

        <p className="text-[16px] leading-[1.6] text-ink-2 max-w-2xl">
          Ranking completo de sectores nacionales, los 26 gobiernos regionales,
          las {cierre.municipalidades.length} municipalidades con mayor saldo
          pendiente y las {cierre.top_brecha_obras.length} obras con mayor
          brecha entre pago financiero y avance físico F12-B.
        </p>
      </div>

      {/* 3 Headline Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-card border border-rule bg-paper-card shadow-card p-5">
          <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
            Sin gastar en todo el Estado
          </div>
          <div className="mt-2 text-[32px] font-semibold tracking-[-0.03em] text-brass-ink tabular-nums">
            {fmtMilMillones(summary.fases.saldo_por_devengar)}
          </div>
          <div className="mt-1 text-xs text-ink-3">
            de {fmtMilMillones(summary.pim)} presupuestados (
            {summary.avance_pct}% ejecutado)
          </div>
        </div>

        <div className="rounded-card border border-rule bg-paper-card shadow-card p-5">
          <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
            Días para el 31 dic
          </div>
          <div className="mt-2 text-[32px] font-semibold tracking-[-0.03em] text-ink tabular-nums">
            {dias !== null ? `${dias} días` : "Cerrado"}
          </div>
          <div className="mt-1 text-xs text-ink-3">
            Corte SIAF del {fmtFechaCorte(cierre.as_of)}
          </div>
        </div>

        <div className="rounded-card border border-rule bg-paper-card shadow-card p-5">
          <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
            Ritmo diario para llegar al 100%
          </div>
          <div className="mt-2 text-[32px] font-semibold tracking-[-0.03em] text-accent tabular-nums">
            {ritmo ? `${ritmo.ritmoNecesarioStr}/día` : "-"}
          </div>
          <div className="mt-1 text-xs text-ink-3">
            {ritmo
              ? `${ritmo.multiplicador}x el promedio del año (${ritmo.ritmoAnualStr}/día)`
              : "Año cerrado"}
          </div>
        </div>
      </div>

      {/* Full sortable/filterable ranking */}
      <CierreTable cierre={cierre} nationalAvancePct={nationalAvance} />

      {/* Methodological footer note */}
      <div className="rounded-control border border-rule bg-paper-well/60 p-4 text-[13px] leading-relaxed text-ink-2">
        Ordenar por % de avance favorece a entidades con presupuestos chicos.
        Las municipalidades listadas corresponden a las{" "}
        {cierre.municipalidades.length} con mayor saldo absoluto sin gastar
        sobre el universo de {cierre.totals.municipalidades_total_count}{" "}
        municipalidades. Saldo = PIM menos devengado. Todas las cifras comparten
        el mismo corte SIAF ({fmtFechaCorte(cierre.as_of)}).{" "}
        <Link
          href="/metodologia"
          className="text-accent underline underline-offset-4"
        >
          Leer metodología →
        </Link>
      </div>
    </main>
  );
}

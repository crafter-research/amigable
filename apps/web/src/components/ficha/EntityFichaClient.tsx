"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CitableActions } from "@/components/CitableActions";
import { CitationBox } from "@/components/CitationBox";
import { PipelineBar } from "@/components/PipelineBar";
import type { BudgetEnvelope, BudgetRow } from "@/components/workbench/types";
import { CUELLO_COPY, scopeToSlug, slugToScope } from "@/lib/display";
import {
  cierreMetrics,
  diasRestantes,
  fmtExacto,
  fmtFechaCorte,
  fmtMilMillones,
  fmtMillonesCelda,
  fmtPct,
  fmtPp,
} from "@/lib/format";

type BreakdownTab = "generica" | "categoria" | "proyecto";

export function EntityFichaClient({
  entityId,
  entityName,
  ruc,
  year,
  maxYear,
  years,
  initialEnvelope,
  initialState,
  initialError,
  nationalAvancePct,
  nationalAsOf,
  peerRankText,
}: {
  entityId: string;
  entityName: string;
  ruc: string | null;
  year: number;
  maxYear: number;
  years: number[];
  initialEnvelope: BudgetEnvelope | null;
  initialState: "live" | "snapshot" | "empty" | "unavailable";
  initialError?: string;
  nationalAvancePct: number;
  nationalAsOf: string;
  peerRankText: string | null;
}) {
  const router = useRouter();
  const [scope, setScope] = useState<"todo" | "actividades" | "proyectos">(
    "todo",
  );
  const [byTab, setByTab] = useState<BreakdownTab>("generica");
  const [envelope, setEnvelope] = useState<BudgetEnvelope | null>(
    initialEnvelope,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [exactMode, setExactMode] = useState(false);
  const [rucCopied, setRucCopied] = useState(false);

  // Sync `?tipo=` query param on client without disqualifying SSR ISR
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const s = slugToScope(sp.get("tipo"));
    if (s !== "todo") {
      setScope(s);
      void fetchSlice(s, "generica");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchSlice = async (
    nextScope: "todo" | "actividades" | "proyectos",
    nextBy: BreakdownTab,
  ) => {
    if (nextScope === "todo" && nextBy === "generica" && initialEnvelope) {
      setEnvelope(initialEnvelope);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const effectiveScope = nextBy === "proyecto" ? "proyectos" : nextScope;
      const sort = nextBy === "proyecto" ? "-saldo" : "-pim";
      const qs = new URLSearchParams({
        entity: entityId,
        year: String(year),
        scope: effectiveScope,
        by: nextBy,
        sort,
        top: "25",
      });
      const res = await fetch(`/api/budget?${qs.toString()}`);
      const json = await res.json();
      if (!res.ok || json.ok === false) {
        setError(
          json?.error?.message ??
            "No se pudo consultar MEF Consulta Amigable en este momento.",
        );
        setEnvelope(null);
      } else {
        setEnvelope(json as BudgetEnvelope);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error de red");
      setEnvelope(null);
    } finally {
      setLoading(false);
    }
  };

  const handleScopeChange = (next: "todo" | "actividades" | "proyectos") => {
    setScope(next);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      const slug = scopeToSlug(next);
      if (slug === "todo") url.searchParams.delete("tipo");
      else url.searchParams.set("tipo", slug);
      window.history.replaceState(null, "", url.toString());
    }
    void fetchSlice(next, byTab);
  };

  const handleByChange = (next: BreakdownTab) => {
    setByTab(next);
    void fetchSlice(scope, next);
  };

  const copyRuc = async () => {
    if (!ruc) return;
    try {
      await navigator.clipboard.writeText(ruc);
      setRucCopied(true);
      setTimeout(() => setRucCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const summary = envelope?.summary ?? null;
  const asOf = envelope?.provenance.as_of ?? nationalAsOf;
  const dias = year === maxYear ? diasRestantes(asOf) : null;
  const ritmo = year === maxYear ? cierreMetrics(summary, asOf) : null;
  const sameCutoff = envelope?.provenance.as_of === nationalAsOf && year === maxYear;
  const deltaVsNacional =
    sameCutoff && summary?.avance_pct !== null && summary?.avance_pct !== undefined
      ? summary.avance_pct - nationalAvancePct
      : null;
  const lagging =
    deltaVsNacional !== null && deltaVsNacional < -10;

  const permalinkPath =
    year === maxYear
      ? `/e/${encodeURIComponent(entityId)}`
      : `/e/${encodeURIComponent(entityId)}/${year}`;
  const cliCommand = `npx amigable budget get --entity ${entityId} --year ${year} --by ${byTab}${
    scope !== "todo" ? ` --scope ${scope}` : ""
  }`;

  const cuelloMonto =
    summary?.cuello && summary.fases
      ? (summary.fases as unknown as Record<string, string | null>)[
          summary.cuello
        ]
      : null;

  return (
    <div className="space-y-6">
      {/* Controls strip: RUC pill + Year selector + Scope tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {ruc && (
            <button
              type="button"
              onClick={copyRuc}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-rule-strong bg-paper-card font-mono text-xs text-ink-2 hover:text-accent hover:border-accent transition-colors cursor-pointer"
            >
              <span>RUC {ruc}</span>
              <span className="text-[11px] text-accent">
                {rucCopied ? "Copiado ✓" : "Copiar"}
              </span>
            </button>
          )}
          {scope !== "todo" && (
            <span className="inline-flex items-center h-8 px-3 rounded-full bg-brass-tint text-xs font-medium text-brass-ink">
              Vista: {scope === "actividades" ? "Actividades" : "Obras"} · no
              incluida en la imagen OG
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Año fiscal"
            value={year}
            onChange={(e) => {
              const nextY = Number(e.target.value);
              router.push(
                nextY === maxYear
                  ? `/e/${encodeURIComponent(entityId)}`
                  : `/e/${encodeURIComponent(entityId)}/${nextY}`,
              );
            }}
            className="h-9 px-3 rounded-control border border-rule-strong bg-paper-card text-xs font-medium text-ink"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                Año {y}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Tipo de gasto"
            className="inline-flex items-center rounded-control bg-paper-well p-1"
          >
            {(
              [
                ["todo", "Todo"],
                ["actividades", "Actividades"],
                ["proyectos", "Obras"],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={scope === val}
                onClick={() => handleScopeChange(val)}
                className={`px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all cursor-pointer ${
                  scope === val
                    ? "bg-paper-card text-ink shadow-card"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Snapshot fallback banner */}
      {initialState === "snapshot" && scope === "todo" && byTab === "generica" && (
        <div className="rounded-control border border-rule bg-paper-well/60 px-4 py-2.5 text-xs text-ink-2">
          Mostramos el último corte guardado ({fmtFechaCorte(asOf)}). La
          consulta directa al MEF no respondió en este intento.
        </div>
      )}

      {/* Degraded / Empty / Error state */}
      {!loading && !envelope && (
        <div className="rounded-card border border-danger/30 bg-paper-card shadow-card p-6 space-y-3">
          <h2 className="text-lg font-semibold text-ink">
            {initialState === "empty"
              ? `${entityName} no registra presupuesto en ${year}.`
              : "No pudimos consultar el MEF ahora mismo."}
          </h2>
          <p className="text-sm text-ink-2">
            {error ||
              "Preferimos no mostrar cifras antes que mezclar cortes o inventar valores."}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void fetchSlice(scope, byTab)}
              className="h-9 px-4 rounded-control bg-accent text-white text-xs font-medium hover:bg-accent-strong cursor-pointer"
            >
              Reintentar
            </button>
            <Link
              href="/cierre-2026"
              className="h-9 px-4 inline-flex items-center rounded-control border border-rule-strong text-xs font-medium text-ink hover:bg-paper-well"
            >
              Ver ranking Cierre {maxYear}
            </Link>
          </div>
        </div>
      )}

      {/* Main data card */}
      {(loading || envelope) && (
        <div className="rounded-card border border-rule bg-paper-card shadow-card p-5 sm:p-7 space-y-6">
          {loading ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-14 w-48 rounded bg-paper-well" />
              <div className="h-4 w-full rounded bg-paper-well" />
              <div className="h-40 w-full rounded bg-paper-well" />
            </div>
          ) : (
            summary &&
            envelope && (
              <>
                {/* 3 Big Stats */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 md:divide-x md:divide-rule">
                  <div className="space-y-1">
                    <div
                      className={`text-[48px] sm:text-[64px] leading-none font-semibold tracking-[-0.04em] tabular-nums ${
                        lagging ? "text-brass-ink" : "text-accent"
                      }`}
                    >
                      {fmtPct(summary.avance_pct)}
                    </div>
                    <div className="text-sm text-ink-2">
                      gastado al {fmtFechaCorte(asOf, year !== maxYear)}
                    </div>
                    <div className="text-xs text-ink-3">
                      {fmtMilMillones(summary.devengado)} de{" "}
                      {fmtMilMillones(summary.pim)} (devengado / PIM)
                    </div>
                  </div>

                  <div className="space-y-1 md:pl-6">
                    <div className="text-[36px] sm:text-[48px] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">
                      {fmtMilMillones(summary.fases.saldo_por_devengar)}
                    </div>
                    <div className="text-sm text-ink-2">
                      {year === maxYear && dias !== null
                        ? `por gastar · a ${dias} días del cierre`
                        : `quedó sin gastar en ${year}`}
                    </div>
                    <div className="text-xs text-ink-3">
                      Certificado: {fmtPct(summary.pct_certificado)} ·
                      Comprometido: {fmtPct(summary.pct_comprometido)}
                    </div>
                  </div>

                  {deltaVsNacional !== null ? (
                    <div className="space-y-1 md:pl-6">
                      <div
                        className={`text-[32px] sm:text-[40px] leading-none font-semibold tracking-[-0.03em] tabular-nums ${
                          deltaVsNacional < 0 ? "text-brass-ink" : "text-accent"
                        }`}
                      >
                        {fmtPp(deltaVsNacional)}
                      </div>
                      <div className="text-sm text-ink-2">
                        vs promedio nacional ({fmtPct(nationalAvancePct)})
                      </div>
                      {peerRankText && (
                        <div className="text-xs text-ink-3">{peerRankText}</div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1 md:pl-6">
                      <div className="text-[32px] sm:text-[40px] leading-none font-semibold tracking-[-0.03em] text-ink tabular-nums">
                        {fmtMilMillones(summary.girado)}
                      </div>
                      <div className="text-sm text-ink-2">girado (pagado)</div>
                      <div className="text-xs text-ink-3">
                        PIA inicial: {fmtMilMillones(summary.pia)}
                      </div>
                    </div>
                  )}
                </div>

                {/* 6-segment SIAF pipeline bar */}
                <PipelineBar summary={summary} />

                {/* Bottleneck + Required pace callouts */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {summary.cuello && cuelloMonto && (
                    <div className="rounded-control bg-brass-tint px-4 py-3 text-[13px] text-ink">
                      <span className="font-semibold text-brass-ink">
                        Dónde se traba:{" "}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {fmtMilMillones(cuelloMonto, { long: true })}
                      </span>{" "}
                      {CUELLO_COPY[summary.cuello] ?? summary.cuello}.
                    </div>
                  )}
                  {ritmo && (
                    <div className="rounded-control bg-paper-well px-4 py-3 text-[13px] text-ink-2">
                      Para cerrar al 100% tendría que gastar{" "}
                      <span className="font-semibold text-ink tabular-nums">
                        {ritmo.ritmoNecesarioStr} al día
                      </span>{" "}
                      ({ritmo.multiplicador}x su ritmo promedio de{" "}
                      {ritmo.ritmoAnualStr}/día).
                    </div>
                  )}
                </div>

                {/* Citable actions bar */}
                <CitableActions
                  envelope={envelope}
                  permalinkPath={permalinkPath}
                  year={year}
                  scopeSlug={scopeToSlug(scope)}
                  by={byTab}
                  ruc={ruc}
                  cliCommand={cliCommand}
                />

                {/* Breakdown tabs + table */}
                <div className="space-y-4 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-control bg-paper-well p-1">
                      {(
                        [
                          ["generica", "Por genérica"],
                          ["categoria", "Por programa"],
                          ["proyecto", "Obras (CUI)"],
                        ] as Array<[BreakdownTab, string]>
                      ).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => handleByChange(k)}
                          className={`px-3 py-1.5 rounded-[7px] text-xs font-medium transition-all cursor-pointer ${
                            byTab === k
                              ? "bg-paper-card text-ink shadow-card"
                              : "text-ink-2 hover:text-ink"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="inline-flex items-center rounded-control bg-paper-well p-1">
                      <button
                        type="button"
                        onClick={() => setExactMode(false)}
                        className={`px-2.5 py-1 rounded-[7px] text-xs font-medium cursor-pointer ${
                          !exactMode
                            ? "bg-paper-card text-ink shadow-card"
                            : "text-ink-2"
                        }`}
                      >
                        Millones
                      </button>
                      <button
                        type="button"
                        onClick={() => setExactMode(true)}
                        className={`px-2.5 py-1 rounded-[7px] text-xs font-medium cursor-pointer ${
                          exactMode
                            ? "bg-paper-card text-ink shadow-card"
                            : "text-ink-2"
                        }`}
                      >
                        Exacto
                      </button>
                    </div>
                  </div>

                  {/* Desktop breakdown table */}
                  <div className="hidden sm:block overflow-x-auto rounded-control border border-rule">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-rule bg-paper-well/50 text-[11px] font-mono uppercase tracking-[0.06em] text-ink-3">
                          <th className="py-2.5 pl-4 pr-2">
                            {byTab === "proyecto" ? "Obra (CUI)" : "Concepto"}
                          </th>
                          <th className="py-2.5 px-3 text-right">
                            PIM {exactMode ? "(S/)" : "(S/ M)"}
                          </th>
                          <th className="py-2.5 px-3 text-right">
                            Gastado {exactMode ? "(S/)" : "(S/ M)"}
                          </th>
                          <th className="py-2.5 px-3 text-right">Avance</th>
                          <th className="py-2.5 pl-3 pr-4 text-right">
                            Por gastar {exactMode ? "(S/)" : "(S/ M)"}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-rule text-[13.5px]">
                        {envelope.rows.map((r: BudgetRow) => {
                          const rowLag =
                            r.avance_pct !== null &&
                            summary.avance_pct !== null &&
                            r.avance_pct < summary.avance_pct - 10;
                          const pct = Math.min(
                            100,
                            Math.max(0, r.avance_pct ?? 0),
                          );
                          return (
                            <tr
                              key={r.code}
                              className="hover:bg-paper-well/40 transition-colors"
                            >
                              <td className="py-2.5 pl-4 pr-2 max-w-[360px]">
                                {byTab === "proyecto" && /^\d{6,8}$/.test(r.code) ? (
                                  <Link
                                    href={`/cui/${r.code}`}
                                    className="font-medium text-ink hover:text-accent transition-colors block truncate"
                                  >
                                    <span className="font-mono text-xs text-accent mr-1.5">
                                      {r.code}
                                    </span>
                                    {r.label}
                                  </Link>
                                ) : (
                                  <div className="truncate font-medium text-ink">
                                    <span className="font-mono text-xs text-ink-3 mr-1.5">
                                      {r.alias ?? r.code}
                                    </span>
                                    {r.label}
                                  </div>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-ink-2">
                                {exactMode
                                  ? fmtExacto(r.pim)
                                  : fmtMillonesCelda(r.pim)}
                              </td>
                              <td className="py-2.5 px-3 text-right tabular-nums text-ink-2">
                                {exactMode
                                  ? fmtExacto(r.devengado)
                                  : fmtMillonesCelda(r.devengado)}
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <div className="w-12 h-1.5 rounded-full bg-paper-well overflow-hidden">
                                    <div
                                      className={`h-full rounded-full ${
                                        rowLag ? "bg-brass" : "bg-accent"
                                      }`}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span
                                    className={`text-xs font-semibold tabular-nums w-12 text-right ${
                                      rowLag ? "text-brass-ink" : "text-ink"
                                    }`}
                                  >
                                    {fmtPct(r.avance_pct)}
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 pl-3 pr-4 text-right font-semibold tabular-nums text-ink">
                                {exactMode
                                  ? fmtExacto(r.fases.saldo_por_devengar)
                                  : fmtMillonesCelda(r.fases.saldo_por_devengar)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile stacked list */}
                  <div className="sm:hidden divide-y divide-rule rounded-control border border-rule">
                    {envelope.rows.map((r: BudgetRow) => (
                      <div key={r.code} className="p-3 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          {byTab === "proyecto" && /^\d{6,8}$/.test(r.code) ? (
                            <Link
                              href={`/cui/${r.code}`}
                              className="text-[13px] font-medium text-accent underline underline-offset-2"
                            >
                              {r.code} · {r.label}
                            </Link>
                          ) : (
                            <div className="text-[13px] font-medium text-ink">
                              {r.alias ?? r.code} · {r.label}
                            </div>
                          )}
                          <span className="text-xs font-semibold tabular-nums text-ink shrink-0">
                            {fmtPct(r.avance_pct)}
                          </span>
                        </div>
                        <div className="text-xs text-ink-3 tabular-nums break-words">
                          PIM{" "}
                          {exactMode ? fmtExacto(r.pim) : fmtMilMillones(r.pim)} ·
                          Por gastar{" "}
                          <span className="text-ink font-medium">
                            {exactMode
                              ? fmtExacto(r.fases.saldo_por_devengar)
                              : fmtMilMillones(r.fases.saldo_por_devengar)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Citation + provenance */}
                <CitationBox
                  citation={
                    envelope.provenance.citation ??
                    `MEF Consulta Amigable (SIAF), corte ${envelope.provenance.as_of}.`
                  }
                  permalink={`https://amigable.crafter.ing${permalinkPath}`}
                />
              </>
            )
          )}
        </div>
      )}
    </div>
  );
}

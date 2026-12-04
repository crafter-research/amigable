"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { displayName, sentenceCaseObra } from "@/lib/display";
import { downloadBlob, toCierreCsv } from "@/lib/export";
import { fmtFechaCorte, fmtMilMillones, fmtPct } from "@/lib/format";
import type { CierreDataset } from "@/lib/server/data";

type BoardTab = "ministerios" | "gores" | "municipalidades" | "obras";
type BoardSort = "saldo" | "avance";

export function CierreBoard({
  cierre,
  nationalAvancePct,
}: {
  cierre: CierreDataset;
  nationalAvancePct: number;
}) {
  const [tab, setTab] = useState<BoardTab>("ministerios");
  const [sortBy, setSortBy] = useState<BoardSort>("saldo");

  const entityRows = useMemo(() => {
    if (tab === "obras") return [];
    const base =
      tab === "ministerios"
        ? cierre.ministerios
        : tab === "gores"
          ? cierre.gores
          : cierre.municipalidades;
    const copy = [...base];
    if (sortBy === "avance") {
      copy.sort((a, b) => (a.avance_pct ?? 999) - (b.avance_pct ?? 999));
    } else {
      copy.sort((a, b) => Number(b.saldo) - Number(a.saldo));
    }
    return copy;
  }, [cierre, tab, sortBy]);

  const hookSentence = useMemo(() => {
    if (tab === "obras") {
      const top = cierre.top_brecha_obras[0];
      if (!top) return "Obras activas con brecha entre avance financiero y avance físico F12-B.";
      return `Mayor brecha detectada: "${sentenceCaseObra(top.nombre).slice(0, 72)}..." lleva ${top.avance_financiero_acum_pct.toFixed(1)}% pagado frente a ${top.avance_fisico_pct.toFixed(1)}% de avance físico (+${top.brecha_pp.toFixed(1)} pp).`;
    }
    const sumSaldo = entityRows.reduce((acc, r) => acc + Number(r.saldo), 0);
    const first = entityRows[0];
    if (!first) return "";
    const label =
      tab === "ministerios"
        ? `Los ${cierre.ministerios.length} sectores nacionales`
        : tab === "gores"
          ? `Los ${cierre.gores.length} gobiernos regionales`
          : `Estas ${cierre.municipalidades.length} municipalidades`;
    if (sortBy === "avance") {
      return `${label} suman ${fmtMilMillones(sumSaldo.toFixed(2))} sin gastar. El de menor avance: ${displayName(first.nombre)} (${fmtPct(first.avance_pct)}).`;
    }
    return `${label} suman ${fmtMilMillones(sumSaldo.toFixed(2))} sin gastar. El que más deja: ${displayName(first.nombre)}, con ${fmtMilMillones(first.saldo)}.`;
  }, [cierre, entityRows, sortBy, tab]);

  const handleCsv = () => {
    if (tab === "obras") return;
    const csv = toCierreCsv(
      entityRows.map((r, i) => ({
        rank: i + 1,
        id: r.id,
        nombre: r.nombre,
        ruc: r.ruc,
        departamento: r.departamento,
        pim: r.pim,
        devengado: r.devengado,
        saldo: r.saldo,
        avance_pct: r.avance_pct,
        cuello: r.cuello,
      })),
    );
    downloadBlob(
      csv,
      `amigable_cierre_${cierre.year}_${tab}_${cierre.as_of}.csv`,
      "text/csv;charset=utf-8",
    );
  };

  return (
    <section id="cierre" className="space-y-6">
      <div className="space-y-2.5 max-w-2xl">
        <div className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-brass-ink">
          Cierre {cierre.year}
        </div>
        <h2 className="text-[28px] leading-[1.15] sm:text-[40px] sm:leading-[1.1] font-semibold tracking-[-0.03em] text-ink">
          ¿Quién deja más plata sin gastar?
        </h2>
        <p className="text-[15px] leading-[1.6] text-ink-2">
          Saldo por gastar = PIM menos devengado, al corte SIAF del{" "}
          {fmtFechaCorte(cierre.as_of)}. Toca una fila para abrir su ficha citable
          con enlace permanente y tarjeta lista para compartir.
        </p>
      </div>

      <div className="rounded-card border border-rule bg-paper-card shadow-card overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-rule bg-paper-well/40">
          <div
            role="tablist"
            aria-label="Grupos de cierre fiscal"
            className="flex items-center gap-1 rounded-control bg-paper-well p-1 overflow-x-auto max-w-full"
          >
            {(
              [
                ["ministerios", `Sectores (${cierre.ministerios.length})`],
                ["gores", `Gobiernos regionales (${cierre.gores.length})`],
                [
                  "municipalidades",
                  `Municipalidades (top ${cierre.municipalidades.length})`,
                ],
                ["obras", `Obras con brecha (${cierre.top_brecha_obras.length})`],
              ] as Array<[BoardTab, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={`px-3 py-1.5 rounded-[7px] text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                  tab === key
                    ? "bg-paper-card text-ink shadow-card"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab !== "obras" && (
            <div className="inline-flex items-center rounded-control bg-paper-well p-1">
              <button
                type="button"
                aria-pressed={sortBy === "saldo"}
                onClick={() => setSortBy("saldo")}
                className={`px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all cursor-pointer ${
                  sortBy === "saldo"
                    ? "bg-paper-card text-ink shadow-card"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                Más saldo
              </button>
              <button
                type="button"
                aria-pressed={sortBy === "avance"}
                onClick={() => setSortBy("avance")}
                className={`px-2.5 py-1 rounded-[7px] text-xs font-medium transition-all cursor-pointer ${
                  sortBy === "avance"
                    ? "bg-paper-card text-ink shadow-card"
                    : "text-ink-2 hover:text-ink"
                }`}
              >
                Menor avance
              </button>
            </div>
          )}
        </div>

        {/* Dynamic data-driven hook banner */}
        {hookSentence && (
          <div className="px-4 sm:px-6 py-3 bg-brass-tint/70 border-b border-rule text-[13px] text-ink">
            <span className="font-medium text-brass-ink">Dato del corte: </span>
            {hookSentence}
          </div>
        )}

        {/* Rows */}
        {tab === "obras" ? (
          <div className="divide-y divide-rule">
            {cierre.top_brecha_obras.slice(0, 8).map((w, idx) => (
              <Link
                key={w.cui}
                href={`/cui/${w.cui}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 px-4 sm:px-6 py-3.5 hover:bg-paper-well/60 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="font-mono text-xs text-ink-3 w-5 shrink-0 pt-0.5 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-ink truncate">
                      {sentenceCaseObra(w.nombre)}
                    </div>
                    <div className="text-xs text-ink-3 truncate">
                      <span className="font-mono text-accent">CUI {w.cui}</span>{" "}
                      · {displayName(w.entidad)}
                      {w.departamento ? ` · ${displayName(w.departamento)}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-4 pl-8 sm:pl-0 shrink-0">
                  <div className="text-xs tabular-nums text-ink-2">
                    Pagado{" "}
                    <span className="font-semibold text-accent">
                      {w.avance_financiero_acum_pct.toFixed(0)}%
                    </span>{" "}
                    vs Físico{" "}
                    <span className="font-semibold text-brass-ink">
                      {w.avance_fisico_pct.toFixed(0)}%
                    </span>
                  </div>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-brass-tint font-mono text-xs font-semibold text-brass-ink tabular-nums">
                    +{w.brecha_pp.toFixed(1)} pp
                  </span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="divide-y divide-rule">
            {entityRows.slice(0, 8).map((r, idx) => {
              const lagging =
                r.avance_pct !== null && r.avance_pct < nationalAvancePct - 10;
              const pct = Math.min(100, Math.max(0, r.avance_pct ?? 0));
              return (
                <Link
                  key={r.id}
                  href={`/e/${encodeURIComponent(r.id)}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 px-4 sm:px-6 py-3.5 hover:bg-paper-well/60 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="font-mono text-xs text-ink-3 w-5 shrink-0 pt-0.5 tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[14px] font-medium text-ink truncate">
                        {displayName(r.nombre)}
                      </div>
                      <div className="text-xs text-ink-3 truncate">
                        <span className="font-mono">{r.id}</span>
                        {r.departamento ? ` · ${displayName(r.departamento)}` : ""}
                        {r.ruc ? ` · RUC ${r.ruc}` : ""}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-5 pl-8 sm:pl-0 shrink-0">
                    <div className="flex items-center gap-2.5">
                      <div className="w-16 h-2 rounded-full bg-paper-well overflow-hidden">
                        <div
                          className={`h-full rounded-full ${lagging ? "bg-brass" : "bg-accent"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span
                        className={`text-xs font-semibold tabular-nums w-14 text-right ${
                          lagging ? "text-brass-ink" : "text-ink"
                        }`}
                      >
                        {lagging ? "▼ " : ""}
                        {fmtPct(r.avance_pct)}
                      </span>
                    </div>
                    <div className="text-right min-w-[104px]">
                      <div className="text-[14px] font-semibold text-ink tabular-nums">
                        {fmtMilMillones(r.saldo)}
                      </div>
                      <div className="text-[11px] text-ink-3">por gastar</div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-rule bg-paper-well/30">
          <Link
            href="/cierre-2026"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-accent hover:text-accent-strong transition-colors"
          >
            Ver ranking completo ({cierre.ministerios.length} sectores, 26 GOREs,{" "}
            {cierre.municipalidades.length} municipalidades) →
          </Link>
          {tab !== "obras" && (
            <button
              type="button"
              onClick={handleCsv}
              className="h-8 px-3 rounded-control border border-rule-strong bg-paper-card text-xs font-medium text-ink hover:bg-paper-well transition-colors cursor-pointer"
            >
              Descargar CSV ({entityRows.length} filas)
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

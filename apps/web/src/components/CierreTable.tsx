"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CUELLO_COPY, displayName, sentenceCaseObra } from "@/lib/display";
import { downloadBlob, toCierreCsv } from "@/lib/export";
import { fmtMillonesCelda, fmtMilMillones, fmtPct } from "@/lib/format";
import type { CierreDataset } from "@/lib/server/data";

type Tab = "ministerios" | "gores" | "municipalidades" | "obras";
type SortCol = "saldo" | "avance" | "pim";

export function CierreTable({
  cierre,
  nationalAvancePct,
}: {
  cierre: CierreDataset;
  nationalAvancePct: number;
}) {
  const [tab, setTab] = useState<Tab>("gores");
  const [sortCol, setSortCol] = useState<SortCol>("saldo");
  const [sortAsc, setSortAsc] = useState(false);
  const [query, setQuery] = useState("");
  const [depFilter, setDepFilter] = useState("ALL");

  const departments = useMemo(() => {
    const set = new Set<string>();
    for (const m of cierre.municipalidades) {
      if (m.departamento) set.add(m.departamento);
    }
    return [...set].sort();
  }, [cierre.municipalidades]);

  const filteredRows = useMemo(() => {
    if (tab === "obras") return [];
    const base =
      tab === "ministerios"
        ? cierre.ministerios
        : tab === "gores"
          ? cierre.gores
          : cierre.municipalidades;

    const q = query
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .trim();

    let rows = base.filter((r) => {
      if (tab === "municipalidades" && depFilter !== "ALL") {
        if (r.departamento !== depFilter) return false;
      }
      if (!q) return true;
      const hay = `${r.id} ${r.nombre} ${r.departamento ?? ""} ${r.ruc ?? ""}`
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();
      return hay.includes(q);
    });

    rows = [...rows].sort((a, b) => {
      let diff = 0;
      if (sortCol === "saldo") diff = Number(b.saldo) - Number(a.saldo);
      else if (sortCol === "pim") diff = Number(b.pim) - Number(a.pim);
      else diff = (b.avance_pct ?? -1) - (a.avance_pct ?? -1);
      return sortAsc ? -diff : diff;
    });
    return rows;
  }, [cierre, depFilter, query, sortAsc, sortCol, tab]);

  const filteredObras = useMemo(() => {
    if (tab !== "obras") return [];
    const q = query
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .trim();
    return cierre.top_brecha_obras.filter((w) => {
      if (!q) return true;
      const hay = `${w.cui} ${w.nombre} ${w.entidad} ${w.departamento ?? ""}`
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [cierre.top_brecha_obras, query, tab]);

  const exportCsv = () => {
    const csv = toCierreCsv(
      filteredRows.map((r, i) => ({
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
    <div className="space-y-4">
      {/* Controls bar */}
      <div className="sticky top-14 z-20 rounded-card border border-rule bg-paper-card/95 backdrop-blur-md shadow-card p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Ranking por nivel"
          className="flex items-center gap-1 rounded-control bg-paper-well p-1 overflow-x-auto max-w-full"
        >
          {(
            [
              ["ministerios", `Sectores (${cierre.ministerios.length})`],
              ["gores", `Gobiernos regionales (${cierre.gores.length})`],
              ["municipalidades", `Municipalidades (${cierre.municipalidades.length})`],
              ["obras", `Obras con brecha (${cierre.top_brecha_obras.length})`],
            ] as Array<[Tab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                setTab(key);
                setDepFilter("ALL");
              }}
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

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filtrar por nombre, RUC o CUI..."
            className="h-9 px-3 rounded-control border border-rule-strong bg-paper-card text-xs text-ink placeholder:text-ink-3 focus:outline-none focus:border-accent w-full sm:w-52"
          />

          {tab === "municipalidades" && (
            <select
              aria-label="Filtrar por departamento"
              value={depFilter}
              onChange={(e) => setDepFilter(e.target.value)}
              className="h-9 px-2.5 rounded-control border border-rule-strong bg-paper-card text-xs text-ink"
            >
              <option value="ALL">Todos los departamentos</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {displayName(d)}
                </option>
              ))}
            </select>
          )}

          {tab !== "obras" && (
            <>
              <select
                aria-label="Ordenar por"
                value={sortCol}
                onChange={(e) => {
                  const v = e.target.value as SortCol;
                  setSortCol(v);
                  setSortAsc(v === "avance");
                }}
                className="h-9 px-2.5 rounded-control border border-rule-strong bg-paper-card text-xs text-ink"
              >
                <option value="saldo">Orden: Saldo por gastar</option>
                <option value="avance">Orden: % de avance</option>
                <option value="pim">Orden: Presupuesto (PIM)</option>
              </select>

              <button
                type="button"
                onClick={() => setSortAsc((a) => !a)}
                aria-label="Cambiar dirección de orden"
                className="h-9 px-2.5 rounded-control border border-rule-strong bg-paper-card text-xs font-mono text-ink hover:bg-paper-well cursor-pointer"
              >
                {sortAsc ? "↑ Asc" : "↓ Desc"}
              </button>

              <button
                type="button"
                onClick={exportCsv}
                className="h-9 px-3 rounded-control bg-accent text-white text-xs font-medium hover:bg-accent-strong transition-colors cursor-pointer"
              >
                CSV ({filteredRows.length})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="rounded-card border border-rule bg-paper-card shadow-card overflow-hidden">
        {tab === "obras" ? (
          <div className="divide-y divide-rule">
            {filteredObras.map((w, idx) => (
              <Link
                key={w.cui}
                href={`/cui/${w.cui}`}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 sm:px-6 py-4 hover:bg-paper-well/60 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="font-mono text-xs text-ink-3 w-6 shrink-0 pt-0.5 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="text-[14px] font-medium text-ink">
                      {sentenceCaseObra(w.nombre)}
                    </div>
                    <div className="text-xs text-ink-3 mt-0.5">
                      <span className="font-mono text-accent">CUI {w.cui}</span>{" "}
                      · {displayName(w.entidad)}
                      {w.departamento ? ` · ${displayName(w.departamento)}` : ""} ·
                      Costo act. {fmtMilMillones(w.costo_actualizado)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between sm:justify-end gap-4 pl-9 sm:pl-0 shrink-0">
                  <div className="text-xs tabular-nums text-ink-2">
                    Pagado{" "}
                    <span className="font-semibold text-accent">
                      {w.avance_financiero_acum_pct.toFixed(1)}%
                    </span>{" "}
                    · Físico{" "}
                    <span className="font-semibold text-brass-ink">
                      {w.avance_fisico_pct.toFixed(1)}%
                    </span>
                  </div>
                  <span className="inline-flex px-2.5 py-1 rounded-full bg-brass-tint font-mono text-xs font-semibold text-brass-ink tabular-nums">
                    +{w.brecha_pp.toFixed(1)} pp
                  </span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-rule bg-paper-well/50 text-[11px] font-mono uppercase tracking-[0.06em] text-ink-3">
                    <th className="py-3 pl-5 pr-2 w-10">#</th>
                    <th className="py-3 px-3">Entidad</th>
                    <th className="py-3 px-3 text-right">PIM (S/ M)</th>
                    <th className="py-3 px-3 text-right">Gastado (S/ M)</th>
                    <th className="py-3 px-3 text-right">Avance</th>
                    <th className="py-3 px-3 text-right">Por gastar (S/ M)</th>
                    <th className="py-3 pl-3 pr-5">Se traba en</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule text-[14px]">
                  {filteredRows.map((r, idx) => {
                    const lagging =
                      r.avance_pct !== null &&
                      r.avance_pct < nationalAvancePct - 10;
                    const pct = Math.min(100, Math.max(0, r.avance_pct ?? 0));
                    return (
                      <tr
                        key={r.id}
                        className="hover:bg-paper-well/50 transition-colors"
                      >
                        <td className="py-3 pl-5 pr-2 font-mono text-xs text-ink-3 tabular-nums">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-3 max-w-[320px]">
                          <Link
                            href={`/e/${encodeURIComponent(r.id)}`}
                            className="font-medium text-ink hover:text-accent transition-colors block truncate"
                          >
                            {displayName(r.nombre)}
                          </Link>
                          <div className="text-xs text-ink-3 truncate">
                            <span className="font-mono">{r.id}</span>
                            {r.departamento
                              ? ` · ${displayName(r.departamento)}`
                              : ""}
                            {r.ruc ? ` · RUC ${r.ruc}` : ""}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-ink-2">
                          {fmtMillonesCelda(r.pim)}
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums text-ink-2">
                          {fmtMillonesCelda(r.devengado)}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <div className="w-14 h-2 rounded-full bg-paper-well overflow-hidden">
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
                        </td>
                        <td className="py-3 px-3 text-right font-semibold tabular-nums text-ink">
                          {fmtMillonesCelda(r.saldo)}
                        </td>
                        <td className="py-3 pl-3 pr-5 text-xs text-ink-3 max-w-[200px] truncate">
                          {r.cuello ? (CUELLO_COPY[r.cuello] ?? r.cuello) : "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden divide-y divide-rule">
              {filteredRows.map((r, idx) => {
                const lagging =
                  r.avance_pct !== null &&
                  r.avance_pct < nationalAvancePct - 10;
                const pct = Math.min(100, Math.max(0, r.avance_pct ?? 0));
                return (
                  <Link
                    key={r.id}
                    href={`/e/${encodeURIComponent(r.id)}`}
                    className="block px-4 py-3.5 hover:bg-paper-well/60 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[14px] font-medium text-ink">
                          <span className="font-mono text-xs text-ink-3 mr-1.5">
                            #{idx + 1}
                          </span>
                          {displayName(r.nombre)}
                        </div>
                        <div className="text-xs text-ink-3 mt-0.5">
                          {r.departamento ? `${displayName(r.departamento)} · ` : ""}
                          {r.id}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[14px] font-semibold text-ink tabular-nums">
                          {fmtMilMillones(r.saldo)}
                        </div>
                        <div className="text-[11px] text-ink-3">por gastar</div>
                      </div>
                    </div>
                    <div className="mt-2.5 flex items-center gap-2.5">
                      <div className="flex-1 h-2 rounded-full bg-paper-well overflow-hidden">
                        <div
                          className={`h-full rounded-full ${lagging ? "bg-brass" : "bg-accent"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span
                        className={`text-xs font-semibold tabular-nums ${
                          lagging ? "text-brass-ink" : "text-ink"
                        }`}
                      >
                        {lagging ? "▼ " : ""}
                        {fmtPct(r.avance_pct)}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

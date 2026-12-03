import {
  type SummaryLike,
  fmtExacto,
  fmtFechaCorte,
  fmtMilMillones,
  fmtMillonesCelda,
  fmtPct,
} from "@/lib/format";
import { CopyCommand } from "../CopyCommand";
import { PipelineBar } from "../PipelineBar";
import {
  type BudgetEnvelope,
  KIND_LABELS,
  cleanRowLabel,
} from "./types";

const CUELLO_COPY: Record<
  string,
  { field: keyof SummaryLike["fases"]; label: string }
> = {
  por_certificar: {
    field: "por_certificar",
    label: "sin certificar (requerimientos pendientes)",
  },
  certificado_sin_comprometer: {
    field: "certificado_sin_comprometer",
    label: "certificados sin comprometer (selección o contratos pendientes)",
  },
  comprometido_sin_devengar: {
    field: "comprometido_sin_devengar",
    label: "comprometidos sin devengar (conformidad o ejecución física)",
  },
};

export function AvancePanel({
  envelope,
  loading,
  error,
  selectedId,
  selectedLabel,
  sourceFeed,
  exactMode,
  nationalAvgPct,
  cliCommand,
  onRetry,
  onResetNational,
}: {
  envelope: BudgetEnvelope | null;
  loading: boolean;
  error: string | null;
  selectedId: string;
  selectedLabel: string;
  sourceFeed: "diario" | "mensual";
  exactMode: boolean;
  nationalAvgPct: number;
  cliCommand: string;
  onRetry: () => void;
  onResetNational: () => void;
}) {
  if (loading) {
    return (
      <div className="p-6 sm:p-8 space-y-5" aria-busy="true">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="h-4 w-36 rounded bg-paper-well animate-pulse" />
            <div className="h-7 w-64 rounded bg-paper-well animate-pulse" />
          </div>
          <div className="h-12 w-24 rounded bg-paper-well animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-20 rounded-control bg-paper-well animate-pulse"
            />
          ))}
        </div>
        <p className="text-xs text-ink-3 font-mono">
          Consultando {selectedLabel} ({selectedId}) en MEF ({sourceFeed})...
        </p>
      </div>
    );
  }

  if (error || !envelope) {
    return (
      <div className="p-6 sm:p-8">
        <div className="rounded-control border border-danger/30 bg-danger-tint/50 p-4 space-y-2.5">
          <div className="font-mono text-[11px] font-medium uppercase tracking-[0.06em] text-danger">
            Fail-closed · sin cifras mezcladas
          </div>
          <p className="text-sm text-ink">
            {error ??
              `No se encontraron cifras para ${selectedLabel} (${selectedId}) en corte ${sourceFeed}.`}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={onRetry}
              className="rounded-control bg-accent px-3.5 py-2 text-xs font-medium text-accent-ink hover:bg-accent-strong cursor-pointer"
            >
              Reintentar consulta
            </button>
            <button
              type="button"
              onClick={onResetNational}
              className="rounded-control border border-rule-strong bg-paper px-3.5 py-2 text-xs font-medium text-ink hover:bg-paper-well cursor-pointer"
            >
              Volver a Total nacional
            </button>
          </div>
        </div>
      </div>
    );
  }

  const summary = envelope.summary;
  const cuelloSpec = summary?.cuello ? CUELLO_COPY[summary.cuello] : null;
  const cuelloAmount =
    cuelloSpec && summary ? summary.fases[cuelloSpec.field] : null;

  const fmtKpi = (v: string | null | undefined) =>
    exactMode ? fmtExacto(v) : fmtMilMillones(v, { decimals: 1 });
  const fmtCell = (v: string | null | undefined) =>
    exactMode ? fmtExacto(v, false) : fmtMillonesCelda(v);

  return (
    <div>
      <div className="p-5 sm:p-7 space-y-7">
        {/* 1. Encabezado de entidad + % grande */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
              <span className="rounded-full bg-paper-well px-2.5 py-0.5 font-medium text-ink-2">
                {envelope.entity
                  ? (KIND_LABELS[envelope.entity.kind] ?? envelope.entity.kind)
                  : "3 niveles de gobierno"}
              </span>
              {envelope.entity && (
                <span className="font-mono">{envelope.entity.id}</span>
              )}
              <span>
                Corte SIAF {fmtFechaCorte(envelope.provenance.as_of)} (
                {envelope.provenance.source_feed})
              </span>
            </div>
            <h2 className="text-[24px] sm:text-[28px] leading-[1.18] font-semibold tracking-[-0.025em] text-ink">
              {envelope.entity ? envelope.entity.nombre : "República del Perú"}
            </h2>
          </div>

          {summary && (
            <div className="sm:text-right shrink-0">
              <div className="text-[42px] sm:text-[48px] leading-none font-semibold tracking-[-0.04em] tabular-nums text-accent">
                {fmtPct(summary.avance_pct)}
              </div>
              <div className="text-xs text-ink-3 mt-1">
                gastado (devengado / PIM)
              </div>
            </div>
          )}
        </div>

        {/* 2. 4 KPIs */}
        {summary && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {[
              { label: "Presupuesto (PIM)", val: summary.pim },
              { label: "Certificado", val: summary.certificacion },
              { label: "Gastado (devengado)", val: summary.devengado },
              { label: "Por gastar (saldo)", val: summary.fases.saldo_por_devengar },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="rounded-control bg-paper px-4 py-3.5 space-y-1"
              >
                <div className="text-[13px] text-ink-3">{kpi.label}</div>
                <div
                  className={`font-semibold tracking-[-0.025em] tabular-nums text-ink break-words ${
                    exactMode
                      ? "text-[16px] sm:text-[18px]"
                      : "text-[22px] sm:text-[26px]"
                  }`}
                >
                  {fmtKpi(kpi.val)}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* 3. Barra apilada 6 segmentos + detalle desplegable */}
        {summary && (
          <div className="space-y-3">
            <PipelineBar summary={summary} exact={exactMode} />
            <details className="text-xs text-ink-3">
              <summary className="cursor-pointer font-medium text-ink-2 hover:text-ink select-none">
                Ver cascada detallada (PIA a Girado)
              </summary>
              <div className="mt-3 grid gap-2 sm:grid-cols-3 rounded-control bg-paper p-3.5 text-xs">
                {[
                  ["PIA (apertura)", summary.pia],
                  ["PIM (vigente)", summary.pim],
                  ["Comp. anual", summary.comp_anual],
                  ["Comp. mensual", summary.comp_mensual],
                  ["Devengado", summary.devengado],
                  ["Girado", summary.girado],
                ].map(([lbl, val]) => (
                  <div key={String(lbl)}>
                    <span className="text-ink-3">{lbl}: </span>
                    <span className="font-medium tabular-nums text-ink">
                      {fmtKpi(val)}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          </div>
        )}

        {/* 4. Callout del cuello de botella */}
        {cuelloSpec && cuelloAmount && (
          <div className="rounded-control bg-brass-tint px-4 py-3 text-[14px] text-ink">
            <strong className="font-semibold text-brass-ink">
              Dónde se traba:{" "}
            </strong>
            <span className="tabular-nums font-medium">
              {fmtMilMillones(cuelloAmount, { long: true, decimals: 1 })}
            </span>{" "}
            {cuelloSpec.label}.
          </div>
        )}

        {/* 5. Tabla desktop + lista mobile */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-ink">
              Desglose ({envelope.rows.length} partidas){" "}
              <span className="font-normal text-ink-3">
                {exactMode ? "(S/ exacto)" : "(S/ millones)"}
              </span>
            </h3>
            <span
              title="Cada monto se lee desde input[name='grp1'] al centavo y se valida contra la celda visible: abs(grp1 - td) < S/ 1.00."
              className="inline-flex items-center gap-1 rounded-full bg-accent-tint px-2.5 py-0.5 text-xs font-medium text-accent"
            >
              Verificado al centavo ✓
            </span>
          </div>

          <div className="hidden sm:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-rule-strong text-xs font-medium text-ink-3">
                  <th className="py-2.5 pr-4 font-medium">Concepto</th>
                  <th className="py-2.5 px-3 text-right font-medium">PIM</th>
                  <th className="py-2.5 px-3 text-right font-medium">Gastado</th>
                  <th className="py-2.5 px-3 text-right font-medium">Avance</th>
                  <th className="py-2.5 pl-3 text-right font-medium">
                    Por gastar
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {envelope.rows.map((r) => {
                  const isLagging =
                    r.avance_pct !== null && r.avance_pct < nationalAvgPct - 10;
                  return (
                    <tr
                      key={r.code}
                      className="hover:bg-paper-well/60 transition-colors"
                    >
                      <td className="py-3 pr-4 text-ink">
                        <span className="font-mono text-xs text-ink-3 mr-2">
                          {r.alias ?? r.code}
                        </span>
                        <span className="font-medium">
                          {cleanRowLabel(r.label)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-ink whitespace-nowrap">
                        {fmtCell(r.pim)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-ink whitespace-nowrap">
                        {fmtCell(r.devengado)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2.5">
                          <div className="h-1.5 w-16 rounded-full bg-paper-well overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                isLagging ? "bg-brass" : "bg-accent"
                              }`}
                              style={{
                                width: `${Math.max(2, Math.min(100, r.avance_pct ?? 0))}%`,
                              }}
                            />
                          </div>
                          <span
                            className={`font-medium min-w-[56px] ${
                              isLagging ? "text-brass-ink" : "text-ink"
                            }`}
                          >
                            {isLagging ? "▼ " : ""}
                            {fmtPct(r.avance_pct)}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pl-3 text-right tabular-nums text-ink-2 whitespace-nowrap">
                        {fmtCell(r.fases.saldo_por_devengar)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="sm:hidden divide-y divide-rule border-t border-rule">
            {envelope.rows.map((r) => {
              const isLagging =
                r.avance_pct !== null && r.avance_pct < nationalAvgPct - 10;
              return (
                <div key={r.code} className="py-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-[14px] font-medium text-ink leading-snug">
                      <span className="font-mono text-xs text-ink-3 mr-1.5">
                        {r.alias ?? r.code}
                      </span>
                      {cleanRowLabel(r.label)}
                    </div>
                    <span
                      className={`shrink-0 text-sm font-semibold tabular-nums ${
                        isLagging ? "text-brass-ink" : "text-ink"
                      }`}
                    >
                      {isLagging ? "▼ " : ""}
                      {fmtPct(r.avance_pct)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-paper-well overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isLagging ? "bg-brass" : "bg-accent"
                      }`}
                      style={{
                        width: `${Math.max(2, Math.min(100, r.avance_pct ?? 0))}%`,
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2 tabular-nums">
                    <span>
                      PIM:{" "}
                      <strong className="font-medium text-ink break-all">
                        {exactMode ? fmtExacto(r.pim) : fmtMilMillones(r.pim)}
                      </strong>
                    </span>
                    <span>
                      Gastado:{" "}
                      <strong className="font-medium text-ink break-all">
                        {exactMode
                          ? fmtExacto(r.devengado)
                          : fmtMilMillones(r.devengado)}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Footer reproducible */}
      <div className="border-t border-rule bg-paper-well/60 px-5 sm:px-7 py-3.5 rounded-b-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <CopyCommand
          command={cliCommand}
          variant="light"
          size="sm"
          className="w-full sm:max-w-lg"
        />
        <a
          href={envelope.provenance.portal_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs font-medium text-accent hover:underline shrink-0"
        >
          Ver en MEF ↗
        </a>
      </div>
    </div>
  );
}

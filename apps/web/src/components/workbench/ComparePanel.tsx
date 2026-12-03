import {
  fmtExacto,
  fmtFechaCorte,
  fmtMilMillones,
  fmtMillonesCelda,
  fmtPct,
} from "@/lib/format";
import { CopyCommand } from "../CopyCommand";
import {
  type ComparePayload,
  cleanRowLabel,
  shortEntityName,
} from "./types";

export function ComparePanel({
  data,
  loading,
  error,
  compareInput,
  exactMode,
  cliCommand,
  onRunPreset,
}: {
  data: ComparePayload;
  loading: boolean;
  error: string | null;
  compareInput: string;
  exactMode: boolean;
  cliCommand: string;
  onRunPreset: (csv: string) => void;
}) {
  const fmtCell = (v: string | null | undefined) =>
    exactMode ? fmtExacto(v, false) : fmtMillonesCelda(v);

  return (
    <div>
      <div className="p-5 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.025em] text-ink">
              Comparar entidades y programas en común
            </h2>
            <p className="text-xs text-ink-3">
              Corte SIAF {fmtFechaCorte(data.provenance.as_of)} · validación de
              corte único entre entidades.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-3">
            <span>Prueba:</span>
            <button
              type="button"
              onClick={() => onRunPreset("minsa,minedu,mtc")}
              className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent cursor-pointer"
            >
              MINSA, MINEDU y MTC
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onRunPreset("R.99.446,R.99.443,R.99.457")}
              className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent cursor-pointer"
            >
              GORE Cusco, Arequipa y Piura
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => onRunPreset("MUNI.301250,MUNI.300684")}
              className="text-ink-2 underline decoration-rule-strong underline-offset-4 hover:text-accent cursor-pointer"
            >
              MML y MP Cusco
            </button>
          </div>
        </div>

        {loading && (
          <div className="rounded-control bg-paper-well px-3.5 py-2.5 text-xs text-ink-2 font-mono">
            Consultando {compareInput} en vivo con paridad de corte...
          </div>
        )}
        {error && (
          <div className="rounded-control border border-danger/30 bg-danger-tint/50 px-3.5 py-2.5 text-xs text-danger">
            {error}
          </div>
        )}

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-[14px]">
            <thead>
              <tr className="border-b border-rule-strong text-xs font-medium text-ink-3">
                <th className="py-2.5 pr-3 font-medium">#</th>
                <th className="py-2.5 pr-3 font-medium">Entidad</th>
                <th className="py-2.5 px-3 text-right font-medium">
                  PIM {exactMode ? "(S/)" : "(S/ millones)"}
                </th>
                <th className="py-2.5 px-3 text-right font-medium">Gastado</th>
                <th className="py-2.5 px-3 text-right font-medium">Avance</th>
                <th className="py-2.5 pl-3 text-right font-medium">
                  Por gastar
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {data.data.comparison.map((c) => (
                <tr key={c.entity.id} className="hover:bg-paper-well/60">
                  <td className="py-3 pr-3 font-mono text-xs font-semibold text-accent">
                    #{c.rank}
                  </td>
                  <td className="py-3 pr-3 font-medium text-ink">
                    {c.entity.nombre}{" "}
                    <span className="font-mono text-xs font-normal text-ink-3">
                      {c.entity.id}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    {fmtCell(c.summary.pim)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    {fmtCell(c.summary.devengado)}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    <div className="inline-flex items-center justify-end gap-2.5">
                      <div className="h-1.5 w-16 rounded-full bg-paper-well overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent"
                          style={{
                            width: `${Math.max(2, Math.min(100, c.summary.avance_pct ?? 0))}%`,
                          }}
                        />
                      </div>
                      <span className="font-semibold text-ink min-w-[46px]">
                        {fmtPct(c.summary.avance_pct)}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 pl-3 text-right tabular-nums text-ink-2">
                    {fmtCell(c.summary.fases.saldo_por_devengar)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="sm:hidden divide-y divide-rule border-t border-rule">
          {data.data.comparison.map((c) => (
            <div key={c.entity.id} className="py-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-ink">
                  <span className="font-mono text-xs text-accent mr-1.5">
                    #{c.rank}
                  </span>
                  {c.entity.nombre}
                </span>
                <span className="text-sm font-semibold tabular-nums text-ink">
                  {fmtPct(c.summary.avance_pct)}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-paper-well overflow-hidden">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{
                    width: `${Math.max(2, Math.min(100, c.summary.avance_pct ?? 0))}%`,
                  }}
                />
              </div>
              <div className="text-xs text-ink-2 tabular-nums">
                PIM {fmtMilMillones(c.summary.pim)} · Gastado{" "}
                {fmtMilMillones(c.summary.devengado)}
              </div>
            </div>
          ))}
        </div>

        {data.data.matrix.length > 0 && (
          <div className="space-y-3 pt-4 border-t border-rule">
            <h3 className="text-[14px] font-semibold text-ink">
              Programas presupuestales en común (top{" "}
              {Math.min(8, data.data.matrix.length)})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-rule text-xs font-medium text-ink-3">
                    <th className="py-2 pr-3 font-medium">
                      Categoría Presupuestal
                    </th>
                    {data.data.comparison.map((c) => (
                      <th
                        key={c.entity.id}
                        title={`${c.entity.nombre} (${c.entity.id})`}
                        className="py-2 px-2.5 text-right font-medium whitespace-nowrap"
                      >
                        {shortEntityName(c.entity.nombre, 18)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {data.data.matrix.slice(0, 8).map((row) => (
                    <tr key={row.code} className="hover:bg-paper-well/60">
                      <td className="py-2.5 pr-3 text-ink">
                        <span className="font-mono text-[11px] text-accent mr-1.5">
                          {row.code}
                        </span>
                        {cleanRowLabel(row.label)}
                      </td>
                      {data.data.comparison.map((c) => {
                        const cell = row.by_entity[c.entity.id];
                        return (
                          <td
                            key={c.entity.id}
                            className="py-2.5 px-2.5 text-right tabular-nums whitespace-nowrap"
                          >
                            {cell ? (
                              <span>
                                {fmtMilMillones(cell.pim)}{" "}
                                <span className="text-accent font-medium">
                                  ({fmtPct(cell.avance_pct, 0)})
                                </span>
                              </span>
                            ) : (
                              <span className="text-ink-3">-</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-rule bg-paper-well/60 px-5 sm:px-7 py-3.5 rounded-b-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <CopyCommand
          command={cliCommand}
          variant="light"
          size="sm"
          className="w-full sm:max-w-xl"
        />
        <span className="text-xs text-ink-3 shrink-0">
          Exportable a Excel con --format csv
        </span>
      </div>
    </div>
  );
}

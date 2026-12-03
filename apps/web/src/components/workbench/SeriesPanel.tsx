import {
  fmtExacto,
  fmtMilMillones,
  fmtMillonesCelda,
  fmtPct,
} from "@/lib/format";
import { CopyCommand } from "../CopyCommand";
import { type SeriesPayload, shortEntityName } from "./types";

export function SeriesPanel({
  series,
  loading,
  error,
  seriesChoice,
  hasCustom,
  selectedId,
  selectedLabel,
  exactMode,
  cliCommand,
  onPickNational,
  onPickMinsa,
  onLoadSelected,
}: {
  series: SeriesPayload;
  loading: boolean;
  error: string | null;
  seriesChoice: "NATIONAL" | "E.11.011";
  hasCustom: boolean;
  selectedId: string;
  selectedLabel: string;
  exactMode: boolean;
  cliCommand: string;
  onPickNational: () => void;
  onPickMinsa: () => void;
  onLoadSelected: () => void;
}) {
  const pts = series.data.series;
  const maxVal = Math.max(
    ...pts.map((p) => Number(p.pim ?? p.devengado ?? "0")),
    1,
  );
  const fmtCell = (v: string | null | undefined) =>
    exactMode ? fmtExacto(v, false) : fmtMillonesCelda(v);

  return (
    <div>
      <div className="p-5 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.025em] text-ink">
              Historia {series.data.from}-{series.data.to} ·{" "}
              {series.entity ? series.entity.nombre : "Total nacional"}
            </h2>
            <p className="text-xs text-ink-3">
              Variación interanual (YoY) calculada en centavos exactos.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-ink-3">
            <span>Prueba:</span>
            <button
              type="button"
              onClick={onPickNational}
              className={`underline underline-offset-4 cursor-pointer ${
                !hasCustom && seriesChoice === "NATIONAL"
                  ? "text-accent font-medium decoration-accent"
                  : "text-ink-2 decoration-rule-strong hover:text-accent"
              }`}
            >
              Total nacional
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={onPickMinsa}
              className={`underline underline-offset-4 cursor-pointer ${
                !hasCustom && seriesChoice === "E.11.011"
                  ? "text-accent font-medium decoration-accent"
                  : "text-ink-2 decoration-rule-strong hover:text-accent"
              }`}
            >
              MINSA
            </button>
            {selectedId !== "NATIONAL" && selectedId !== "E.11.011" && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onLoadSelected}
                  className="text-accent font-medium underline underline-offset-4 cursor-pointer"
                >
                  Cargar {shortEntityName(selectedLabel, 18)}
                </button>
              </>
            )}
          </div>
        </div>

        {loading && (
          <div className="rounded-control bg-paper-well px-3.5 py-2.5 text-xs text-ink-2 font-mono">
            Consultando serie 2020-2026 de {selectedId} en el MEF...
          </div>
        )}
        {error && (
          <div className="rounded-control border border-danger/30 bg-danger-tint/50 px-3.5 py-2.5 text-xs text-danger">
            {error}
          </div>
        )}

        <div className="rounded-control bg-paper p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3 mb-3">
            <span>PIM vigente vs gastado anual (escala lineal)</span>
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-sm bg-ink/20" />
                PIM
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block w-2.5 h-2.5 rounded-sm bg-accent" />
                Gastado
              </span>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-2 sm:gap-4 items-end h-44 pt-4">
            {pts.map((pt) => {
              const pimH = Math.round((Number(pt.pim ?? "0") / maxVal) * 100);
              const devH = Math.round(
                (Number(pt.devengado ?? "0") / maxVal) * 100,
              );
              return (
                <div
                  key={pt.period}
                  className="flex flex-col items-center gap-1.5 h-full justify-end"
                >
                  <span className="text-[11px] font-medium tabular-nums text-accent">
                    {fmtPct(pt.avance_pct, 0)}
                  </span>
                  <div className="w-full flex items-end justify-center gap-1 h-32">
                    <div
                      className="w-3 sm:w-5 rounded-t bg-ink/20"
                      style={{ height: `${Math.max(4, pimH)}%` }}
                      title={`PIM ${pt.period}: ${fmtMilMillones(pt.pim)}`}
                    />
                    <div
                      className="w-3 sm:w-5 rounded-t bg-accent"
                      style={{ height: `${Math.max(4, devH)}%` }}
                      title={`Gastado ${pt.period}: ${fmtMilMillones(pt.devengado)}`}
                    />
                  </div>
                  <span className="text-xs font-medium tabular-nums text-ink-2">
                    {pt.period}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-[14px]">
            <thead>
              <tr className="border-b border-rule-strong text-xs font-medium text-ink-3">
                <th className="py-2.5 pr-3 font-medium">Año</th>
                <th className="py-2.5 px-3 text-right font-medium">
                  PIA {exactMode ? "(S/)" : "(S/ millones)"}
                </th>
                <th className="py-2.5 px-3 text-right font-medium">PIM</th>
                <th className="py-2.5 px-3 text-right font-medium">Gastado</th>
                <th className="py-2.5 px-3 text-right font-medium">Avance</th>
                <th className="py-2.5 px-3 text-right font-medium">YoY PIM</th>
                <th className="py-2.5 pl-3 text-right font-medium">
                  YoY Gastado
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {pts.map((pt) => (
                <tr key={pt.period} className="hover:bg-paper-well/60">
                  <td className="py-2.5 pr-3 font-semibold tabular-nums text-ink">
                    {pt.period}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums">
                    {fmtCell(pt.pia)}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums">
                    {fmtCell(pt.pim)}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums">
                    {fmtCell(pt.devengado)}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums font-medium text-accent">
                    {fmtPct(pt.avance_pct)}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums">
                    {pt.yoy_pim_pct !== null ? (
                      <span
                        className={
                          pt.yoy_pim_pct >= 0
                            ? "text-accent"
                            : "text-brass-ink"
                        }
                      >
                        {pt.yoy_pim_pct >= 0 ? "+" : ""}
                        {pt.yoy_pim_pct.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="text-ink-3">-</span>
                    )}
                  </td>
                  <td className="py-2.5 pl-3 text-right tabular-nums">
                    {pt.yoy_devengado_pct !== null ? (
                      <span
                        className={
                          pt.yoy_devengado_pct >= 0
                            ? "text-accent"
                            : "text-brass-ink"
                        }
                      >
                        {pt.yoy_devengado_pct >= 0 ? "+" : ""}
                        {pt.yoy_devengado_pct.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="text-ink-3">-</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="sm:hidden divide-y divide-rule border-t border-rule">
          {pts.map((pt) => (
            <div key={pt.period} className="py-3 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold tabular-nums text-ink">
                  {pt.period}
                </span>
                <span className="font-semibold tabular-nums text-accent">
                  {fmtPct(pt.avance_pct)}
                </span>
              </div>
              <div className="text-xs text-ink-2 tabular-nums flex flex-wrap gap-x-3">
                <span>PIM {fmtMilMillones(pt.pim)}</span>
                <span>Gastado {fmtMilMillones(pt.devengado)}</span>
                {pt.yoy_pim_pct !== null && (
                  <span>
                    YoY PIM {pt.yoy_pim_pct >= 0 ? "+" : ""}
                    {pt.yoy_pim_pct.toFixed(1)}%
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>

        {series.warnings.length > 0 && (
          <div className="rounded-control bg-brass-tint px-4 py-2.5 text-xs text-ink-2">
            <span className="font-mono font-medium text-brass-ink mr-2">
              [{series.warnings[0]?.code}]
            </span>
            {series.warnings[0]?.message}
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
        <a
          href={series.provenance.portal_url}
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

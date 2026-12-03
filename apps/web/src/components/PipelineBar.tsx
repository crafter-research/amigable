import {
  type PipelineSegment,
  type SummaryLike,
  fmtExacto,
  fmtMilMillones,
  pipelineSegments,
} from "@/lib/format";

const SEGMENT_CLASS: Record<PipelineSegment["key"], string> = {
  girado: "bg-accent",
  devengado_sin_girar: "bg-accent/55",
  comprometido_sin_devengar: "bg-brass",
  comp_anual_sin_mensual: "bg-brass/55",
  certificado_sin_comprometer: "bg-ink/25",
  por_certificar: "bg-paper-well pipeline-hatch",
};

const SWATCH_CLASS: Record<PipelineSegment["key"], string> = {
  girado: "bg-accent",
  devengado_sin_girar: "bg-accent/55",
  comprometido_sin_devengar: "bg-brass",
  comp_anual_sin_mensual: "bg-brass/55",
  certificado_sin_comprometer: "bg-ink/25",
  por_certificar: "bg-paper-well border border-rule-strong",
};

export function PipelineBar({
  summary,
  compact = false,
  exact = false,
}: {
  summary: SummaryLike | null | undefined;
  compact?: boolean;
  exact?: boolean;
}) {
  const result = pipelineSegments(summary);

  if (!result.valid) {
    return (
      <div className="rounded-control border border-rule bg-paper-well px-3.5 py-2.5 text-xs text-ink-3">
        Cascada no disponible para este corte ({result.reason ?? "sin desglose"}).
      </div>
    );
  }

  const gastado = result.segments.filter((s) => s.group === "gastado");
  const pendiente = result.segments.filter((s) => s.group === "pendiente");
  const fmt = (s: string) =>
    exact ? fmtExacto(s) : fmtMilMillones(s, { decimals: 1 });

  return (
    <div className="space-y-3">
      <div
        role="img"
        aria-label={`Distribución del PIM: ${result.segments
          .map((s) => `${s.label} ${s.pct.toFixed(1)}%`)
          .join(", ")}`}
        className={`flex w-full overflow-hidden rounded-full bg-paper-well ring-1 ring-inset ring-rule ${
          compact ? "h-3" : "h-3.5"
        }`}
      >
        {result.segments.map((seg) =>
          seg.pct > 0.15 ? (
            <div
              key={seg.key}
              className={`h-full transition-all duration-300 ${SEGMENT_CLASS[seg.key]}`}
              style={{ width: `${seg.pct}%` }}
              title={`${seg.label}: ${fmt(seg.amountStr)} (${seg.pct.toFixed(1)}%)`}
            />
          ) : null,
        )}
      </div>

      {!compact && (
        <div className="grid gap-4 sm:grid-cols-2 pt-1 text-xs">
          <div className="space-y-1.5">
            <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
              Ya gastado
            </div>
            <div className="space-y-1">
              {gastado.map((seg) => (
                <div
                  key={seg.key}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2 text-ink-2">
                    <span
                      className={`inline-block h-2.5 w-2.5 rounded-sm shrink-0 ${SWATCH_CLASS[seg.key]}`}
                    />
                    {seg.label}
                  </span>
                  <span className="tabular-nums font-medium text-ink">
                    {fmt(seg.amountStr)}{" "}
                    <span className="text-ink-3 font-normal">
                      ({seg.pct.toFixed(1)}%)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-3">
              Por gastar
            </div>
            <div className="space-y-1">
              {pendiente.map((seg) => (
                <div
                  key={seg.key}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-2 text-ink-2">
                    <span
                      className={`inline-block h-2.5 w-2.5 rounded-sm shrink-0 ${SWATCH_CLASS[seg.key]}`}
                    />
                    {seg.label}
                  </span>
                  <span className="tabular-nums font-medium text-ink">
                    {fmt(seg.amountStr)}{" "}
                    <span className="text-ink-3 font-normal">
                      ({seg.pct.toFixed(1)}%)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

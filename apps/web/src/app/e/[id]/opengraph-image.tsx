import { DEFAULT_YEAR } from "@amigable/core";
import { ImageResponse } from "next/og";
import { displayName, kindLabel } from "@/lib/display";
import {
  diasRestantes,
  fmtFechaCorte,
  fmtMilMillones,
  fmtPct,
  pipelineSegments,
  type SummaryLike,
} from "@/lib/format";
import {
  OG_COLORS,
  SEGMENT_HEX,
  loadOgFonts,
  truncateOg,
} from "@/lib/og/theme";
import { resolveEntityParam } from "@/lib/server/catalog";
import { getEntityBudget, getLiveSnapshot } from "@/lib/server/data";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const revalidate = 3600;
export const alt = "Ficha fiscal de una entidad del Estado peruano en amigable";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const fonts = await loadOgFonts();
  const resolved = resolveEntityParam(id);
  const snap = getLiveSnapshot();
  const natAvance =
    (snap.national_diario as { summary: SummaryLike }).summary.avance_pct ??
    80.7;

  const entity = resolved.kind === "ok" ? resolved.entity : null;
  const name = entity
    ? truncateOg(displayName(entity.nombre), 76)
    : truncateOg(decodeURIComponent(id), 48);
  const subKind = entity
    ? `${kindLabel(entity.kind).toUpperCase()}${entity.departamento ? ` · ${displayName(entity.departamento).toUpperCase()}` : ""}`
    : "FICHA FISCAL VERIFICABLE";

  const budget = entity
    ? await getEntityBudget(entity.id, DEFAULT_YEAR, "todo")
    : null;
  const env =
    budget && (budget.state === "live" || budget.state === "snapshot")
      ? budget.env
      : null;
  const summary = (env?.summary ?? null) as SummaryLike | null;
  const asOf = env?.provenance.as_of ?? snap.as_of_diario;
  const dias = diasRestantes(asOf);
  const lagging =
    summary?.avance_pct !== null &&
    summary?.avance_pct !== undefined &&
    summary.avance_pct < natAvance - 10;
  const pipe = summary ? pipelineSegments(summary) : null;

  const titleSize = name.length <= 30 ? 58 : name.length <= 50 ? 48 : 40;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: OG_COLORS.paper,
          borderTop: `8px solid ${lagging ? OG_COLORS.brass : OG_COLORS.accent}`,
          padding: "48px 64px 42px 64px",
          fontFamily: "Geist",
          color: OG_COLORS.ink,
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <svg
              width="36"
              height="36"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <rect
                x="0.5"
                y="0.5"
                width="15"
                height="15"
                rx="3.5"
                fill={OG_COLORS.accent}
              />
              <rect x="3" y="3.5" width="10" height="2" rx="1" fill={OG_COLORS.paper} />
              <rect x="3" y="7" width="7.2" height="2" rx="1" fill={OG_COLORS.paper} />
              <rect x="3" y="10.5" width="4.5" height="2" rx="1" fill={OG_COLORS.brass} />
            </svg>
            <span
              style={{
                fontSize: 28,
                fontWeight: 600,
                letterSpacing: "-0.04em",
              }}
            >
              amigable
            </span>
          </div>
          <span
            style={{
              fontFamily: "Geist Mono",
              fontSize: 18,
              fontWeight: 500,
              color: OG_COLORS.accent,
            }}
          >
            Corte SIAF {fmtFechaCorte(asOf)}
          </span>
        </div>

        {/* Entity Name */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span
            style={{
              fontFamily: "Geist Mono",
              fontSize: 17,
              fontWeight: 500,
              color: OG_COLORS.ink3,
              letterSpacing: "0.06em",
            }}
          >
            {subKind}
          </span>
          <div
            style={{
              fontSize: titleSize,
              fontWeight: 600,
              letterSpacing: "-0.035em",
              lineHeight: 1.08,
              display: "flex",
            }}
          >
            {name}
          </div>
        </div>

        {/* Stats or Clean Fallback */}
        {summary ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 60 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span
                  style={{
                    fontSize: 108,
                    fontWeight: 600,
                    lineHeight: 0.95,
                    letterSpacing: "-0.04em",
                    color: lagging ? OG_COLORS.brassInk : OG_COLORS.accent,
                  }}
                >
                  {fmtPct(summary.avance_pct)}
                </span>
                <span style={{ fontSize: 22, color: OG_COLORS.ink2 }}>
                  gastado del PIM ({fmtMilMillones(summary.pim)})
                </span>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span
                  style={{
                    fontSize: 72,
                    fontWeight: 600,
                    lineHeight: 1.0,
                    letterSpacing: "-0.035em",
                    color: OG_COLORS.ink,
                  }}
                >
                  {fmtMilMillones(summary.fases.saldo_por_devengar)}
                </span>
                <span style={{ fontSize: 22, color: OG_COLORS.ink2 }}>
                  {dias !== null && dias > 0
                    ? `por gastar a ${dias} días del cierre`
                    : `por gastar en ${DEFAULT_YEAR}`}
                </span>
              </div>
            </div>

            {/* 6-segment bar */}
            <div
              style={{
                width: "100%",
                height: 22,
                borderRadius: 999,
                backgroundColor: OG_COLORS.well,
                display: "flex",
                overflow: "hidden",
              }}
            >
              {pipe?.valid ? (
                pipe.segments.map((seg) => (
                  <div
                    key={seg.key}
                    style={{
                      width: `${seg.pct}%`,
                      height: "100%",
                      backgroundColor: SEGMENT_HEX[seg.key] ?? OG_COLORS.well,
                    }}
                  />
                ))
              ) : (
                <div
                  style={{
                    width: `${Math.min(100, Math.max(2, summary.avance_pct ?? 0))}%`,
                    height: "100%",
                    backgroundColor: OG_COLORS.accent,
                  }}
                />
              )}
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <span style={{ fontSize: 44, fontWeight: 600 }}>
              Ficha fiscal verificable
            </span>
            <span style={{ fontSize: 24, color: OG_COLORS.ink2 }}>
              Presupuesto y ejecución al centavo con fuente oficial MEF SIAF.
            </span>
          </div>
        )}

        {/* Footer */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: `1.5px solid ${OG_COLORS.rule}`,
            paddingTop: 16,
            fontFamily: "Geist Mono",
            fontSize: 16,
            color: OG_COLORS.ink3,
          }}
        >
          <span>
            {entity?.ruc ? `RUC ${entity.ruc} · ` : ""}amigable.crafter.ing/e/
            {entity?.id ?? id}
          </span>
          <span>MEF SIAF · proyecto no oficial</span>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}

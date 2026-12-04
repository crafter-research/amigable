import { DEFAULT_YEAR } from "@amigable/core";
import { ImageResponse } from "next/og";
import { displayName, sentenceCaseObra } from "@/lib/display";
import {
  fmtFechaCorte,
  fmtMilMillones,
  fmtPct,
} from "@/lib/format";
import { OG_COLORS, loadOgFonts, truncateOg } from "@/lib/og/theme";
import { getProjectCached } from "@/lib/server/data";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const revalidate = 3600;
export const alt = "Ficha de obra pública CUI en amigable";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({
  params,
}: {
  params: Promise<{ cui: string }>;
}) {
  const { cui } = await params;
  const fonts = await loadOgFonts();
  const res = /^\d{6,8}$/.test(cui)
    ? await getProjectCached(cui, DEFAULT_YEAR)
    : null;
  const env =
    res && (res.state === "live" || res.state === "snapshot") ? res.env : null;
  const ssi = env?.data?.ssi ?? null;

  const title = ssi
    ? truncateOg(sentenceCaseObra(ssi.nombre), 104)
    : `Obra pública CUI ${cui}`;
  const titleSize = title.length <= 58 ? 42 : 34;

  const avFin = ssi?.avance_financiero_acum_pct ?? null;
  const avFis = ssi?.avance_fisico_pct ?? null;
  const gap = ssi?.brecha_financiero_fisico_pp ?? null;
  const gapLine =
    gap !== null
      ? gap > 15
        ? `La plata va ${Math.round(gap)} puntos por delante de la obra`
        : gap < -15
          ? `La obra va ${Math.round(Math.abs(gap))} puntos por delante de los pagos`
          : "Pagos acumulados y avance físico van parejos"
      : null;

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
          borderTop: `8px solid ${OG_COLORS.brass}`,
          padding: "46px 64px 42px 64px",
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
            {env
              ? `Corte SIAF ${fmtFechaCorte(env.provenance.as_of)}`
              : "MEF SIAF e Invierte.pe"}
          </span>
        </div>

        {/* Title */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span
            style={{
              fontFamily: "Geist Mono",
              fontSize: 18,
              fontWeight: 500,
              color: OG_COLORS.brassInk,
              letterSpacing: "0.06em",
            }}
          >
            OBRA PÚBLICA · CUI {cui}
          </span>
          <div
            style={{
              fontSize: titleSize,
              fontWeight: 600,
              letterSpacing: "-0.03em",
              lineHeight: 1.12,
              display: "flex",
            }}
          >
            {title}
          </div>
        </div>

        {/* Middle: Financial vs Physical F12-B */}
        {ssi && avFin !== null ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {/* Financial bar */}
              <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                <span style={{ width: 170, fontSize: 20, color: OG_COLORS.ink2 }}>
                  Pagado acum.
                </span>
                <div
                  style={{
                    flex: 1,
                    height: 22,
                    borderRadius: 999,
                    backgroundColor: OG_COLORS.well,
                    display: "flex",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(2, avFin))}%`,
                      height: "100%",
                      backgroundColor: OG_COLORS.accent,
                    }}
                  />
                </div>
                <span
                  style={{
                    width: 96,
                    fontSize: 32,
                    fontWeight: 600,
                    color: OG_COLORS.accent,
                    textAlign: "right",
                  }}
                >
                  {Math.round(avFin)}%
                </span>
              </div>

              {/* Physical bar */}
              <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                <span style={{ width: 170, fontSize: 20, color: OG_COLORS.ink2 }}>
                  Avance físico
                </span>
                <div
                  style={{
                    flex: 1,
                    height: 22,
                    borderRadius: 999,
                    backgroundColor: OG_COLORS.well,
                    display: "flex",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(0, avFis ?? 0))}%`,
                      height: "100%",
                      backgroundColor: OG_COLORS.brass,
                    }}
                  />
                </div>
                <span
                  style={{
                    width: 96,
                    fontSize: 32,
                    fontWeight: 600,
                    color: OG_COLORS.brassInk,
                    textAlign: "right",
                  }}
                >
                  {avFis !== null ? `${Math.round(avFis)}%` : "n/a"}
                </span>
              </div>
            </div>

            {gapLine && (
              <span
                style={{
                  fontSize: 32,
                  fontWeight: 600,
                  letterSpacing: "-0.025em",
                  color:
                    gap !== null && gap > 15
                      ? OG_COLORS.brassInk
                      : OG_COLORS.ink,
                }}
              >
                {gapLine}
              </span>
            )}

            <span style={{ fontSize: 20, color: OG_COLORS.ink2 }}>
              Costo viable {fmtMilMillones(ssi.monto_viable)} a actualizado{" "}
              {fmtMilMillones(ssi.costo_actualizado)}
              {ssi.variacion_costo_pct !== null
                ? ` (${ssi.variacion_costo_pct >= 0 ? "+" : ""}${ssi.variacion_costo_pct.toFixed(1)}%)`
                : ""}
            </span>
          </div>
        ) : env?.summary ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <span
              style={{
                fontSize: 84,
                fontWeight: 600,
                lineHeight: 1,
                color: OG_COLORS.accent,
              }}
            >
              {fmtPct(env.summary.avance_pct)}
            </span>
            <span style={{ fontSize: 24, color: OG_COLORS.ink2 }}>
              Avance {DEFAULT_YEAR} · {fmtMilMillones(env.summary.fases.saldo_por_devengar)}{" "}
              por gastar (PIM {fmtMilMillones(env.summary.pim)})
            </span>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <span style={{ fontSize: 40, fontWeight: 600 }}>
              Ficha de obra verificable
            </span>
            <span style={{ fontSize: 22, color: OG_COLORS.ink2 }}>
              Seguimiento SIAF e Invierte.pe SSI al centavo.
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
            {ssi?.departamento ? `${displayName(ssi.departamento)} · ` : ""}
            amigable.crafter.ing/cui/{cui}
          </span>
          <span>MEF SIAF e Invierte.pe · no oficial</span>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}

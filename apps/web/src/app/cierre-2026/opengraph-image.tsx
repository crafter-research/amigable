import { ImageResponse } from "next/og";
import { compactEntityLabel } from "@/lib/display";
import {
  diasRestantes,
  fmtFechaCorte,
  fmtMilMillones,
  fmtPct,
  type SummaryLike,
} from "@/lib/format";
import { OG_COLORS, loadOgFonts, truncateOg } from "@/lib/og/theme";
import { getCierreDataset, getLiveSnapshot } from "@/lib/server/data";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const revalidate = 3600;
export const alt = "Cierre 2026: cuánto dinero queda sin gastar en el Perú";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const fonts = await loadOgFonts();
  const cierre = getCierreDataset();
  const snap = getLiveSnapshot();
  const nat = (snap.national_diario as { summary: SummaryLike }).summary;
  const dias = diasRestantes(cierre.as_of);

  const topSector = cierre.ministerios[0];
  const laggingGore = [...cierre.gores].sort(
    (a, b) => (a.avance_pct ?? 999) - (b.avance_pct ?? 999),
  )[0];
  const topMuni = cierre.municipalidades[0];

  const cards = [
    {
      label: "SECTOR CON MÁS SALDO",
      name: topSector ? truncateOg(compactEntityLabel(topSector.nombre), 24) : "-",
      stat: topSector ? fmtMilMillones(topSector.saldo) : "-",
      pct: topSector?.avance_pct ?? 0,
      tone: OG_COLORS.ink,
      bar: OG_COLORS.accent,
    },
    {
      label: "GORE CON MENOR AVANCE",
      name: laggingGore
        ? truncateOg(compactEntityLabel(laggingGore.nombre), 24)
        : "-",
      stat: laggingGore ? fmtPct(laggingGore.avance_pct) : "-",
      pct: laggingGore?.avance_pct ?? 0,
      tone: OG_COLORS.brassInk,
      bar: OG_COLORS.brass,
    },
    {
      label: "MUNICIPALIDAD CON MÁS SALDO",
      name: topMuni ? truncateOg(compactEntityLabel(topMuni.nombre), 24) : "-",
      stat: topMuni ? fmtMilMillones(topMuni.saldo) : "-",
      pct: topMuni?.avance_pct ?? 0,
      tone: OG_COLORS.ink,
      bar: OG_COLORS.accent,
    },
  ];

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
          borderTop: `8px solid ${OG_COLORS.accent}`,
          padding: "46px 60px 42px 60px",
          fontFamily: "Geist",
          color: OG_COLORS.ink,
        }}
      >
        {/* Row 1 */}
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
            Corte SIAF {fmtFechaCorte(cierre.as_of)}
          </span>
        </div>

        {/* Row 2: Headline */}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span
            style={{
              fontFamily: "Geist Mono",
              fontSize: 18,
              fontWeight: 500,
              color: OG_COLORS.brassInk,
              letterSpacing: "0.06em",
            }}
          >
            CIERRE FISCAL {cierre.year}
          </span>
          <div
            style={{
              fontSize: 58,
              fontWeight: 600,
              letterSpacing: "-0.04em",
              lineHeight: 1.05,
              display: "flex",
            }}
          >
            {fmtMilMillones(nat.fases.saldo_por_devengar, { long: true })} sin
            gastar
          </div>
          <div style={{ fontSize: 26, color: OG_COLORS.ink2, display: "flex" }}>
            {dias !== null && dias > 0
              ? `A ${dias} días del cierre · ${fmtPct(nat.avance_pct)} ejecutado en todo el Estado`
              : `${fmtPct(nat.avance_pct)} ejecutado en todo el Estado`}
          </div>
        </div>

        {/* Row 3: 3 Highlight Cards */}
        <div style={{ display: "flex", gap: 18 }}>
          {cards.map((c) => (
            <div
              key={c.label}
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 12,
                backgroundColor: OG_COLORS.card,
                border: `1.5px solid ${OG_COLORS.rule}`,
                borderRadius: 16,
                padding: 22,
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span
                  style={{
                    fontFamily: "Geist Mono",
                    fontSize: 13,
                    fontWeight: 500,
                    color: OG_COLORS.ink3,
                  }}
                >
                  {c.label}
                </span>
                <span
                  style={{
                    fontSize: 21,
                    fontWeight: 600,
                    color: OG_COLORS.ink,
                    lineHeight: 1.2,
                  }}
                >
                  {c.name}
                </span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <span
                  style={{
                    fontSize: 34,
                    fontWeight: 600,
                    letterSpacing: "-0.03em",
                    color: c.tone,
                  }}
                >
                  {c.stat}
                </span>
                <div
                  style={{
                    width: "100%",
                    height: 10,
                    borderRadius: 999,
                    backgroundColor: OG_COLORS.well,
                    display: "flex",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${Math.min(100, Math.max(4, c.pct))}%`,
                      height: "100%",
                      backgroundColor: c.bar,
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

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
          <span>amigable.crafter.ing/cierre-2026</span>
          <span>MEF SIAF e Invierte.pe · proyecto no oficial</span>
        </div>
      </div>
    ),
    { ...size, fonts },
  );
}

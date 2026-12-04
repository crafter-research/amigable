import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import snapshotData from "@/data/live-snapshot.json";
import { fmtFechaCorte, fmtPct, pipelineSegments } from "@/lib/format";

export const runtime = "nodejs";
export const alt = "amigable: Consulta Amigable, por fin amigable";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const SEGMENT_HEX: Record<string, string> = {
  girado: "#1B6B4A",
  devengado_sin_girar: "#6EA68E",
  comprometido_sin_devengar: "#B87B18",
  comp_anual_sin_mensual: "#D6AE68",
  certificado_sin_comprometer: "#C4BEB6",
  por_certificar: "#E3DDD4",
};

export default async function OpenGraphImage() {
  const fontsDir = join(process.cwd(), "src", "assets", "fonts");
  const [geistRegular, geistSemiBold, geistMono] = await Promise.all([
    readFile(join(fontsDir, "Geist-Regular.ttf")),
    readFile(join(fontsDir, "Geist-SemiBold.ttf")),
    readFile(join(fontsDir, "GeistMono-Medium.ttf")),
  ]);

  const nat = snapshotData.national_diario;
  const pipe = pipelineSegments(nat.summary);
  const avance = fmtPct(nat.summary?.avance_pct);
  const corte = fmtFechaCorte(snapshotData.as_of_diario, true);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#F3F0EB",
          color: "#1A1816",
          padding: "54px 64px",
          fontFamily: "Geist",
          borderTop: "8px solid #1B6B4A",
        }}
      >
        {/* Main 60/40 split */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 44,
            flex: 1,
          }}
        >
          {/* Left 60% */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: 24,
              width: "58%",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <svg width="42" height="42" viewBox="0 0 64 64">
                <rect
                  x="6"
                  y="6"
                  width="52"
                  height="52"
                  rx="12"
                  fill="none"
                  stroke="#1A1816"
                  strokeWidth="5.5"
                />
                <rect x="17" y="19" width="30" height="6" rx="2" fill="#1A1816" />
                <rect
                  x="17"
                  y="29"
                  width="23"
                  height="6"
                  rx="2"
                  fill="#1A1816"
                  opacity="0.6"
                />
                <rect x="17" y="39" width="16" height="6" rx="2" fill="#1B6B4A" />
                <circle cx="44" cy="42" r="3.6" fill="#B87B18" />
              </svg>
              <span
                style={{
                  fontSize: 30,
                  fontWeight: 600,
                  letterSpacing: "-0.045em",
                }}
              >
                amigable
              </span>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                fontSize: 72,
                fontWeight: 600,
                lineHeight: 1.02,
                letterSpacing: "-0.045em",
              }}
            >
              <span>Consulta Amigable,</span>
              <span style={{ color: "#1B6B4A" }}>por fin amigable.</span>
            </div>

            <div
              style={{
                display: "flex",
                fontSize: 26,
                fontWeight: 400,
                color: "#4F4943",
                lineHeight: 1.35,
              }}
            >
              El presupuesto del Perú al centavo. Web citable, CLI y 10 tools
              MCP.
            </div>
          </div>

          {/* Right 40% live proof card */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              width: "39%",
              background: "#FCFBF8",
              border: "1.5px solid #E3DDD4",
              borderRadius: 20,
              padding: "32px 32px",
              gap: 20,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: 16,
                color: "#6B645C",
              }}
            >
              <span>Perú · 2026</span>
              <span style={{ color: "#1B6B4A", fontFamily: "GeistMono" }}>
                Corte {corte}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span
                style={{
                  fontSize: 96,
                  fontWeight: 600,
                  lineHeight: 1,
                  letterSpacing: "-0.045em",
                  color: "#1B6B4A",
                }}
              >
                {avance}
              </span>
              <span style={{ fontSize: 21, color: "#4F4943" }}>
                del presupuesto 2026 ejecutado
              </span>
            </div>

            <div
              style={{
                display: "flex",
                width: "100%",
                height: 16,
                borderRadius: 999,
                overflow: "hidden",
                background: "#EBE6DF",
              }}
            >
              {pipe.valid &&
                pipe.segments.map((seg) => (
                  <div
                    key={seg.key}
                    style={{
                      width: `${seg.pct}%`,
                      height: "100%",
                      background: SEGMENT_HEX[seg.key] ?? "#1B6B4A",
                    }}
                  />
                ))}
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 15,
                color: "#6B645C",
                fontFamily: "GeistMono",
              }}
            >
              <span>3,177 entidades</span>
              <span>7 tools MCP</span>
            </div>
          </div>
        </div>

        {/* Bottom bar with dark terminal pill */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: 22,
            borderTop: "1.5px solid #E3DDD4",
          }}
        >
          <span
            style={{
              fontSize: 18,
              color: "#6B645C",
              fontFamily: "GeistMono",
            }}
          >
            amigable.crafter.ing · Crafter Research (no oficial)
          </span>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              background: "#181715",
              color: "#ECE8E1",
              borderRadius: 10,
              padding: "10px 18px",
              fontSize: 18,
              fontFamily: "GeistMono",
            }}
          >
            <span style={{ color: "#3DBB85" }}>$</span>
            <span>npx amigable avance minsa</span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        {
          name: "Geist",
          data: geistRegular,
          style: "normal",
          weight: 400,
        },
        {
          name: "Geist",
          data: geistSemiBold,
          style: "normal",
          weight: 600,
        },
        {
          name: "GeistMono",
          data: geistMono,
          style: "normal",
          weight: 500,
        },
      ],
    },
  );
}

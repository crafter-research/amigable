import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OG_COLORS, loadOgFonts, truncateOg } from "@/lib/og/theme";
import { AMIGABLE_VERSION, PACKAGE_ROOT } from "@amigable/core";
import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const revalidate = 3600;
export const alt =
  "Changelog y releases de amigable · Consulta Amigable, por fin amigable";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function parseLatestChangelog(): {
  version: string;
  date: string;
  bullets: string[];
  totalReleases: number;
} {
  const candidates = [
    join(PACKAGE_ROOT, "CHANGELOG.md"),
    join(process.cwd(), "..", "..", "CHANGELOG.md"),
    join(process.cwd(), "CHANGELOG.md"),
  ];
  const file = candidates.find((p) => existsSync(p));
  if (!file) {
    return {
      version: `v${AMIGABLE_VERSION}`,
      date: "2026-12-04",
      bullets: [
        "Consultas presupuestales al centavo exacto del MEF / SIAF",
        "Servidor MCP 2026-07-28 + 10 tools read-only + Skills over MCP",
        "Páginas citables por entidad y obra (CUI) con OG dinámicos",
      ],
      totalReleases: 1,
    };
  }
  const md = readFileSync(file, "utf8");
  const matches = [...md.matchAll(/^## \[([^\]]+)\](?:\s*-\s*([^\n]+))?/gm)];
  const totalReleases = matches.length;
  const first = matches[0];
  if (!first || first.index === undefined) {
    return {
      version: `v${AMIGABLE_VERSION}`,
      date: "2026-12-04",
      bullets: [],
      totalReleases,
    };
  }
  const version = first[1]?.startsWith("v")
    ? first[1]
    : `v${first[1] ?? AMIGABLE_VERSION}`;
  const date = (first[2] ?? "").trim();
  const bodyStart = first.index + first[0].length;
  const bodyEnd = matches[1]?.index ?? md.length;
  const section = md.slice(bodyStart, bodyEnd);
  const bullets = section
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("- "))
    .map((l) =>
      l
        .slice(2)
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .trim(),
    )
    .slice(0, 3)
    .map((b) => truncateOg(b, 92));

  return { version, date, bullets, totalReleases };
}

export default async function Image() {
  const fonts = await loadOgFonts();
  const info = parseLatestChangelog();

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: OG_COLORS.paper,
        borderTop: `8px solid ${OG_COLORS.accent}`,
        padding: "48px 64px 42px 64px",
        fontFamily: "Geist",
        color: OG_COLORS.ink,
      }}
    >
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
            <rect
              x="3"
              y="3.5"
              width="10"
              height="2"
              rx="1"
              fill={OG_COLORS.paper}
            />
            <rect
              x="3"
              y="7"
              width="7.2"
              height="2"
              rx="1"
              fill={OG_COLORS.paper}
            />
            <rect
              x="3"
              y="10.5"
              width="4.5"
              height="2"
              rx="1"
              fill={OG_COLORS.brass}
            />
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
          {info.totalReleases} releases publicados · npm + GitHub + MCP
        </span>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <span
            style={{
              fontFamily: "Geist Mono",
              fontSize: 26,
              fontWeight: 600,
              color: OG_COLORS.paper,
              backgroundColor: OG_COLORS.accent,
              padding: "8px 18px",
              borderRadius: 10,
            }}
          >
            {info.version}
          </span>
          <span
            style={{
              fontSize: 54,
              fontWeight: 600,
              letterSpacing: "-0.035em",
              lineHeight: 1.05,
            }}
          >
            Changelog y releases
          </span>
        </div>
        <span style={{ fontSize: 22, color: OG_COLORS.ink2 }}>
          Actualizaciones verificadas del CLI, servidor MCP 2026-07-28 y
          plataforma web{info.date ? ` · ${info.date}` : ""}.
        </span>
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 12,
          backgroundColor: OG_COLORS.surface,
          border: `1.5px solid ${OG_COLORS.rule}`,
          borderRadius: 14,
          padding: "22px 26px",
        }}
      >
        {info.bullets.map((b, idx) => (
          <div
            key={`${idx}-${b.slice(0, 16)}`}
            style={{ display: "flex", alignItems: "flex-start", gap: 14 }}
          >
            <span
              style={{
                fontFamily: "Geist Mono",
                fontSize: 20,
                fontWeight: 600,
                color: OG_COLORS.accent,
                lineHeight: 1.35,
              }}
            >
              +
            </span>
            <span
              style={{
                fontSize: 21,
                color: OG_COLORS.ink,
                lineHeight: 1.35,
              }}
            >
              {b}
            </span>
          </div>
        ))}
      </div>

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
        <span>amigable.crafter.ing/changelog</span>
        <span>MEF SIAF · Crafter Research</span>
      </div>
    </div>,
    { ...size, fonts },
  );
}

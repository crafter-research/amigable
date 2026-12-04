import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const OG_COLORS = {
  paper: "#F3F0EB",
  card: "#FCFBF8",
  well: "#EBE6DF",
  ink: "#1A1816",
  ink2: "#4F4943",
  ink3: "#6B645C",
  rule: "#E3DDD4",
  accent: "#1B6B4A",
  brass: "#B87B18",
  brassInk: "#8A5A0E",
} as const;

export const SEGMENT_HEX: Record<string, string> = {
  girado: "#1B6B4A",
  devengado_sin_girar: "#62A388",
  comprometido_sin_devengar: "#B87B18",
  comp_anual_sin_mensual: "#D6AE68",
  certificado_sin_comprometer: "#9C948B",
  por_certificar: "#DED7CC",
};

let cachedFonts: Array<{
  name: string;
  data: Buffer;
  style: "normal";
  weight: 400 | 500 | 600;
}> | null = null;

export async function loadOgFonts() {
  if (cachedFonts) return cachedFonts;
  const fontsDir = join(process.cwd(), "src", "assets", "fonts");
  const [geistRegular, geistSemiBold, geistMono] = await Promise.all([
    readFile(join(fontsDir, "Geist-Regular.ttf")),
    readFile(join(fontsDir, "Geist-SemiBold.ttf")),
    readFile(join(fontsDir, "GeistMono-Medium.ttf")),
  ]);
  cachedFonts = [
    { name: "Geist", data: geistRegular, style: "normal", weight: 400 },
    { name: "Geist", data: geistSemiBold, style: "normal", weight: 600 },
    { name: "Geist Mono", data: geistMono, style: "normal", weight: 500 },
  ];
  return cachedFonts;
}

export function truncateOg(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1).trimEnd()}...`;
}

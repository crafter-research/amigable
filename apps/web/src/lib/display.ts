const MINOR_WORDS = new Set([
  "de",
  "del",
  "la",
  "las",
  "los",
  "el",
  "y",
  "e",
  "en",
  "al",
  "a",
  "por",
  "para",
  "con",
  "sin",
]);

const UPPER_ACRONYMS = new Set([
  "MINSA",
  "MINEDU",
  "MEF",
  "MTC",
  "PCM",
  "MIDIS",
  "MIDAGRI",
  "MININTER",
  "MINDEF",
  "MINAM",
  "MINEM",
  "MINCUL",
  "MIMP",
  "MTPE",
  "MVCS",
  "MML",
  "GORE",
  "OECE",
  "OSCE",
  "SUNAT",
  "RENIEC",
  "ONPE",
  "JNE",
  "SIS",
  "INS",
  "INEN",
  "INPE",
  "SUNARP",
  "SUNEDU",
  "SUSALUD",
  "ATU",
  "SUTRAN",
  "SENASA",
  "SERFOR",
  "OEFA",
  "SERNANP",
  "DEVIDA",
  "CEPLAN",
  "PRONIED",
  "PRONIS",
  "PRONABEC",
  "PAE",
  "CUI",
  "SIAF",
  "UEI",
  "OPMI",
  "UF",
  "II",
  "III",
  "IV",
  "I",
  "V",
]);

function smartTitleCase(raw: string): string {
  const words = raw
    .trim()
    .replace(/\s+/g, " ")
    .split(" ");
  return words
    .map((w, idx) => {
      const bare = w.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ0-9]/g, "").toUpperCase();
      if (UPPER_ACRONYMS.has(bare)) return w.toUpperCase();
      const lower = w.toLowerCase();
      if (idx > 0 && MINOR_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

/** Human-friendly entity display name from uppercase MEF labels. */
export function displayName(raw: string): string {
  const cleaned = raw
    .replace(/^\d{1,3}:\s*/, "")
    .replace(/,/g, ", ")
    .replace(/^M\.\s+DE\s+/i, "Ministerio de ")
    .replace(/^M\.\s+DEL\s+/i, "Ministerio del ")
    .replace(/^GOBIERNO REGIONAL DEL DEPARTAMENTO DE\s+/i, "Gobierno Regional de ")
    .replace(
      /^GOBIERNO REGIONAL DE LA PROVINCIA CONSTITUCIONAL DEL\s+/i,
      "Gobierno Regional del ",
    )
    .replace(/^U\.N\.\s+/i, "Universidad Nacional ")
    .replace(/\bCUZCO\b/gi, "Cusco")
    .trim();
  return smartTitleCase(cleaned);
}

/** Compact display name for tight 3-column OG cards. */
export function compactEntityLabel(raw: string): string {
  const clean = displayName(raw);
  if (/^Municipalidad Metropolitana de Lima$/i.test(clean)) {
    return "MML Lima";
  }
  return clean
    .replace(/^Gobierno Regional del /i, "GORE ")
    .replace(/^Gobierno Regional de /i, "GORE ")
    .replace(/^Municipalidad Provincial de /i, "MP ")
    .replace(/^Municipalidad Distrital de /i, "MD ");
}

/** Readable sentence case for ALL-CAPS Invierte.pe public-work titles. */
export function sentenceCaseObra(raw: string): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const lower = clean.toLowerCase();
  const base = lower.charAt(0).toUpperCase() + lower.slice(1);
  return base
    .replace(/\bcusco\b/gi, "Cusco")
    .replace(/\blima\b/gi, "Lima")
    .replace(/\barequipa\b/gi, "Arequipa")
    .replace(/\bpiura\b/gi, "Piura")
    .replace(/\bcallao\b/gi, "Callao")
    .replace(/\bperu\b/gi, "Perú")
    .replace(/\bi\.e\.?\b/gi, "I.E.")
    .replace(/\bc\.p\.?\b/gi, "C.P.");
}

export function kindLabel(kind: string): string {
  const map: Record<string, string> = {
    nivel: "Nivel de gobierno",
    sector: "Sector nacional",
    pliego: "Pliego nacional",
    gobierno_regional: "Gobierno regional",
    ejecutora: "Unidad ejecutora",
    municipalidad: "Municipalidad",
    mancomunidad: "Mancomunidad",
    agregado_municipal: "Agregado municipal",
    territorio: "Territorio (3 niveles)",
  };
  return map[kind] ?? kind;
}

export function scopeToSlug(scope: "todo" | "actividades" | "proyectos"): string {
  if (scope === "actividades") return "actividades";
  if (scope === "proyectos") return "obras";
  return "todo";
}

export function slugToScope(
  raw: string | null | undefined,
): "todo" | "actividades" | "proyectos" {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "actividades") return "actividades";
  if (v === "obras" || v === "proyectos") return "proyectos";
  return "todo";
}

export const CUELLO_COPY: Record<string, string> = {
  por_certificar: "sin certificar (requerimientos pendientes)",
  certificado_sin_comprometer:
    "certificados sin comprometer (selección o contratos pendientes)",
  comprometido_sin_devengar:
    "comprometidos sin devengar (entregas, valorizaciones o conformidad pendiente)",
};

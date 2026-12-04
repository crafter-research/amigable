#!/usr/bin/env bun
/**
 * Harvests all official Peruvian province names (196 provinces) from MEF Consulta Amigable
 * (1 GET per department = 25 GETs total) and enriches `data/catalog-2026.json`:
 *   1. Populates `provincia` on all 1,892 `MUNI.*` entities.
 *   2. Adds all 196 province-level municipal aggregates `MUNIS.<dep>.<prov>`
 *      (e.g. `MUNIS.10.05` = Municipalidades de la Provincia de Huamalíes, Huánuco)
 *      with deterministic params `{ "1": "M", "37": "M", "5": dep, "6": prov }`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CatalogEntity,
  type CatalogSnapshot,
  MefTransport,
  PACKAGE_ROOT,
  formatCentavos,
} from "../packages/core/src/index.ts";

function stripCodePrefix(label: string, code: string): string {
  const idx = label.indexOf(":");
  if (idx >= 0) {
    const left = label.slice(0, idx).trim();
    if (left === code || left.endsWith(`-${code}`) || /^\d+$/.test(left)) {
      return label.slice(idx + 1).trim();
    }
  }
  return label.trim();
}

function normKey(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const catalogPath = join(PACKAGE_ROOT, "data", "catalog-2026.json");
const catalog = JSON.parse(
  readFileSync(catalogPath, "utf8"),
) as CatalogSnapshot;
const year = catalog.year || 2026;
const transport = new MefTransport({ minIntervalMs: 350 });

// Collect the 25 departments from existing MUNIS.<dep> entities
const depEntities = catalog.entities.filter(
  (e) => e.kind === "agregado_municipal" && e.departamento_code,
);
console.error(
  `[provinces] Fetching provinces for ${depEntities.length} departments (${year})...`,
);

const provNames = new Map<
  string,
  {
    depCode: string;
    depName: string;
    provCode: string;
    provName: string;
    labelMef: string;
    pimRef: string;
  }
>();

for (const dep of depEntities) {
  const depCode = dep.departamento_code;
  if (!depCode) continue;
  const depName = dep.departamento ?? dep.nombre;
  const url = `https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=M&37=M&5=${depCode}&6=&y=${year}&ap=ActProy&cpage=1&psize=200`;
  const res = await transport.fetchParsedPage(url, { year, noCache: true });
  for (const row of res.parsed.rows) {
    const provCode = row.code.padStart(2, "0");
    const provName = stripCodePrefix(row.label, row.code);
    const key = `${depCode}.${provCode}`;
    provNames.set(key, {
      depCode,
      depName,
      provCode,
      provName,
      labelMef: row.label,
      pimRef: formatCentavos(row.pim_c ?? 0),
    });
  }
}

console.error(
  `[provinces] Harvested ${provNames.size} official MEF provinces.`,
);

// 1. Update `provincia` on all existing MUNI.* entities and strip any previous MUNIS.<dep>.<prov>
let updatedMunis = 0;
const baseEntities = catalog.entities.filter(
  (e) => e.kind !== "provincia_municipal",
);
for (const e of baseEntities) {
  if (e.kind === "municipalidad" && e.departamento_code && e.provincia_code) {
    const info = provNames.get(`${e.departamento_code}.${e.provincia_code}`);
    if (info) {
      e.provincia = info.provName;
      updatedMunis++;
    }
  }
}

// 2. Count municipalidades per province to enrich names/aliases cleanly
const muniCountByProv = new Map<string, number>();
for (const e of baseEntities) {
  if (e.kind === "municipalidad" && e.departamento_code && e.provincia_code) {
    const key = `${e.departamento_code}.${e.provincia_code}`;
    muniCountByProv.set(key, (muniCountByProv.get(key) ?? 0) + 1);
  }
}

// 3. Build 196 MUNIS.<dep>.<prov> province aggregate entities
const provEntities: CatalogEntity[] = [...provNames.values()]
  .sort((a, b) =>
    `${a.depCode}.${a.provCode}`.localeCompare(`${b.depCode}.${b.provCode}`),
  )
  .map((p) => {
    const provNorm = normKey(p.provName);
    const depNorm = normKey(p.depName);
    const aliases = new Set<string>([
      `munis.${p.depCode}.${p.provCode}`,
      `munis ${provNorm}`,
      `municipalidades ${provNorm}`,
      `municipalidades de ${provNorm}`,
      `municipalidades de la provincia de ${provNorm}`,
      `provincia ${provNorm}`,
      `provincia de ${provNorm}`,
      `${provNorm} ${depNorm}`,
      `${p.depCode}${p.provCode}`,
    ]);
    // Only add bare province name alias when it doesn't collide with department name (e.g. Huamalies != Huanuco)
    if (provNorm !== depNorm) {
      aliases.add(provNorm);
    }
    return {
      id: `MUNIS.${p.depCode}.${p.provCode}`,
      kind: "provincia_municipal",
      code: `${p.depCode}.${p.provCode}`,
      label_mef: `${p.depCode}${p.provCode}: MUNICIPALIDADES DE LA PROVINCIA DE ${p.provName} (${p.depName})`,
      nombre: `MUNICIPALIDADES DE LA PROVINCIA DE ${p.provName} (${p.depName})`,
      params: { "1": "M", "37": "M", "5": p.depCode, "6": p.provCode },
      aliases: [...aliases],
      nivel: "M",
      departamento_code: p.depCode,
      departamento: p.depName,
      provincia_code: p.provCode,
      provincia: p.provName,
      pim_ref: p.pimRef,
    };
  });

catalog.entities = [...baseEntities, ...provEntities];
catalog.counts = {
  ...catalog.counts,
  provincias_municipales: provEntities.length,
};

writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
console.log(
  JSON.stringify(
    {
      ok: true,
      provinces_harvested: provEntities.length,
      municipalidades_enriched: updatedMunis,
      total_entities: catalog.entities.length,
      huamalies: provEntities.find((e) => e.id === "MUNIS.10.05"),
      huamalies_munis: muniCountByProv.get("10.05"),
    },
    null,
    2,
  ),
);

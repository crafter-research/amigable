#!/usr/bin/env bun
/**
 * Harvests historical Unidades Ejecutoras (Gobierno Nacional 1=E and Regional 1=R)
 * across 2016-2025 that are no longer present in the 2026 catalog snapshot,
 * recording their exact `active_years: [firstYear, lastYear]` and curated
 * `replaced_by` links (e.g. Qali Warma UE.1456 -> PAE UE.1786).
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { MefTransport } from "../packages/core/src/index.ts";
import type {
  CatalogEntity,
  CatalogSnapshot,
} from "../packages/core/src/types.ts";

const CURATED_REPLACEMENTS: Record<string, { id: string; note: string }> = {
  "UE.1456": {
    id: "UE.1786",
    note: "Qali Warma (2016-2024) fue reemplazado por Wasi Mikuna / Programa de Alimentación Escolar (PAE, UE.1786).",
  },
  "UE.1690": {
    id: "E.40.040",
    note: "MIDIS - Progresa consolidó temporalmente el PIA 2020 de Pensión 65, Juntos y Contigo; desde 2021 cada programa ejecuta en su propia UE.",
  },
};

const CURATED_HISTORICAL_NAMES: Record<string, string[]> = {
  "UE.1456": ["QALI WARMA", "WASI MIKUNA"],
};

async function main() {
  const catalogPath = resolve(import.meta.dir, "../data/catalog-2026.json");
  const catalog = JSON.parse(
    readFileSync(catalogPath, "utf8"),
  ) as CatalogSnapshot;

  // Keep only non-historical base 2026 entities before re-merging historical records
  const baseEntities = catalog.entities.filter((e) => !e.historical);
  const existingIds = new Set(baseEntities.map((e) => e.id));

  const transport = new MefTransport({ minIntervalMs: 350 });
  const seenHistorical = new Map<
    string,
    {
      id: string;
      code: string;
      nivel: "E" | "R";
      label_mef: string;
      nombre: string;
      firstYear: number;
      lastYear: number;
      lastPim: string;
      aliases: Set<string>;
    }
  >();

  const years = [2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
  for (const year of years) {
    for (const nivel of ["E", "R"] as const) {
      const url = `https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=${nivel}&4=&y=${year}&ap=ActProy&cpage=1&psize=1000`;
      const page = await transport.fetchParsedPage(url, { year });
      const rows = page.parsed.rows;

      let addedThisPass = 0;
      for (const r of rows) {
        const secEjec = r.code.trim();
        const id = `UE.${secEjec}`;
        if (existingIds.has(id)) continue;

        // MEF ejecutora labels are "007-1456: PROGRAMA NACIONAL..."
        const nombre = r.label
          .replace(/^\d+-\d+:\s*/, "")
          .replace(/^\d+:\s*/, "")
          .trim();
        const pimStr = r.pim_c !== null ? (r.pim_c / 100).toFixed(2) : "0.00";

        const prev = seenHistorical.get(id);
        if (!prev) {
          seenHistorical.set(id, {
            id,
            code: secEjec,
            nivel,
            label_mef: r.label,
            nombre: nombre || r.label,
            firstYear: year,
            lastYear: year,
            lastPim: pimStr,
            aliases: new Set(nombre ? [nombre] : []),
          });
          addedThisPass++;
        } else {
          prev.firstYear = Math.min(prev.firstYear, year);
          if (nombre) prev.aliases.add(nombre);
          if (year >= prev.lastYear) {
            prev.lastYear = year;
            prev.label_mef = r.label;
            prev.nombre = nombre || prev.nombre;
            prev.lastPim = pimStr;
          }
        }
      }
      console.log(
        `[hist] ${year} nivel=${nivel}: ${rows.length} UEs scanned (+${addedThisPass} new historical)`,
      );
    }
  }

  const historicalEntities: CatalogEntity[] = [...seenHistorical.values()]
    .sort((a, b) => Number(a.code) - Number(b.code))
    .map((h) => {
      const mergedAliases = new Set<string>([
        ...[...h.aliases].filter((a) => a !== h.nombre),
        ...(CURATED_HISTORICAL_NAMES[h.id] ?? []),
      ]);
      return {
        id: h.id,
        kind: "ejecutora" as const,
        code: h.code,
        label_mef: h.label_mef,
        nombre: h.nombre,
        params: { "1": h.nivel, "4": h.code },
        nivel: h.nivel,
        sec_ejec: h.code,
        pim_ref: h.lastPim,
        historical: true,
        active_years: [h.firstYear, h.lastYear] as [number, number],
        ...(CURATED_REPLACEMENTS[h.id]
          ? { replaced_by: CURATED_REPLACEMENTS[h.id] }
          : {}),
        ...(mergedAliases.size > 0
          ? { historical_aliases: [...mergedAliases] }
          : {}),
      };
    });

  catalog.entities = [...baseEntities, ...historicalEntities];
  catalog.counts.ejecutoras_historicas = historicalEntities.length;

  writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
  console.log(
    `[hist] Added ${historicalEntities.length} historical UEs (2016-2025). Total catalog entities: ${catalog.entities.length}`,
  );
  const qw = historicalEntities.find((e) => e.id === "UE.1456");
  const prog = historicalEntities.find((e) => e.id === "UE.1690");
  console.log("[hist] Spot check Qali Warma:", qw);
  console.log("[hist] Spot check Progresa:", prog);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

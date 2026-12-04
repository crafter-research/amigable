#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  PACKAGE_ROOT,
  compareEntities,
  loadCatalog,
  queryBudget,
  querySeries,
} from "../packages/core/src/index.ts";

const outDir = join(PACKAGE_ROOT, "apps", "web", "src", "data");

console.error(
  "[web-snapshot] Building compact browser entity index (3,177 entities)...",
);
const catalog = loadCatalog(2026);
const entityIndex = catalog.entities.map((e) => ({
  id: e.id,
  nombre: e.nombre,
  kind: e.kind,
  departamento: e.departamento ?? null,
  ruc: e.ruc ?? null,
  aliases: [e.sec_ejec, e.ubigeo, e.pliego].filter(Boolean) as string[],
}));
writeFileSync(
  join(outDir, "entity-index.json"),
  JSON.stringify({
    year: catalog.year,
    as_of: catalog.as_of,
    counts: catalog.counts,
    entities: entityIndex,
  }),
  "utf8",
);

console.error("[web-snapshot] Fetching Total Nacional (diario + mensual)...");
const [nationalDiario, nationalMensual] = await Promise.all([
  queryBudget({ year: 2026, source: "diario", by: "nivel", top: 10 }),
  queryBudget({ year: 2026, source: "mensual", by: "nivel", top: 10 }),
]);

const featuredIds = [
  "E.11.011", // MINSA
  "E.10.010", // MINEDU
  "E.36.036", // MTC
  "MUNI.301250", // MML
  "MUNI.300684", // MP Cusco
  "R.99.446", // GORE Cusco
];

const featured: Record<string, Awaited<ReturnType<typeof queryBudget>>> = {};
for (const id of featuredIds) {
  console.error(`[web-snapshot] Fetching featured entity ${id}...`);
  featured[id] = await queryBudget({
    entity: id,
    year: 2026,
    source: "diario",
    by: "generica",
    top: 15,
  });
}

console.error(
  "[web-snapshot] Fetching comparison (MINSA, MINEDU, MTC by categoria)...",
);
const defaultCompare = await compareEntities({
  entities: ["E.11.011", "E.10.010", "E.36.036"],
  year: 2026,
  source: "diario",
  by: "categoria",
  sort: "-avance",
  top: 10,
});

console.error(
  "[web-snapshot] Fetching 2020-2026 annual series (Total Nacional + MINSA)...",
);
const nationalSeries = await querySeries({
  from: 2020,
  to: 2026,
  freq: "anual",
  source: "diario",
});
const minsaSeries = await querySeries({
  entity: "E.11.011",
  from: 2020,
  to: 2026,
  freq: "anual",
  source: "diario",
});

const snapshot = {
  generated_at: new Date().toISOString(),
  as_of_diario: nationalDiario.provenance.as_of,
  as_of_mensual: nationalMensual.provenance.as_of,
  counts: catalog.counts,
  total_entities: catalog.entities.length,
  national_diario: nationalDiario,
  national_mensual: nationalMensual,
  featured,
  default_compare: defaultCompare,
  national_series: nationalSeries,
  minsa_series: minsaSeries,
};

writeFileSync(
  join(outDir, "live-snapshot.json"),
  JSON.stringify(snapshot, null, 2),
  "utf8",
);
console.error(
  `[web-snapshot] Done: diario=${snapshot.as_of_diario}, mensual=${snapshot.as_of_mensual}, featured=${Object.keys(featured).length}`,
);

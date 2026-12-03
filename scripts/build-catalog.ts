#!/usr/bin/env bun
import { join } from "node:path";
import {
  MefTransport,
  PACKAGE_ROOT,
  syncCatalogSnapshot,
} from "../packages/core/src/index.ts";

const year = Number(process.argv[2] ?? "2026");
const outPath = join(PACKAGE_ROOT, "data", `catalog-${year}.json`);

const transport = new MefTransport({ minIntervalMs: 650 });
process.stderr.write(
  `Construyendo snapshot de catálogo MEF ${year} en ${outPath}...\n`,
);

const snap = await syncCatalogSnapshot(transport, year, {
  outputPath: outPath,
  onProgress: (msg) => process.stderr.write(`${msg}\n`),
});

process.stderr.write(
  `\nSnapshot listo: ${snap.entities.length} entidades | corte ${snap.as_of} | paridad pliegos=${snap.integrity.pliegos_parity_ok}\n`,
);
process.stdout.write(
  `${JSON.stringify({ counts: snap.counts, integrity: snap.integrity }, null, 2)}\n`,
);

if (!snap.integrity.pliegos_parity_ok) {
  process.stderr.write(
    "ERROR: paridad de pliegos por sector vs listado plano falló.\n",
  );
  process.exit(5);
}

#!/usr/bin/env bun
import {
  MefTransport,
  getProjectAlerts,
  getProjectByCui,
  loadCatalog,
  queryBudget,
  runDoctor,
  searchEntities,
} from "../packages/core/src/index.ts";

const transport = new MefTransport({ minIntervalMs: 800 });

console.log(
  "1. Running doctor --full (connectivity, col8 sort canary, MINSA monthly parity, MINSA 011 no-collision)...",
);
const doc = await runDoctor({ full: true, year: 2026, transport });
console.log(JSON.stringify(doc, null, 2));
if (!doc.ok) process.exit(1);

console.log("\n2. Checking offline resolver scenarios...");
const cat = loadCatalog(2026, transport);
const cusco = searchEntities(cat, { query: "cusco" });
console.log(
  "cusco territorial_disambiguation:",
  cusco.territorial_disambiguation,
  "candidates:",
  cusco.candidates.map((c) => `${c.id}(${c.kind})`),
);
if (!cusco.territorial_disambiguation || cusco.candidates.length < 3) {
  throw new Error("Expected >=3 territorial candidates for Cusco");
}

console.log(
  "\n3. Live query: Municipalidad Provincial del Cusco proyectos atrasados...",
);
const cuscoAlerts = await getProjectAlerts({
  entity: "municipalidad provincial del cusco",
  year: 2026,
  top: 5,
  transport,
});
console.log(
  `MP Cusco (${cuscoAlerts.entity?.id}): as_of=${cuscoAlerts.provenance.as_of}, inv PIM=${cuscoAlerts.summary?.pim}, avance=${cuscoAlerts.summary?.avance_pct}%, top=${cuscoAlerts.rows.length}, rest=${cuscoAlerts.page.rest ? `${cuscoAlerts.page.rest.rows_omitted} filas` : "null"}`,
);

console.log("\n4. Live query: CUI 2001621 multi-level disaggregation...");
const proj = await getProjectByCui({ cui: "2001621", year: 2026, transport });
console.log(
  `CUI 2001621: niveles=${proj.data?.por_nivel.map((r) => r.code).join(",")}, ejecutoras=${proj.data?.ejecutoras.length}, ssi=${proj.data?.ssi_url}`,
);

console.log("\n5. Live query: MINSA monthly rhythm vs 2025...");
const cmp = await queryBudget({
  entity: "minsa",
  year: 2026,
  by: "mes",
  compareYear: 2025,
  transport,
});
console.log(
  `MINSA 2026 vs 2025: meses=${cmp.compare?.months.length}, warnings=${cmp.warnings.map((w) => w.code).join(",") || "none"}`,
);

console.log("\nSMOKE LIVE: ALL PASS");

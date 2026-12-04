import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { atomicWriteFile } from "./cache.ts";
import { DEFAULT_YEAR, DEPARTAMENTO_META_CODES } from "./dimensions.ts";
import { AmigableError } from "./errors.ts";
import { formatCentavos } from "./parse.ts";
import {
  BASE_ORIGIN,
  NAVEGAR_7_PATH,
  serializeCanonicalParams,
} from "./query.ts";
import type { MefTransport } from "./transport.ts";
import type { CatalogEntity, CatalogSnapshot } from "./types.ts";

function isAmigableRoot(dir: string): boolean {
  const pkgPath = join(dir, "package.json");
  if (
    !existsSync(pkgPath) ||
    !existsSync(join(dir, "data")) ||
    !existsSync(join(dir, "methodology"))
  ) {
    return false;
  }
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as { name?: string };
    return pkg.name === "amigable";
  } catch {
    return false;
  }
}

function findPackageRoot(): string {
  // 1. Search closest ancestor of module URL first (dist/cli.js -> ".."; packages/core/src -> "../../..")
  const here = dirname(fileURLToPath(import.meta.url));
  let cur = here;
  for (let depth = 0; depth < 6; depth++) {
    if (isAmigableRoot(cur)) return cur;
    const parent = resolve(cur, "..");
    if (parent === cur) break;
    cur = parent;
  }
  // 2. Fallback for bundled runtimes (e.g. Next.js/Vercel where webpack embeds build-time /vercel/path0):
  // still strictly requires package.json(name="amigable") + data/ + methodology/ so unrelated dirs never match.
  let cwdCur = process.cwd();
  for (let depth = 0; depth < 5; depth++) {
    if (isAmigableRoot(cwdCur)) return cwdCur;
    const parent = resolve(cwdCur, "..");
    if (parent === cwdCur) break;
    cwdCur = parent;
  }
  return resolve(here, "..");
}

export const PACKAGE_ROOT = findPackageRoot();

const cachedCatalogByKey = new Map<string, CatalogSnapshot>();

export function clearCatalogMemoryCache(): void {
  cachedCatalogByKey.clear();
}

export function loadCatalog(
  year = DEFAULT_YEAR,
  transport?: MefTransport,
): CatalogSnapshot {
  const memKey = `${year}`;
  const memHit = cachedCatalogByKey.get(memKey);
  if (memHit) {
    return memHit;
  }

  // Prefer user-synced cache catalog if present and valid for that year
  if (transport) {
    const syncedPath = transport.cache.catalogPath(year);
    if (existsSync(syncedPath)) {
      try {
        const parsed = JSON.parse(
          readFileSync(syncedPath, "utf8"),
        ) as CatalogSnapshot;
        if (parsed.entities?.length > 0) {
          cachedCatalogByKey.set(memKey, parsed);
          return parsed;
        }
      } catch {
        // fall through to bundled snapshot
      }
    }
  }

  // Fall back cleanly across exact year -> DEFAULT_YEAR -> latest bundled data/catalog-*.json (safe for 2027+ rollover)
  const dataDir = join(PACKAGE_ROOT, "data");
  const exactPath = join(dataDir, `catalog-${year}.json`);
  const defaultPath = join(dataDir, `catalog-${DEFAULT_YEAR}.json`);
  let chosen = existsSync(exactPath)
    ? exactPath
    : existsSync(defaultPath)
      ? defaultPath
      : join(dataDir, "catalog-2026.json");

  if (!existsSync(chosen) && existsSync(dataDir)) {
    const candidates = readdirSync(dataDir)
      .filter((f) => /^catalog-\d{4}\.json$/.test(f))
      .sort()
      .reverse();
    if (candidates[0]) {
      chosen = join(dataDir, candidates[0]);
    }
  }

  if (!existsSync(chosen)) {
    throw new AmigableError({
      code: "INTERNAL_ERROR",
      message: `No se encontró snapshot de catálogo en ${chosen}. Ejecuta "amigable catalog sync".`,
      exitCode: 1,
      nextSteps: [
        {
          why: "Sincronizar el catálogo desde MEF",
          cli: "amigable catalog sync",
        },
      ],
    });
  }

  const snap = JSON.parse(readFileSync(chosen, "utf8")) as CatalogSnapshot;
  cachedCatalogByKey.set(memKey, snap);
  return snap;
}

function stripLeadingCode(label: string): string {
  const idx = label.indexOf(":");
  return idx >= 0 ? label.slice(idx + 1).trim() : label.trim();
}

/**
 * Builds an audited, full-ancestry entity catalog snapshot for a fiscal year.
 * Walks National Sectors (~30 GETs) so every Pliego carries its exact parent Sector (2=),
 * avoiding the silent Pliego 011 collision, and checks count + PIM sum parity against flat 1=E&3=.
 */
export async function syncCatalogSnapshot(
  transport: MefTransport,
  year = DEFAULT_YEAR,
  opts: { outputPath?: string; onProgress?: (msg: string) => void } = {},
): Promise<CatalogSnapshot> {
  const log = opts.onProgress ?? (() => undefined);
  const entities: CatalogEntity[] = [];

  // Static top levels
  entities.push(
    {
      id: "E",
      kind: "nivel",
      code: "E",
      label_mef: "E: GOBIERNO NACIONAL",
      nombre: "GOBIERNO NACIONAL",
      params: { "1": "E" },
      nivel: "E",
    },
    {
      id: "R",
      kind: "nivel",
      code: "R",
      label_mef: "R: GOBIERNOS REGIONALES",
      nombre: "GOBIERNOS REGIONALES",
      params: { "1": "R" },
      nivel: "R",
    },
    {
      id: "M",
      kind: "nivel",
      code: "M",
      label_mef: "M: GOBIERNOS LOCALES",
      nombre: "GOBIERNOS LOCALES",
      params: { "1": "M" },
      nivel: "M",
    },
  );

  // 1. National Sectors (1=E&2=)
  log(`[catalog] Cargando sectores nacionales (${year})...`);
  const secUrl = serializeCanonicalParams({ "1": "E" }, "2", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 1000,
  }).url;
  const secRes = await transport.fetchParsedPage(secUrl, {
    year,
    noCache: true,
  });
  const asOf = secRes.parsed.as_of;

  for (const r of secRes.parsed.rows) {
    entities.push({
      id: `E.${r.code}`,
      kind: "sector",
      code: r.code,
      label_mef: r.label,
      nombre: stripLeadingCode(r.label),
      params: { "1": "E", "2": r.code },
      nivel: "E",
      sector: r.code,
      pim_ref: r.pim_c !== null ? formatCentavos(r.pim_c) : undefined,
    });
  }

  // 2. National Pliegos walked BY SECTOR (prevents Pliego 011 collision!) — enforcing single as_of across all fetches
  let pliegoCount = 0;
  let pliegoSumPimBySector = 0;
  for (const secRow of secRes.parsed.rows) {
    const pUrl = serializeCanonicalParams({ "1": "E", "2": secRow.code }, "3", {
      year,
      ap: "ActProy",
      cpage: 1,
      psize: 1000,
    }).url;
    const pRes = await transport.fetchParsedPage(pUrl, {
      year,
      noCache: true,
      expectedAsOf: asOf,
    });
    for (const pr of pRes.parsed.rows) {
      pliegoCount += 1;
      pliegoSumPimBySector += pr.pim_c ?? 0;
      entities.push({
        id: `E.${secRow.code}.${pr.code}`,
        kind: "pliego",
        code: pr.code,
        label_mef: pr.label,
        nombre: stripLeadingCode(pr.label),
        params: { "1": "E", "2": secRow.code, "3": pr.code },
        nivel: "E",
        sector: secRow.code,
        pliego: pr.code,
        pim_ref: pr.pim_c !== null ? formatCentavos(pr.pim_c) : undefined,
      });
    }
  }
  log(`[catalog] Pliegos nacionales por sector: ${pliegoCount}`);

  // Integrity cross-check against flat 1=E&3=
  const flatPliegosUrl = serializeCanonicalParams({ "1": "E" }, "3", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 1000,
  }).url;
  const flatPliegosRes = await transport.fetchParsedPage(flatPliegosUrl, {
    year,
    noCache: true,
    expectedAsOf: asOf,
  });
  const pliegoSumPimFlat = flatPliegosRes.parsed.rows.reduce(
    (acc, r) => acc + (r.pim_c ?? 0),
    0,
  );
  const pliegosParityOk =
    pliegoCount === flatPliegosRes.parsed.rows.length &&
    pliegoSumPimBySector === pliegoSumPimFlat;
  if (!pliegosParityOk) {
    throw new AmigableError({
      code: "SCHEMA_DRIFT",
      message: `Paridad de pliegos fallida durante sync (por sector=${pliegoCount}/${pliegoSumPimBySector} vs plano=${flatPliegosRes.parsed.rows.length}/${pliegoSumPimFlat}). No se sobrescribe el catálogo.`,
      exitCode: 5,
      details: {
        by_sector_count: pliegoCount,
        flat_count: flatPliegosRes.parsed.rows.length,
        by_sector_pim_c: pliegoSumPimBySector,
        flat_pim_c: pliegoSumPimFlat,
      },
    });
  }

  // 3. National Ejecutoras (1=E&4= — SEC_EJEC verified globally unique)
  log("[catalog] Cargando ejecutoras nacionales...");
  const ejNatUrl = serializeCanonicalParams({ "1": "E" }, "4", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 1000,
  }).url;
  const ejNatRes = await transport.fetchParsedPage(ejNatUrl, {
    year,
    noCache: true,
    expectedAsOf: asOf,
  });
  for (const r of ejNatRes.parsed.rows) {
    entities.push({
      id: `UE.${r.code}`,
      kind: "ejecutora",
      code: r.code,
      label_mef: r.label,
      nombre: stripLeadingCode(r.label),
      params: { "1": "E", "4": r.code },
      nivel: "E",
      sec_ejec: r.code,
      pim_ref: r.pim_c !== null ? formatCentavos(r.pim_c) : undefined,
    });
  }

  // 4. Regional Pliegos (1=R&2=99&3= and 1=R&2=98&3=)
  log("[catalog] Cargando pliegos y ejecutoras regionales...");
  let regPliegoCount = 0;
  for (const rSec of ["99", "98"]) {
    const rpUrl = serializeCanonicalParams({ "1": "R", "2": rSec }, "3", {
      year,
      ap: "ActProy",
      cpage: 1,
      psize: 1000,
    }).url;
    const rpRes = await transport.fetchParsedPage(rpUrl, {
      year,
      noCache: true,
      expectedAsOf: asOf,
    });
    for (const r of rpRes.parsed.rows) {
      regPliegoCount += 1;
      const nombre = stripLeadingCode(r.label);
      entities.push({
        id: `R.${rSec}.${r.code}`,
        kind: rSec === "99" ? "gobierno_regional" : "pliego",
        code: r.code,
        label_mef: r.label,
        nombre,
        params: { "1": "R", "2": rSec, "3": r.code },
        nivel: "R",
        sector: rSec,
        pliego: r.code,
        pim_ref: r.pim_c !== null ? formatCentavos(r.pim_c) : undefined,
      });
    }
  }

  // Regional Ejecutoras (1=R&4=)
  const ejRegUrl = serializeCanonicalParams({ "1": "R" }, "4", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 1000,
  }).url;
  const ejRegRes = await transport.fetchParsedPage(ejRegUrl, {
    year,
    noCache: true,
    expectedAsOf: asOf,
  });
  for (const r of ejRegRes.parsed.rows) {
    entities.push({
      id: `UE.${r.code}`,
      kind: "ejecutora",
      code: r.code,
      label_mef: r.label,
      nombre: stripLeadingCode(r.label),
      params: { "1": "R", "4": r.code },
      nivel: "R",
      sec_ejec: r.code,
      pim_ref: r.pim_c !== null ? formatCentavos(r.pim_c) : undefined,
    });
  }

  // 5. Municipal Departments (1=M&37=M&5=) + Territorial Meta Departments (21=)
  log("[catalog] Cargando departamentos y municipalidades...");
  const depMuniUrl = serializeCanonicalParams({ "1": "M", "37": "M" }, "5", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 100,
  }).url;
  const depMuniRes = await transport.fetchParsedPage(depMuniUrl, {
    year,
    noCache: true,
    expectedAsOf: asOf,
  });
  const depNameByCode = new Map<string, string>();
  for (const r of depMuniRes.parsed.rows) {
    const depName = stripLeadingCode(r.label);
    depNameByCode.set(r.code, depName);
    entities.push({
      id: `MUNIS.${r.code}`,
      kind: "agregado_municipal",
      code: r.code,
      label_mef: r.label,
      nombre: `MUNICIPALIDADES DEL DEPARTAMENTO DE ${depName}`,
      params: { "1": "M", "37": "M", "5": r.code },
      nivel: "M",
      departamento_code: r.code,
      departamento: depName,
      pim_ref: r.pim_c !== null ? formatCentavos(r.pim_c) : undefined,
    });
  }

  for (const [depCode, depName] of Object.entries(DEPARTAMENTO_META_CODES)) {
    entities.push({
      id: `GEO.${depCode}`,
      kind: "territorio",
      code: depCode,
      label_mef: `${depCode}: ${depName}`,
      nombre: `GASTO DE LOS 3 NIVELES EN ${depName}`,
      params: { "21": depCode },
      departamento_code: depCode,
      departamento: depName,
    });
  }

  // 6. All ~1,892 Municipalities (1=M&37=M&7=, 2 pages of 1000; embeds DDPPDD-SEC_EJEC)
  let muniCount = 0;
  for (let page = 1; page <= 3; page++) {
    const mUrl = serializeCanonicalParams({ "1": "M", "37": "M" }, "7", {
      year,
      ap: "ActProy",
      cpage: page,
      psize: 1000,
    }).url;
    const mRes = await transport.fetchParsedPage(mUrl, {
      year,
      noCache: true,
      expectedAsOf: asOf,
    });
    if (mRes.parsed.rows.length === 0) break;
    for (const r of mRes.parsed.rows) {
      muniCount += 1;
      const ubMatch = /^(\d{6})-(\d+):\s*(.+)$/.exec(r.label);
      const ubigeo = ubMatch?.[1];
      const depCode = ubigeo ? ubigeo.slice(0, 2) : undefined;
      const provCode = ubigeo ? ubigeo.slice(2, 4) : undefined;
      const nombre = ubMatch?.[3]?.trim() ?? stripLeadingCode(r.label);
      const params: Record<string, string> =
        depCode && provCode
          ? { "1": "M", "37": "M", "5": depCode, "6": provCode, "7": r.code }
          : { "1": "M", "37": "M", "7": r.code };
      entities.push({
        id: `MUNI.${r.code}`,
        kind: "municipalidad",
        code: r.code,
        label_mef: r.label,
        nombre,
        params,
        nivel: "M",
        sec_ejec: r.code,
        ubigeo,
        departamento_code: depCode,
        departamento: depCode ? depNameByCode.get(depCode) : undefined,
        provincia_code: provCode,
        pim_ref: r.pim_c !== null ? formatCentavos(r.pim_c) : undefined,
      });
    }
    if (mRes.parsed.rows.length < 1000) break;
  }

  // 7. Mancomunidades (1=M&37=N&36=)
  const mancUrl = serializeCanonicalParams({ "1": "M", "37": "N" }, "36", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 200,
  }).url;
  const mancRes = await transport.fetchParsedPage(mancUrl, {
    year,
    noCache: true,
    expectedAsOf: asOf,
  });
  for (const r of mancRes.parsed.rows) {
    entities.push({
      id: `MANC.${r.code}`,
      kind: "mancomunidad",
      code: r.code,
      label_mef: r.label,
      nombre: stripLeadingCode(r.label),
      params: { "1": "M", "37": "N", "36": r.code },
      nivel: "M",
      sec_ejec: r.code,
      pim_ref: r.pim_c !== null ? formatCentavos(r.pim_c) : undefined,
    });
  }

  // 8. Categorías Presupuestales (30=) y Funciones (8=) for offline name -> code lookup
  log(
    "[catalog] Cargando categorías presupuestales (programas) y funciones...",
  );
  const catUrl = serializeCanonicalParams({}, "30", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 200,
  }).url;
  const catRes = await transport.fetchParsedPage(catUrl, {
    year,
    noCache: true,
    expectedAsOf: asOf,
  });
  const categorias = catRes.parsed.rows.map((r) => ({
    code: r.code,
    nombre: stripLeadingCode(r.label),
    label_mef: r.label,
  }));

  const funcUrl = serializeCanonicalParams({}, "8", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 100,
  }).url;
  const funcRes = await transport.fetchParsedPage(funcUrl, {
    year,
    noCache: true,
    expectedAsOf: asOf,
  });
  const funciones = funcRes.parsed.rows.map((r) => ({
    code: r.code,
    nombre: stripLeadingCode(r.label),
    label_mef: r.label,
  }));

  const snapshot: CatalogSnapshot = {
    schema_version: "1",
    year,
    built_at: new Date().toISOString(),
    as_of: asOf,
    source_url: `${BASE_ORIGIN}${NAVEGAR_7_PATH}?y=${year}`,
    counts: {
      sectores_nacionales: secRes.parsed.rows.length,
      pliegos_nacionales: pliegoCount,
      ejecutoras_nacionales: ejNatRes.parsed.rows.length,
      pliegos_regionales: regPliegoCount,
      ejecutoras_regionales: ejRegRes.parsed.rows.length,
      municipalidades: muniCount,
      mancomunidades: mancRes.parsed.rows.length,
      departamentos: depMuniRes.parsed.rows.length,
      categorias: categorias.length,
      funciones: funciones.length,
    },
    integrity: {
      pliegos_sum_pim_by_sector_c: pliegoSumPimBySector,
      pliegos_sum_pim_flat_c: pliegoSumPimFlat,
      pliegos_parity_ok: pliegosParityOk,
    },
    dimensions: {
      categorias,
      funciones,
    },
    entities,
  };

  const dest = opts.outputPath ?? transport.cache.catalogPath(year);
  atomicWriteFile(dest, JSON.stringify(snapshot, null, 2));
  cachedCatalogByKey.set(String(year), snapshot);
  return snapshot;
}

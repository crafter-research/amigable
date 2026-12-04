#!/usr/bin/env bun
/**
 * Deterministically enriches data/catalog-2026.json with official Peruvian
 * public-entity RUCs from Plataforma Nacional de Datos Abiertos (PNDA / PCM):
 * https://www.datosabiertos.gob.pe/dataset/lista-de-entidades-del-estado-peruano
 *
 * Strict invariants:
 * - Every RUC must be an 11-digit 20xxxxxxxxx number passing SUNAT modulo-11 check digit.
 * - Zero fuzzy matching: every match requires exact normalized identity (plus
 *   departamento/provincia/distrito + tipo P/D for municipalidades, and unique RUC per key).
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type {
  CatalogEntity,
  CatalogSnapshot,
} from "../packages/core/src/types.ts";

const PNDA_URL =
  "https://www.datosabiertos.gob.pe/sites/default/files/Entidades%20p%C3%BAblicas%20con%20RUC.csv";

export function isValidSunatPublicRuc(raw: string): boolean {
  const r = raw.trim();
  if (!/^20\d{9}$/.test(r)) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(r[i]) * (weights[i] ?? 0);
  }
  const rem = 11 - (sum % 11);
  const check = rem === 10 ? 0 : rem === 11 ? 1 : rem;
  return check === Number(r[10]);
}

function normText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase()
    .replace(/\bCUZCO\b/g, "CUSCO")
    .replace(/\bNAZCA\b/g, "NASCA")
    .replace(/[.,;:/()"'°º]/g, " ")
    .replace(/-/g, " ")
    .replace(/\b(DEL|DE|LA|LAS|LOS|EL|Y)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function expandMefPliegoVariants(rawName: string): string[] {
  const base = rawName.trim();
  const variants = new Set<string>();
  const add = (s: string) => {
    const n = normText(s);
    if (n) variants.add(n);
  };

  add(base);
  // Strip trailing "- ACRONYM" or "(ACRONYM)"
  const stripped = base
    .replace(/\s*-\s*[A-Z0-9.]{2,14}$/i, "")
    .replace(/\s*\([A-Z0-9.]{2,14}\)\s*$/i, "")
    .trim();
  add(stripped);

  for (const s of [base, stripped]) {
    add(
      s
        .replace(/^M\.\s+DE\s+/i, "MINISTERIO DE ")
        .replace(/^M\.\s+DEL\s+/i, "MINISTERIO DEL ")
        .replace(/^M\.\s+/i, "MINISTERIO "),
    );
    add(s.replace(/^U\.N\.\s*/i, "UNIVERSIDAD NACIONAL "));
    add(s.replace(/^UNIV\.\s*NAC\.\s*/i, "UNIVERSIDAD NACIONAL "));
    add(
      s
        .replace(/^INST\.\s*NAC\.\s*/i, "INSTITUTO NACIONAL ")
        .replace(/^SUP\.\s*NAC\.\s*/i, "SUPERINTENDENCIA NACIONAL "),
    );
    // Strip leading numeric UE prefix like "001 - " or "001 "
    add(s.replace(/^\d{1,4}\s*-\s*/, ""));
  }

  return [...variants];
}

interface PndaRow {
  poder: string;
  sector: string;
  dep: string;
  prov: string;
  dist: string;
  entidad: string;
  ruc: string;
}

function parsePndaCsv(text: string): PndaRow[] {
  const clean = text.replace(/^\uFEFF/, "");
  const lines = clean.split(/\r?\n/).filter(Boolean);
  const out: PndaRow[] = [];
  for (const line of lines.slice(1)) {
    const cols = line.split(";").map((c) => c.trim());
    const [poder, sector, dep, prov, dist, entidad, ruc] = cols;
    if (
      !poder ||
      sector === undefined ||
      dep === undefined ||
      prov === undefined ||
      dist === undefined ||
      !entidad ||
      !ruc ||
      !isValidSunatPublicRuc(ruc)
    ) {
      continue;
    }
    out.push({ poder, sector, dep, prov, dist, entidad, ruc });
  }
  return out;
}

function uniqueRuc(rows: PndaRow[] | undefined): string | null {
  if (!rows || rows.length === 0) return null;
  const rucs = new Set(rows.map((r) => r.ruc));
  return rucs.size === 1 ? ([...rucs][0] ?? null) : null;
}

async function main() {
  const localCache = "/tmp/amigable-ruc/pnda_ruc.csv";
  let csvText: string;
  try {
    csvText = readFileSync(localCache, "utf8");
  } catch {
    const res = await fetch(PNDA_URL, {
      headers: { "User-Agent": "amigable-catalog-builder/0.1" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} fetching PNDA RUC CSV`);
    csvText = await res.text();
  }

  const rows = parsePndaCsv(csvText);
  console.log(
    `[ruc] Parsed ${rows.length} SUNAT-validated public entity RUCs from PNDA`,
  );

  // Build deterministic indexes
  const muniByDepProvDistType = new Map<string, PndaRow[]>();
  const muniByDepName = new Map<string, PndaRow[]>();
  const goreByDep = new Map<string, PndaRow[]>();
  const byExactNormName = new Map<string, PndaRow[]>();

  const pushMap = (map: Map<string, PndaRow[]>, key: string, row: PndaRow) => {
    if (!key) return;
    const arr = map.get(key);
    if (arr) arr.push(row);
    else map.set(key, [row]);
  };

  for (const r of rows) {
    const nEnt = normText(r.entidad);
    const nEntNoTrail = normText(
      r.entidad
        .replace(/\s*-\s*[A-Z0-9.]{2,14}$/i, "")
        .replace(/\s*\([A-Z0-9.]{2,14}\)\s*$/i, ""),
    );

    if (
      r.poder === "Municipalidades" ||
      r.entidad.toUpperCase().includes("MUNICIPALIDAD")
    ) {
      const up = r.entidad.toUpperCase();
      const kindTag =
        up.includes("PROVINCIAL") || up.includes("METROPOLITANA")
          ? "P"
          : up.includes("DISTRITAL")
            ? "D"
            : "X";
      pushMap(
        muniByDepProvDistType,
        `${normText(r.dep)}|${normText(r.prov)}|${normText(r.dist)}|${kindTag}`,
        r,
      );
      pushMap(muniByDepName, `${normText(r.dep)}|${nEnt}`, r);
    }

    if (r.poder === "Gobiernos Regionales") {
      const collapsed = r.entidad.replace(/\s+/g, " ").trim().toUpperCase();
      if (
        /^GOBIERNO REGIONAL\b/.test(collapsed) &&
        !collapsed.includes("GERENCIA") &&
        !collapsed.includes("DIRECCION") &&
        !collapsed.includes("HOSPITAL") &&
        !collapsed.includes("RED ") &&
        !collapsed.includes("UGEL") &&
        !collapsed.includes("PROYECTO") &&
        !collapsed.includes("ACTIVIDAD") &&
        !collapsed.includes("SEDE") &&
        !collapsed.includes("SUB REGION") &&
        !collapsed.includes("AGRICULTURA")
      ) {
        pushMap(goreByDep, normText(r.dep), r);
      }
    }

    pushMap(byExactNormName, nEnt, r);
    if (nEntNoTrail !== nEnt) {
      pushMap(byExactNormName, nEntNoTrail, r);
    }
  }

  const catalogPath = resolve(import.meta.dir, "../data/catalog-2026.json");
  const catalog = JSON.parse(
    readFileSync(catalogPath, "utf8"),
  ) as CatalogSnapshot;

  let matched = 0;
  const byKind: Record<string, { total: number; matched: number }> = {};

  for (const e of catalog.entities as CatalogEntity[]) {
    const stat = byKind[e.kind] ?? { total: 0, matched: 0 };
    stat.total++;
    byKind[e.kind] = stat;

    let ruc: string | null = null;

    if (e.kind === "municipalidad") {
      const dep = normText(e.departamento ?? "");
      const prov = normText(e.provincia ?? "");
      const up = e.nombre.toUpperCase();
      const kindTag =
        up.includes("PROVINCIAL") || up.includes("METROPOLITANA")
          ? "P"
          : up.includes("DISTRITAL")
            ? "D"
            : "X";

      // 1. Exact (dep, normalized entity name)
      ruc = uniqueRuc(muniByDepName.get(`${dep}|${normText(e.nombre)}`));

      // 2. Exact (dep, prov, district extracted from MEF name, P|D)
      if (!ruc && dep && prov) {
        const m = e.nombre.match(
          /MUNICIPALIDAD\s+(?:DISTRITAL|PROVINCIAL|METROPOLITANA)\s+(?:DE\s+LA\s+|DEL\s+|DE\s+)?(.+)$/i,
        );
        const dist = m?.[1] ? normText(m[1]) : "";
        if (dist) {
          ruc = uniqueRuc(
            muniByDepProvDistType.get(`${dep}|${prov}|${dist}|${kindTag}`),
          );
        }
        if (!ruc && kindTag === "P") {
          ruc = uniqueRuc(
            muniByDepProvDistType.get(`${dep}|${prov}|${prov}|P`),
          );
        }
      }
    } else if (e.kind === "gobierno_regional") {
      // MEF name: "GOBIERNO REGIONAL DEL DEPARTAMENTO DE CUSCO" or "GOBIERNO REGIONAL DE LA PROVINCIA CONSTITUCIONAL DEL CALLAO"
      const depGuess = e.departamento
        ? normText(e.departamento)
        : e.nombre.toUpperCase().includes("CALLAO")
          ? "CALLAO"
          : normText(
              e.nombre.replace(
                /^GOBIERNO REGIONAL\s+(?:DEL\s+DEPARTAMENTO\s+DE|DE\s+LA\s+PROVINCIA\s+CONSTITUCIONAL\s+DEL|DE)\s+/i,
                "",
              ),
            );
      ruc = uniqueRuc(goreByDep.get(depGuess));
    } else if (e.kind === "pliego" || e.kind === "ejecutora") {
      for (const variant of expandMefPliegoVariants(e.nombre)) {
        const found = uniqueRuc(byExactNormName.get(variant));
        if (found) {
          ruc = found;
          break;
        }
      }
    }

    if (ruc) {
      e.ruc = ruc;
      matched++;
      stat.matched++;
    } else {
      e.ruc = undefined;
    }
  }

  catalog.ruc_source =
    "Plataforma Nacional de Datos Abiertos (PCM) - Entidades publicas con RUC";
  catalog.ruc_matched_count = matched;

  writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");
  console.log(
    `[ruc] Enriched ${matched}/${catalog.entities.length} entities in ${catalogPath}`,
  );
  console.log(JSON.stringify(byKind, null, 2));

  // Spot check key entities
  const spotIds = [
    "E.11.011", // MINSA
    "E.09.009", // MEF
    "E.10.010", // MINEDU
    "E.36.036", // MTC
    "E.01.001", // PCM
    "E.01.011", // Despacho Presidencial
    "E.10.510", // UNMSM
    "R.99.446", // GORE Cusco
    "R.99.443", // GORE Arequipa
    "MUNI.301250", // MML
    "MUNI.300684", // MP Cusco
    "MUNI.301271", // Miraflores
  ];
  console.log("\n[ruc] Spot check:");
  for (const id of spotIds) {
    const ent = catalog.entities.find((x) => x.id === id);
    console.log(
      `  ${id.padEnd(12)} | ${(ent?.ruc ?? "(sin RUC)").padEnd(12)} | ${ent?.nombre ?? "NOT FOUND"}`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

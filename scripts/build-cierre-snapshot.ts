#!/usr/bin/env bun
/**
 * Builds two fresh daily artifacts:
 * 1. apps/web/src/data/cierre-2026.json:
 *    Live MEF ranking of Ministerios (Gobierno Nacional), 26 Gobiernos Regionales,
 *    and Top 60 Municipalidades ordered by remaining unspent balance (`saldo_por_devengar`),
 *    plus Top 30 active public works with largest financial-vs-physical execution gap.
 * 2. data/ssi-top-snapshot.json:
 *    Compact official MEF Datos Abiertos snapshot (from DETALLE_INVERSIONES.csv) of the
 *    top 600 active public works by 2026 PIM so cloud endpoints (`amigable.crafter.ing` and
 *    remote `/mcp`) serve verified Invierte.pe F12-B physical progress even when `ofi5` drops cloud IPs.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_YEAR,
  MefTransport,
  PACKAGE_ROOT,
  type SsiProjectFicha,
  buildSsiUrl,
  buildSummaryMetrics,
  enrichRow,
  formatCentavos,
  loadCatalog,
  parseCentavos,
  queryBudget,
  serializeCanonicalParams,
  sumRawRows,
} from "../packages/core/src/index.ts";

const DETALLE_INVERSIONES_URL =
  "https://fs.datosabiertos.mef.gob.pe/datastorefiles/DETALLE_INVERSIONES.csv";

export interface CierreEntityRow {
  id: string;
  code: string;
  nombre: string;
  ruc: string | null;
  departamento: string | null;
  pim: string;
  devengado: string;
  saldo: string;
  avance_pct: number | null;
  pct_certificado: number | null;
  cuello: string | null;
}

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function toDec(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const frac = (m[3] ?? "").slice(0, 2).padEnd(2, "0");
  const c = parseCentavos(`${m[1]}${m[2]}.${frac}`);
  return c !== null && c >= 0 ? formatCentavos(c) : null;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

async function harvestTopSsiFromDatosAbiertos(): Promise<{
  as_of_header: string | null;
  byCui: Record<string, SsiProjectFicha>;
  topGapWorks: Array<{
    cui: string;
    nombre: string;
    entidad: string;
    departamento: string | null;
    pim_anio: string;
    costo_actualizado: string;
    avance_financiero_acum_pct: number;
    avance_fisico_pct: number;
    brecha_pp: number;
  }>;
}> {
  console.error(
    "[cierre] Streaming MEF Datos Abiertos DETALLE_INVERSIONES.csv for top active CUIs...",
  );
  const res = await fetch(DETALLE_INVERSIONES_URL, {
    headers: {
      "User-Agent": "amigable-snapshot/0.2 (+https://amigable.crafter.ing)",
    },
  });
  if (!res.ok || !res.body) {
    console.error(
      `[cierre] DETALLE_INVERSIONES.csv unavailable (HTTP ${res.status}), skipping SSI snapshot.`,
    );
    return { as_of_header: null, byCui: {}, topGapWorks: [] };
  }
  const lastMod = res.headers.get("last-modified");

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buf = "";
  let headers: string[] | null = null;
  const idx: Record<string, number> = {};

  interface ScoredSsi {
    pimC: number;
    ficha: SsiProjectFicha;
    entidad: string;
    departamento: string | null;
    pimAnio: string;
  }
  const candidates: ScoredSsi[] = [];
  let linesRead = 0;

  const processLine = (rawLine: string) => {
    const line = rawLine.replace(/\r$/, "");
    if (!line) return;
    if (!headers) {
      headers = parseCsvLine(line.replace(/^\uFEFF/, ""));
      headers.forEach((h, i) => {
        idx[h.trim().toUpperCase()] = i;
      });
      return;
    }
    linesRead++;
    const cols = parseCsvLine(line);
    const pimRaw = cols[idx.PIM_ANIO_ACTUAL ?? -1]?.trim() ?? "";
    const pimNum = Number(pimRaw);
    if (!Number.isFinite(pimNum) || pimNum < 2_000_000) return; // keep >= S/ 2M active 2026 works

    const cui = (cols[idx.CODIGO_UNICO ?? -1] ?? "").trim();
    const nombre = (cols[idx.NOMBRE_INVERSION ?? -1] ?? "").trim();
    if (!/^\d{4,8}$/.test(cui) || !nombre) return;

    const viableStr = toDec(cols[idx.MONTO_VIABLE ?? -1]);
    const costoStr = toDec(cols[idx.COSTO_ACTUALIZADO ?? -1]);
    const devAntC =
      parseCentavos(toDec(cols[idx.DEVEN_ACUMUL_ANIO_ANT ?? -1]) ?? "0.00") ??
      0;
    const devActC =
      parseCentavos(toDec(cols[idx.DEV_ANIO_ACTUAL ?? -1]) ?? "0.00") ?? 0;
    const devAcumC = devAntC + devActC;
    const viableC = viableStr ? parseCentavos(viableStr) : null;
    const costoC = costoStr ? parseCentavos(costoStr) : null;
    const avFisRaw = Number(cols[idx.AVANCE_FISICO ?? -1]);
    const avFis =
      cols[idx.TIENE_AVAN_FISICO ?? -1]?.trim().toUpperCase() === "SI" &&
      Number.isFinite(avFisRaw) &&
      avFisRaw >= 0 &&
      avFisRaw <= 100
        ? round1(avFisRaw)
        : null;
    const avFin =
      costoC && costoC > 0 ? round1((devAcumC / costoC) * 100) : null;
    const variacion =
      viableC && viableC > 0 && costoC && costoC > 0
        ? round1(((costoC - viableC) / viableC) * 100)
        : null;
    const brecha =
      avFin !== null && avFis !== null ? round1(avFin - avFis) : null;
    const benefNum = Number(cols[idx.NUM_HABITANTES_BENEF ?? -1]);

    const ficha: SsiProjectFicha = {
      cui,
      nombre,
      tipo_formato: (cols[idx.TIPO_INVERSION ?? -1] ?? "").trim() || null,
      marco: (cols[idx.MARCO ?? -1] ?? "").trim() || null,
      situacion: (cols[idx.SITUACION ?? -1] ?? "").trim() || null,
      estado: (cols[idx.ESTADO ?? -1] ?? "").trim() || null,
      sector: (cols[idx.SECTOR ?? -1] ?? "").trim() || null,
      entidad: (cols[idx.ENTIDAD ?? -1] ?? "").trim() || null,
      programa: (cols[idx.PROGRAMA ?? -1] ?? "").trim() || null,
      subprograma: (cols[idx.SUBPROGRAMA ?? -1] ?? "").trim() || null,
      modalidad_ejecucion: (cols[idx.DES_MODALIDAD ?? -1] ?? "").trim() || null,
      funcion: (cols[idx.FUNCION ?? -1] ?? "").trim() || null,
      departamento: (cols[idx.DEPARTAMENTO ?? -1] ?? "").trim() || null,
      provincia: (cols[idx.PROVINCIA ?? -1] ?? "").trim() || null,
      distrito: (cols[idx.DISTRITO ?? -1] ?? "").trim() || null,
      opmi: (cols[idx.NOMBRE_OPMI ?? -1] ?? "").trim() || null,
      uf: (cols[idx.NOMBRE_UF ?? -1] ?? "").trim() || null,
      uei: (cols[idx.NOMBRE_UEI ?? -1] ?? "").trim() || null,
      beneficiarios:
        Number.isFinite(benefNum) && benefNum > 0 ? Math.round(benefNum) : null,
      monto_viable: viableStr,
      costo_actualizado: costoStr,
      devengado_acumulado: formatCentavos(devAcumC),
      variacion_costo_pct: variacion,
      avance_financiero_acum_pct: avFin,
      avance_fisico_pct: avFis,
      brecha_financiero_fisico_pp: brecha,
      fecha_registro:
        (cols[idx.FECHA_REGISTRO ?? -1] ?? "").trim().slice(0, 10) || null,
      fecha_viabilidad:
        (cols[idx.FECHA_VIABILIDAD ?? -1] ?? "").trim().slice(0, 10) || null,
      fecha_inicio_ejecucion:
        (cols[idx.FEC_INI_EJECUCION ?? -1] ?? "").trim().slice(0, 10) || null,
      fecha_fin_ejecucion:
        (cols[idx.FEC_FIN_EJECUCION ?? -1] ?? "").trim().slice(0, 10) || null,
      fecha_ult_act_f12b:
        (cols[idx.ULT_FEC_DECLA_ESTIM ?? -1] ?? "").trim().slice(0, 10) || null,
      tiene_expediente_tecnico:
        (cols[idx.EXPEDIENTE_TECNICO ?? -1] ?? "").trim().toUpperCase() === "SI"
          ? true
          : (cols[idx.EXPEDIENTE_TECNICO ?? -1] ?? "").trim().toUpperCase() ===
              "NO"
            ? false
            : null,
      cierre_registrado:
        (cols[idx.INFORME_CIERRE ?? -1] ?? "").trim().toUpperCase() === "SI"
          ? true
          : (cols[idx.INFORME_CIERRE ?? -1] ?? "").trim().toUpperCase() === "NO"
            ? false
            : null,
      ssi_url: buildSsiUrl(cui),
      source_endpoint: DETALLE_INVERSIONES_URL,
    };

    candidates.push({
      pimC: Math.round(pimNum * 100),
      ficha,
      entidad: (cols[idx.ENTIDAD ?? -1] ?? "").trim() || "Sin entidad",
      departamento: ficha.departamento ?? null,
      pimAnio: toDec(pimRaw) ?? "0.00",
    });
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl = buf.indexOf("\n");
    while (nl !== -1) {
      processLine(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      nl = buf.indexOf("\n");
    }
  }
  if (buf.trim()) processLine(buf);

  console.error(
    `[cierre] Scanned ${linesRead} investment records, kept ${candidates.length} active >=S/2M works`,
  );

  // Keep top 600 by 2026 PIM + always include featured Cusco CUIs if present
  candidates.sort((a, b) => b.pimC - a.pimC);
  const top600 = candidates.slice(0, 600);
  const byCui: Record<string, SsiProjectFicha> = {};
  for (const c of top600) byCui[c.ficha.cui] = c.ficha;
  for (const extraCui of ["2600073", "2640680", "2001621"]) {
    const found = candidates.find((c) => c.ficha.cui === extraCui);
    if (found) byCui[extraCui] = found.ficha;
  }

  // Top 30 works with biggest financial > physical gap (active >= S/ 10M updated cost, physical > 0)
  const topGapWorks = candidates
    .filter(
      (c) =>
        c.ficha.brecha_financiero_fisico_pp !== null &&
        c.ficha.brecha_financiero_fisico_pp >= 15 &&
        c.ficha.avance_fisico_pct !== null &&
        c.ficha.avance_fisico_pct > 0 &&
        c.ficha.avance_financiero_acum_pct !== null &&
        c.ficha.avance_financiero_acum_pct <= 105 &&
        c.ficha.costo_actualizado !== null &&
        Number(c.ficha.costo_actualizado) >= 10_000_000,
    )
    .sort(
      (a, b) =>
        (b.ficha.brecha_financiero_fisico_pp ?? 0) -
        (a.ficha.brecha_financiero_fisico_pp ?? 0),
    )
    .slice(0, 30)
    .map((c) => ({
      cui: c.ficha.cui,
      nombre: c.ficha.nombre,
      entidad: c.entidad,
      departamento: c.departamento,
      pim_anio: c.pimAnio,
      costo_actualizado: c.ficha.costo_actualizado ?? "0.00",
      avance_financiero_acum_pct: c.ficha.avance_financiero_acum_pct ?? 0,
      avance_fisico_pct: c.ficha.avance_fisico_pct ?? 0,
      brecha_pp: c.ficha.brecha_financiero_fisico_pp ?? 0,
    }));

  return { as_of_header: lastMod, byCui, topGapWorks };
}

async function main() {
  const year = DEFAULT_YEAR;
  const catalog = loadCatalog(year);
  const byId = new Map(catalog.entities.map((e) => [e.id, e]));
  const byCodeAndKind = new Map<string, (typeof catalog.entities)[number]>();
  for (const e of catalog.entities) {
    byCodeAndKind.set(`${e.kind}:${e.code}`, e);
  }

  const transport = new MefTransport({ minIntervalMs: 500 });

  console.error(`[cierre] 1/4 Fetching 26 Gobiernos Regionales (${year})...`);
  const goreBuilt = serializeCanonicalParams({ "1": "R", "2": "99" }, "3", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 50,
    of: "col2",
    od: "1",
  });
  const gorePage = await transport.fetchParsedPage(goreBuilt.url, {
    year,
    portalUrl: goreBuilt.portal_url,
    noCache: true,
  });
  const goreTotals = sumRawRows(gorePage.parsed.rows);
  const goreSummary = buildSummaryMetrics(goreTotals);
  const goreEnriched = gorePage.parsed.rows
    .map((r) =>
      enrichRow(r, {
        by: "pliego",
        totalPimC: goreTotals.pim_c,
        entityAvgAvancePct: goreSummary.avance_pct,
        warnings: [],
      }),
    )
    .sort(
      (a, b) =>
        Number(b.fases.saldo_por_devengar ?? 0) -
        Number(a.fases.saldo_por_devengar ?? 0),
    );

  const gores: CierreEntityRow[] = goreEnriched.map((r) => {
    const id = `R.99.${r.code}`;
    const ent = byId.get(id);
    return {
      id,
      code: r.code,
      nombre: ent?.nombre ?? r.label,
      ruc: ent?.ruc ?? null,
      departamento: ent?.departamento ?? null,
      pim: r.pim ?? "0.00",
      devengado: r.devengado,
      saldo: r.fases.saldo_por_devengar ?? "0.00",
      avance_pct: r.avance_pct,
      pct_certificado: r.pct_certificado,
      cuello: r.cuello,
    };
  });

  console.error(
    `[cierre] 2/4 Fetching Gobierno Nacional Sectores / Ministerios (${year})...`,
  );
  const sectorRes = await queryBudget({
    entity: "E",
    year,
    by: "sector",
    sort: "-saldo",
    top: 40,
    noCache: true,
    transport,
  });
  const ministerios: CierreEntityRow[] = sectorRes.rows.map((r) => {
    // Map sector code to its main ministry pliego (e.g. sector 11 -> E.11.011 MINSA) when it exists
    const pliegoId = `E.${r.code}.0${r.code}`;
    const sectorId = `E.${r.code}`;
    const ent = byId.get(pliegoId) ?? byId.get(sectorId);
    return {
      id: ent?.id ?? sectorId,
      code: r.code,
      nombre: r.label,
      ruc: ent?.ruc ?? null,
      departamento: null,
      pim: r.pim ?? "0.00",
      devengado: r.devengado,
      saldo: r.fases.saldo_por_devengar ?? "0.00",
      avance_pct: r.avance_pct,
      pct_certificado: r.pct_certificado,
      cuello: r.cuello,
    };
  });

  console.error(
    `[cierre] 3/4 Fetching all 1,892 Municipalidades (${year}) and ranking Top 60 by unspent saldo...`,
  );
  const muniBuilt1 = serializeCanonicalParams({ "1": "M", "37": "M" }, "7", {
    year,
    ap: "ActProy",
    cpage: 1,
    psize: 1000,
    of: "col2",
    od: "1",
  });
  const muniPage1 = await transport.fetchParsedPage(muniBuilt1.url, {
    year,
    portalUrl: muniBuilt1.portal_url,
    noCache: true,
    expectedAsOf: gorePage.parsed.as_of,
  });
  const allMuniRaw = [...muniPage1.parsed.rows];
  if (allMuniRaw.length < muniPage1.parsed.total_records) {
    const muniBuilt2 = serializeCanonicalParams({ "1": "M", "37": "M" }, "7", {
      year,
      ap: "ActProy",
      cpage: 2,
      psize: 1000,
      of: "col2",
      od: "1",
    });
    const muniPage2 = await transport.fetchParsedPage(muniBuilt2.url, {
      year,
      portalUrl: muniBuilt2.portal_url,
      noCache: true,
      expectedAsOf: gorePage.parsed.as_of,
    });
    allMuniRaw.push(...muniPage2.parsed.rows);
  }
  const muniTotals = sumRawRows(allMuniRaw);
  const muniSummary = buildSummaryMetrics(muniTotals);
  const topMunisEnriched = allMuniRaw
    .map((r) =>
      enrichRow(r, {
        by: "municipalidad",
        totalPimC: muniTotals.pim_c,
        entityAvgAvancePct: muniSummary.avance_pct,
        warnings: [],
      }),
    )
    .sort(
      (a, b) =>
        Number(b.fases.saldo_por_devengar ?? 0) -
        Number(a.fases.saldo_por_devengar ?? 0),
    )
    .slice(0, 60);

  const municipalidades: CierreEntityRow[] = topMunisEnriched.map((r) => {
    const id = `MUNI.${r.code}`;
    const ent = byId.get(id) ?? byCodeAndKind.get(`municipalidad:${r.code}`);
    return {
      id: ent?.id ?? id,
      code: r.code,
      nombre: ent?.nombre ?? r.label,
      ruc: ent?.ruc ?? null,
      departamento: ent?.departamento ?? null,
      pim: r.pim ?? "0.00",
      devengado: r.devengado,
      saldo: r.fases.saldo_por_devengar ?? "0.00",
      avance_pct: r.avance_pct,
      pct_certificado: r.pct_certificado,
      cuello: r.cuello,
    };
  });

  console.error(
    "[cierre] 4/4 Fetching Datos Abiertos Invierte.pe top works...",
  );
  const ssiData = await harvestTopSsiFromDatosAbiertos();

  const cierrePayload = {
    generated_at: new Date().toISOString(),
    year,
    as_of: gorePage.parsed.as_of,
    datos_abiertos_last_modified: ssiData.as_of_header,
    totals: {
      gores_summary: goreSummary,
      nacional_sectores_summary: sectorRes.summary,
      municipalidades_summary: muniSummary,
      municipalidades_total_count: allMuniRaw.length,
    },
    ministerios,
    gores,
    municipalidades,
    top_brecha_obras: ssiData.topGapWorks,
  };

  const cierreOut = join(
    PACKAGE_ROOT,
    "apps",
    "web",
    "src",
    "data",
    "cierre-2026.json",
  );
  writeFileSync(cierreOut, JSON.stringify(cierrePayload, null, 2), "utf8");
  console.error(
    `[cierre] Wrote ${cierreOut}: ${ministerios.length} sectores, ${gores.length} GOREs, ${municipalidades.length} munis, ${ssiData.topGapWorks.length} gap works`,
  );

  if (Object.keys(ssiData.byCui).length > 0) {
    const ssiOut = join(PACKAGE_ROOT, "data", "ssi-top-snapshot.json");
    writeFileSync(
      ssiOut,
      JSON.stringify({
        generated_at: new Date().toISOString(),
        source: DETALLE_INVERSIONES_URL,
        last_modified: ssiData.as_of_header,
        count: Object.keys(ssiData.byCui).length,
        by_cui: ssiData.byCui,
      }),
      "utf8",
    );
    console.error(
      `[cierre] Wrote ${ssiOut}: ${Object.keys(ssiData.byCui).length} CUIs`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

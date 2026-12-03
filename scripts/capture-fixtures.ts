#!/usr/bin/env bun
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  MefTransport,
  PACKAGE_ROOT,
  sha256Hex,
} from "../packages/core/src/index.ts";

const outDir = join(PACKAGE_ROOT, "fixtures", "html");
mkdirSync(outDir, { recursive: true });

const transport = new MefTransport({ minIntervalMs: 700 });

const targets: Array<{ name: string; url: string }> = [
  {
    name: "total-2026.html",
    url: "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&y=2026&ap=ActProy&cpage=1&psize=10",
  },
  {
    name: "nivel-2026.html",
    url: "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=&y=2026&ap=ActProy&cpage=1&psize=10",
  },
  {
    name: "minsa-generica.html",
    url: "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=E&2=11&3=011&24=&y=2026&ap=ActProy&cpage=1&psize=20",
  },
  {
    name: "minsa-mes.html",
    url: "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=E&2=11&3=011&23=&y=2026&ap=ActProy&cpage=1&psize=20",
  },
  {
    name: "cusco-proyectos.html",
    url: "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=M&37=M&5=08&6=01&7=300684&31=&y=2026&ap=Proyecto&cpage=1&psize=10&of=col2&od=1",
  },
  {
    name: "y2011-navegar7.html",
    url: "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=&y=2011&ap=ActProy&cpage=1&psize=10",
  },
  {
    name: "of-col9.html",
    url: "https://apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx?_uhc=yes&0=&1=&y=2026&ap=ActProy&cpage=1&psize=10&of=col9&od=1",
  },
  {
    name: "soft-404.html",
    url: "https://apps5.mineco.gob.pe/openapi.json",
  },
];

const manifest: Array<{
  file: string;
  source: string;
  fetched_at: string;
  sha256: string;
  synthetic: boolean;
}> = [];

let nivelHtml = "";
for (const t of targets) {
  process.stderr.write(`[fixture] ${t.name}...\n`);
  const { html, fetched_at, body_sha256 } = await transport.fetchRawHtml(t.url);
  writeFileSync(join(outDir, t.name), html, "utf8");
  if (t.name === "nivel-2026.html") nivelHtml = html;
  manifest.push({
    file: t.name,
    source: t.url,
    fetched_at,
    sha256: body_sha256,
    synthetic: false,
  });
}

// Synthetic mutated fixtures for integrity failure tests (exit code 5 / 4)
const nowIso = new Date().toISOString();

const impervaHtml =
  '<html><head><title>Incapsula incident</title></head><body><iframe src="/_Incapsula_Resource?SWCW=1"></iframe><p>Request unsuccessful. Incapsula incident ID: 000000</p></body></html>';
writeFileSync(join(outDir, "imperva-403.html"), impervaHtml, "utf8");
manifest.push({
  file: "imperva-403.html",
  source: "synthetic-imperva-interstitial",
  fetched_at: nowIso,
  sha256: sha256Hex(impervaHtml),
  synthetic: true,
});

// Mutate first grp1 radio in nivel-2026.html to have 7 slash-separated fields (SCHEMA_DRIFT)
const grp1Seven = nivelHtml.replace(
  /name="grp1" value="([^"/]+)\/([^"/]+)\/([^"/]+)\/([^"/]+)\/([^"/]+)\/([^"/]+)\/([^"/]+)\/([^"]+)"/,
  'name="grp1" value="$1/$2/$3/$4/$5/$6/$7"',
);
writeFileSync(join(outDir, "grp1-7campos.html"), grp1Seven, "utf8");
manifest.push({
  file: "grp1-7campos.html",
  source: "mutated-from:nivel-2026.html",
  fetched_at: nowIso,
  sha256: sha256Hex(grp1Seven),
  synthetic: true,
});

// Mutate visible Certificacion cell in nivel-2026.html to "81" (reproduces History bug -> PARSE_MISMATCH)
const tdAltered = nivelHtml.replace(
  /(E: GOBIERNO NACIONAL[\s\S]*?<td[^>]*>[\d,\s]+<\/td>[\s\S]*?<td[^>]*>[\d,\s]+<\/td>[\s\S]*?<td[^>]*>)[\d,\s]+(<\/td>)/,
  "$181$2",
);
writeFileSync(join(outDir, "td-alterado.html"), tdAltered, "utf8");
manifest.push({
  file: "td-alterado.html",
  source: "mutated-from:nivel-2026.html",
  fetched_at: nowIso,
  sha256: sha256Hex(tdAltered),
  synthetic: true,
});

writeFileSync(
  join(PACKAGE_ROOT, "fixtures", "manifest.json"),
  `${JSON.stringify({ captured_at: nowIso, fixtures: manifest }, null, 2)}\n`,
  "utf8",
);
process.stderr.write(
  `Capturados ${manifest.length} fixtures en fixtures/html/.\n`,
);

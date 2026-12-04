import type { BudgetEnvelope, BudgetRow } from "@/components/workbench/types";

function escapeCsvText(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csvNum(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === "") return "";
  return String(val);
}

export function toBudgetCsv(rows: BudgetRow[]): string {
  const header = [
    "codigo",
    "concepto",
    "pia",
    "pim",
    "certificacion",
    "comp_anual",
    "comp_mensual",
    "devengado",
    "girado",
    "avance_pct",
    "saldo_por_devengar",
  ].join(",");

  const body = rows.map((r) =>
    [
      escapeCsvText(r.alias ?? r.code),
      escapeCsvText(r.label),
      csvNum(r.pia),
      csvNum(r.pim),
      csvNum(r.certificacion),
      csvNum(r.comp_anual),
      csvNum(r.comp_mensual),
      csvNum(r.devengado),
      csvNum(r.girado),
      csvNum(r.avance_pct),
      csvNum(r.fases?.saldo_por_devengar),
    ].join(","),
  );

  return `\uFEFF${header}\r\n${body.join("\r\n")}\r\n`;
}

export interface CierreExportRow {
  rank: number;
  id: string;
  nombre: string;
  ruc: string | null;
  departamento: string | null;
  pim: string;
  devengado: string;
  saldo: string;
  avance_pct: number | null;
  cuello: string | null;
}

export function toCierreCsv(rows: CierreExportRow[]): string {
  const header = [
    "puesto",
    "entity_id",
    "entidad",
    "ruc",
    "departamento",
    "pim",
    "devengado",
    "saldo_por_gastar",
    "avance_pct",
    "cuello_botella",
  ].join(",");

  const body = rows.map((r) =>
    [
      csvNum(r.rank),
      escapeCsvText(r.id),
      escapeCsvText(r.nombre),
      escapeCsvText(r.ruc ?? ""),
      escapeCsvText(r.departamento ?? ""),
      csvNum(r.pim),
      csvNum(r.devengado),
      csvNum(r.saldo),
      csvNum(r.avance_pct),
      escapeCsvText(r.cuello ?? ""),
    ].join(","),
  );

  return `\uFEFF${header}\r\n${body.join("\r\n")}\r\n`;
}

export async function sha256HexBrowser(text: string): Promise<string | null> {
  try {
    if (typeof crypto === "undefined" || !crypto.subtle) return null;
    const data = new TextEncoder().encode(text);
    const hashBuf = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

export async function buildReceiptJson(opts: {
  envelope: BudgetEnvelope;
  permalink: string;
  year: number;
  scope: string;
  by: string;
  ruc?: string | null;
  cliCommand: string;
  csvText?: string;
}): Promise<string> {
  const csvSha = opts.csvText ? await sha256HexBrowser(opts.csvText) : null;
  const prov = opts.envelope.provenance as BudgetEnvelope["provenance"] & {
    url?: string;
    page?: string;
    body_sha256?: string;
    fetched_at?: string;
    reglas_version?: string;
    source_feed?: string;
  };
  const payload = {
    schema: "amigable.receipt/1",
    generated_at: new Date().toISOString(),
    permalink: opts.permalink,
    entity: opts.envelope.entity
      ? {
          id: opts.envelope.entity.id,
          nombre: opts.envelope.entity.nombre,
          kind: opts.envelope.entity.kind,
          ruc: opts.ruc ?? null,
        }
      : null,
    query: {
      year: opts.year,
      scope: opts.scope,
      by: opts.by,
      source_feed: prov.source_feed ?? "diario",
    },
    as_of: prov.as_of,
    portal_url: prov.portal_url,
    url: prov.url ?? null,
    page: prov.page ?? "Navegar_7.aspx",
    body_sha256: prov.body_sha256 ?? null,
    fetched_at: prov.fetched_at ?? null,
    reglas_version: prov.reglas_version ?? "2026.1",
    citation: prov.citation,
    summary: opts.envelope.summary
      ? {
          pim: opts.envelope.summary.pim,
          devengado: opts.envelope.summary.devengado,
          saldo_por_devengar: opts.envelope.summary.fases.saldo_por_devengar,
          avance_pct: opts.envelope.summary.avance_pct,
        }
      : null,
    csv_sha256: csvSha,
    verify: {
      cli: `${opts.cliCommand} --evidence-dir ./evidencia`,
    },
    aviso:
      "Proyecto independiente, no oficial. Los datos provienen de MEF Consulta Amigable (SIAF).",
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export function safeFileSlug(raw: string): string {
  return raw.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 48) || "amigable";
}

export function downloadBlob(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

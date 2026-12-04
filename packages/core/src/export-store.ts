import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { getDefaultCacheDir } from "./cache.ts";
import { AmigableError } from "./errors.ts";
import type { ExportDescriptor } from "./types.ts";

export interface CursorPayload {
  v: 1;
  qh: string;
  as_of: string;
  off: number;
  lim: number;
}

/** Deterministic canonical JSON hash (key-sorted recursively) for cursor & export binding. */
function stableStringify(val: unknown): string {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) {
    return `[${val.map((item) => stableStringify(item)).join(",")}]`;
  }
  const obj = val as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

export function canonicalQueryHash(
  normalizedQuery: Record<string, unknown>,
): string {
  return createHash("sha256")
    .update(stableStringify(normalizedQuery), "utf8")
    .digest("hex");
}

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeAndValidateCursor(
  rawCursor: string,
  expectedQh: string,
  requestedLim?: number,
): CursorPayload {
  let parsed: unknown;
  try {
    const json = Buffer.from(rawCursor.trim(), "base64url").toString("utf8");
    parsed = JSON.parse(json);
  } catch {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: "Cursor inválido o corrupto. Reinicia la consulta sin cursor.",
      exitCode: 2,
    });
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: "Estructura de cursor inválida.",
      exitCode: 2,
    });
  }
  const p = parsed as Partial<CursorPayload>;
  if (
    p.v !== 1 ||
    typeof p.qh !== "string" ||
    typeof p.as_of !== "string" ||
    typeof p.off !== "number" ||
    !Number.isInteger(p.off) ||
    p.off < 0 ||
    typeof p.lim !== "number" ||
    !Number.isInteger(p.lim) ||
    p.lim < 1
  ) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: "Campos de cursor inválidos.",
      exitCode: 2,
    });
  }
  if (p.qh !== expectedQh) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message:
        "El cursor no corresponde a los parámetros actuales de la consulta. Mantén los mismos filtros/entidad/orden o reinicia sin cursor.",
      exitCode: 2,
      details: {
        cursor_qh: p.qh.slice(0, 12),
        expected_qh: expectedQh.slice(0, 12),
      },
    });
  }
  if (requestedLim !== undefined && requestedLim !== p.lim) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `El límite solicitado (${requestedLim}) difiere del límite fijado en el cursor (${p.lim}). Usa el mismo límite o reinicia sin cursor.`,
      exitCode: 2,
      details: { cursor_lim: p.lim, requested_lim: requestedLim },
    });
  }
  return p as CursorPayload;
}

export interface StoredExport {
  id: string;
  uri: string;
  csv: string;
  csv_sha256: string;
  row_count: number;
  columns: string[];
  size_bytes: number;
  as_of: string;
  source_sha256s: string[];
  created_at: string;
  expires_at: string;
}

const MAX_EXPORT_FILE_BYTES = 20 * 1024 * 1024; // 20 MiB per CSV
const MAX_EXPORT_TOTAL_BYTES = 200 * 1024 * 1024; // 200 MiB total cap
const MAX_MEM_EXPORTS = 16;
const exportMem = new Map<string, StoredExport>();

function exportDir(): string {
  return join(getDefaultCacheDir(), "exports");
}

function assertValidExportId(id: string): void {
  if (!/^[a-f0-9]{24}$/.test(id)) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `ID de exportación inválido: "${id}". Debe ser un identificador hexadecimal de 24 caracteres.`,
      exitCode: 2,
    });
  }
}

function escapeCsvCell(val: unknown, isNumericCol: boolean): string {
  if (val === null || val === undefined) return "";
  const s = String(val);
  if (isNumericCol) return s;
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

const NUMERIC_COLS = new Set([
  "year",
  "mes",
  "pia",
  "pim",
  "pim_anual",
  "certificacion",
  "comp_anual",
  "comp_mensual",
  "devengado",
  "girado",
  "avance_pct",
  "saldo_por_devengar",
  "yoy_pim_pct",
  "yoy_devengado_pct",
]);

/**
 * Serializes tidy rows to RFC-4180 UTF-8-with-BOM CSV.
 * Preserves leading zeros on code columns by quoting all non-numeric columns.
 */
export function serializeRowsToCsv(
  rows: Array<Record<string, unknown>>,
  columns: string[],
): string {
  const header = columns.join(",");
  const lines = rows.map((row) =>
    columns
      .map((col) => escapeCsvCell(row[col], NUMERIC_COLS.has(col)))
      .join(","),
  );
  return `\uFEFF${header}\r\n${lines.join("\r\n")}${lines.length > 0 ? "\r\n" : ""}`;
}

function pruneExportsDisk(dir: string): void {
  try {
    const entries = readdirSync(dir)
      .filter((f) => f.endsWith(".csv"))
      .map((f) => {
        const p = join(dir, f);
        const st = statSync(p);
        return { name: f, path: p, size: st.size, mtimeMs: st.mtimeMs };
      })
      .sort((a, b) => a.mtimeMs - b.mtimeMs);

    let total = entries.reduce((acc, e) => acc + e.size, 0);
    for (const e of entries) {
      if (total <= MAX_EXPORT_TOTAL_BYTES) break;
      try {
        unlinkSync(e.path);
        const metaP = e.path.replace(/\.csv$/, ".meta.json");
        if (existsSync(metaP)) unlinkSync(metaP);
        total -= e.size;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

export function saveCsvExport(opts: {
  queryHash: string;
  asOf: string;
  formatTag: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
  sourceSha256s: string[];
}): ExportDescriptor {
  const id = createHash("sha256")
    .update(`${opts.queryHash}|${opts.asOf}|${opts.formatTag}`, "utf8")
    .digest("hex")
    .slice(0, 24);
  const uri = `amigable://export/${id}`;
  const csv = serializeRowsToCsv(opts.rows, opts.columns);
  const sizeBytes = Buffer.byteLength(csv, "utf8");
  if (sizeBytes > MAX_EXPORT_FILE_BYTES) {
    throw new AmigableError({
      code: "TOO_LARGE",
      message: `El archivo CSV supera el límite de 20 MiB (${Math.round(sizeBytes / 1048576)} MiB). Filtra por entidad, año o categoría.`,
      exitCode: 2,
    });
  }
  const csvSha256 = createHash("sha256").update(csv, "utf8").digest("hex");
  const ttlMs = process.env.VERCEL === "1" ? 3_600_000 : 86_400_000;
  const createdAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlMs).toISOString();

  const stored: StoredExport = {
    id,
    uri,
    csv,
    csv_sha256: csvSha256,
    row_count: opts.rows.length,
    columns: opts.columns,
    size_bytes: sizeBytes,
    as_of: opts.asOf,
    source_sha256s: [...new Set(opts.sourceSha256s)],
    created_at: createdAt,
    expires_at: expiresAt,
  };

  if (exportMem.has(id)) exportMem.delete(id);
  exportMem.set(id, stored);
  if (exportMem.size > MAX_MEM_EXPORTS) {
    const oldest = exportMem.keys().next().value;
    if (oldest) exportMem.delete(oldest);
  }

  try {
    const dir = exportDir();
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${id}.csv`), csv, "utf8");
    const { csv: _omit, ...meta } = stored;
    writeFileSync(join(dir, `${id}.meta.json`), JSON.stringify(meta), "utf8");
    pruneExportsDisk(dir);
  } catch {
    // Non-fatal in read-only sandboxes
  }

  return {
    uri,
    id,
    mime_type: "text/csv",
    row_count: opts.rows.length,
    columns: opts.columns,
    csv_sha256: csvSha256,
    size_bytes: sizeBytes,
    expires_at: expiresAt,
    preview: opts.rows.slice(0, 10),
  };
}

export function getCsvExportById(id: string): StoredExport | null {
  assertValidExportId(id);
  const now = Date.now();
  const mem = exportMem.get(id);
  if (mem) {
    if (Date.parse(mem.expires_at) > now) return mem;
    exportMem.delete(id);
    return null;
  }
  try {
    const dir = exportDir();
    const csvPath = join(dir, `${id}.csv`);
    const metaPath = join(dir, `${id}.meta.json`);
    if (!existsSync(csvPath) || !existsSync(metaPath)) return null;
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as Omit<
      StoredExport,
      "csv"
    >;
    if (Date.parse(meta.expires_at) <= now) return null;
    const csv = readFileSync(csvPath, "utf8");
    const rec: StoredExport = { ...meta, csv };
    exportMem.set(id, rec);
    return rec;
  } catch {
    return null;
  }
}

export function listRecentExports(): Array<Omit<StoredExport, "csv">> {
  const now = Date.now();
  return [...exportMem.values()]
    .filter((e) => Date.parse(e.expires_at) > now)
    .reverse()
    .map(({ csv: _omit, ...meta }) => meta);
}

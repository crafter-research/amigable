import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, platform } from "node:os";
import { join } from "node:path";

export interface CachedHtmlEntry {
  url: string;
  as_of: string;
  fetched_at: string;
  body_sha256: string;
  html: string;
}

export interface CutoffProbeEntry {
  year: number;
  as_of: string;
  probed_at_ms: number;
}

export function getDefaultCacheDir(): string {
  if (process.env.AMIGABLE_CACHE_DIR) return process.env.AMIGABLE_CACHE_DIR;
  if (process.env.VERCEL === "1") return "/tmp/amigable-cache";
  if (platform() === "win32" && process.env.LOCALAPPDATA) {
    return join(process.env.LOCALAPPDATA, "amigable");
  }
  if (process.env.XDG_CACHE_HOME) {
    return join(process.env.XDG_CACHE_HOME, "amigable");
  }
  return join(homedir(), ".cache", "amigable");
}

export function sha256Hex(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function atomicWriteFile(filePath: string, content: string): void {
  const dir = join(filePath, "..");
  mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmpPath, content, "utf8");
  renameSync(tmpPath, filePath);
}

export class DiskCache {
  readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = baseDir ?? getDefaultCacheDir();
  }

  private pagePath(url: string): string {
    return join(this.baseDir, "pages", `${sha256Hex(url)}.json`);
  }

  private cutoffPath(
    year: number,
    source: "diario" | "mensual" = "diario",
  ): string {
    return join(this.baseDir, "cutoffs", `${source}-${year}.json`);
  }

  getPage(url: string, requiredAsOf?: string): CachedHtmlEntry | null {
    try {
      const raw = readFileSync(this.pagePath(url), "utf8");
      const entry = JSON.parse(raw) as CachedHtmlEntry;
      if (!entry.html || !entry.as_of) return null;
      if (requiredAsOf && entry.as_of !== requiredAsOf) return null;
      return entry;
    } catch {
      return null;
    }
  }

  setPage(entry: CachedHtmlEntry): void {
    try {
      atomicWriteFile(this.pagePath(entry.url), JSON.stringify(entry));
    } catch {
      // Cache write errors should not break read-only queries
    }
  }

  invalidatePage(url: string): void {
    try {
      unlinkSync(this.pagePath(url));
    } catch {
      // ignore missing
    }
  }

  getCutoffProbe(
    year: number,
    maxAgeMs: number,
    source: "diario" | "mensual" = "diario",
  ): CutoffProbeEntry | null {
    try {
      const raw = readFileSync(this.cutoffPath(year, source), "utf8");
      const entry = JSON.parse(raw) as CutoffProbeEntry;
      if (!entry.as_of || !Number.isFinite(entry.probed_at_ms)) return null;
      if (Date.now() - entry.probed_at_ms > maxAgeMs) return null;
      return entry;
    } catch {
      return null;
    }
  }

  setCutoffProbe(
    year: number,
    as_of: string,
    source: "diario" | "mensual" = "diario",
  ): void {
    try {
      const entry: CutoffProbeEntry = {
        year,
        as_of,
        probed_at_ms: Date.now(),
      };
      atomicWriteFile(this.cutoffPath(year, source), JSON.stringify(entry));
    } catch {
      // ignore cache write failure
    }
  }

  catalogPath(year: number): string {
    return join(this.baseDir, "catalogs", `catalog-${year}.json`);
  }
}

export function writeEvidenceArtifact(
  evidenceDir: string,
  payload: {
    command: string;
    url: string;
    portal_url: string;
    as_of: string;
    fetched_at: string;
    body_sha256: string;
    html: string;
    envelope?: unknown;
  },
): { html_path: string; receipt_path: string } {
  mkdirSync(evidenceDir, { recursive: true });
  const stamp = payload.fetched_at.replace(/[:.]/g, "-");
  const shortHash = payload.body_sha256.slice(0, 10);
  const htmlPath = join(evidenceDir, `${stamp}-${shortHash}.html`);
  const receiptPath = join(evidenceDir, `${stamp}-${shortHash}.receipt.json`);
  atomicWriteFile(htmlPath, payload.html);
  const receipt = {
    schemaVersion: "1",
    command: payload.command,
    url: payload.url,
    portal_url: payload.portal_url,
    as_of: payload.as_of,
    fetched_at: payload.fetched_at,
    body_sha256: payload.body_sha256,
    html_file: htmlPath,
    envelope: payload.envelope ?? null,
  };
  atomicWriteFile(receiptPath, JSON.stringify(receipt, null, 2));
  return { html_path: htmlPath, receipt_path: receiptPath };
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type CachedHtmlEntry,
  DiskCache,
  getDefaultCacheDir,
  sha256Hex,
} from "./cache.ts";
import { DEFAULT_YEAR } from "./dimensions.ts";
import { AmigableError } from "./errors.ts";
import { parseNavegarHtml } from "./parse.ts";
import { BASE_ORIGIN, pathsForSource } from "./query.ts";
import type { ParsedPage, SourceFeed } from "./types.ts";

export const AMIGABLE_VERSION = "0.1.10";
export const USER_AGENT = `amigable/${AMIGABLE_VERSION} (+https://github.com/crafter-research/amigable)`;
const MAX_BODY_BYTES = 25 * 1024 * 1024;

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface TransportConfig {
  minIntervalMs?: number;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: FetchLike;
  cache?: DiskCache;
}

export interface FetchPageResult {
  url: string;
  html: string;
  parsed: ParsedPage;
  fetched_at: string;
  body_sha256: string;
  cache: "hit" | "miss" | "bypass";
}

// Module-level singleton serial queue so concurrent callers never burst against MEF / Imperva.
let queueTail: Promise<void> = Promise.resolve();
let lastRequestStartMs = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enqueueSerial<T>(
  minIntervalMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  const run = async (): Promise<T> => {
    if (minIntervalMs > 0 && lastRequestStartMs > 0) {
      const elapsed = Date.now() - lastRequestStartMs;
      if (elapsed < minIntervalMs) {
        await sleep(minIntervalMs - elapsed);
      }
    }
    lastRequestStartMs = Date.now();
    return fn();
  };
  const next = queueTail.then(run, run);
  queueTail = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function readTextBounded(
  res: Response,
  maxBytes: number,
): Promise<string> {
  const contentLength = res.headers.get("content-length");
  if (contentLength && Number(contentLength) > maxBytes) {
    await res.body?.cancel();
    throw new AmigableError({
      code: "UPSTREAM_HTTP_ERROR",
      message: `Respuesta HTML supera límite seguro de ${maxBytes} bytes (${contentLength}).`,
      exitCode: 4,
      retryable: false,
    });
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new AmigableError({
      code: "UPSTREAM_HTTP_ERROR",
      message: `Respuesta HTML supera límite seguro de ${maxBytes} bytes.`,
      exitCode: 4,
      retryable: false,
    });
  }
  return text;
}

export interface StoredEvidenceRecord {
  body_sha256: string;
  url: string;
  portal_url: string | null;
  as_of: string;
  fetched_at: string;
  html: string;
}

const MAX_EVIDENCE_LRU = 32;
const evidenceLru = new Map<string, StoredEvidenceRecord>();

function evidenceDiskPath(sha256: string): string {
  return join(getDefaultCacheDir(), "evidence", `${sha256}.json`);
}

export function recordEvidenceHtml(rec: StoredEvidenceRecord): void {
  if (evidenceLru.has(rec.body_sha256)) {
    evidenceLru.delete(rec.body_sha256);
  }
  evidenceLru.set(rec.body_sha256, rec);
  if (evidenceLru.size > MAX_EVIDENCE_LRU) {
    const oldest = evidenceLru.keys().next().value;
    if (oldest) evidenceLru.delete(oldest);
  }
  // Best-effort durable disk copy under cacheDir/evidence/<sha256>.json
  try {
    const dir = join(getDefaultCacheDir(), "evidence");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      evidenceDiskPath(rec.body_sha256),
      JSON.stringify(rec),
      "utf8",
    );
  } catch {
    // Non-fatal in read-only sandboxes
  }
}

export function getEvidenceBySha256(
  sha256: string,
): StoredEvidenceRecord | null {
  const key = sha256.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(key)) return null;
  const mem = evidenceLru.get(key);
  if (mem) return mem;
  try {
    const p = evidenceDiskPath(key);
    if (existsSync(p)) {
      const rec = JSON.parse(readFileSync(p, "utf8")) as StoredEvidenceRecord;
      if (rec.body_sha256 === key && typeof rec.html === "string") {
        evidenceLru.set(key, rec);
        return rec;
      }
    }
  } catch {
    // Ignore corrupted cache entry
  }
  return null;
}

export function listRecentEvidence(): Array<
  Omit<StoredEvidenceRecord, "html"> & { size_bytes: number }
> {
  return [...evidenceLru.values()].reverse().map(({ html, ...meta }) => ({
    ...meta,
    size_bytes: Buffer.byteLength(html, "utf8"),
  }));
}

const defaultCache = new DiskCache();

export class MefTransport {
  readonly minIntervalMs: number;
  readonly timeoutMs: number;
  readonly maxRetries: number;
  readonly fetchImpl: FetchLike;
  readonly cache: DiskCache;

  constructor(cfg: TransportConfig = {}) {
    this.minIntervalMs = cfg.minIntervalMs ?? 1000;
    this.timeoutMs = cfg.timeoutMs ?? 30_000;
    this.maxRetries = cfg.maxRetries ?? 2;
    this.fetchImpl = cfg.fetchImpl ?? ((input, init) => fetch(input, init));
    this.cache = cfg.cache ?? defaultCache;
  }

  async fetchRawHtml(
    url: string,
    portalUrl?: string,
    externalSignal?: AbortSignal,
  ): Promise<{ html: string; fetched_at: string; body_sha256: string }> {
    let attempt = 0;
    let lastErr: unknown;

    while (attempt <= this.maxRetries) {
      if (externalSignal?.aborted) {
        const abortErr = new Error("Request cancelled");
        abortErr.name = "AbortError";
        throw abortErr;
      }
      try {
        // Keep the AbortController timer and serial queue active until the full response body is consumed!
        const html = await enqueueSerial(this.minIntervalMs, async () => {
          if (externalSignal?.aborted) {
            const abortErr = new Error("Request cancelled");
            abortErr.name = "AbortError";
            throw abortErr;
          }
          const controller = new AbortController();
          const onAbort = () => controller.abort();
          externalSignal?.addEventListener("abort", onAbort, { once: true });
          const timer = setTimeout(() => controller.abort(), this.timeoutMs);
          try {
            const res = await this.fetchImpl(url, {
              method: "GET",
              redirect: "follow",
              signal: controller.signal,
              headers: {
                "User-Agent": USER_AGENT,
                Accept:
                  "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "es-PE,es;q=0.9",
              },
            });

            if (res.status === 403) {
              await res.body?.cancel();
              throw new AmigableError({
                code: "UPSTREAM_BLOCKED",
                message:
                  "El portal MEF (Imperva) devolvió HTTP 403. amigable no evade WAF; espera unos minutos o abre la consulta en tu navegador.",
                exitCode: 4,
                retryable: true,
                details: { status: 403, url, portal_url: portalUrl ?? null },
                nextSteps: [
                  ...(portalUrl
                    ? [
                        {
                          why: "Abrir esta misma consulta en el navegador oficial del MEF",
                          cli: portalUrl,
                        },
                      ]
                    : []),
                  {
                    why: "Verificar estado del portal más tarde",
                    cli: "amigable doctor",
                  },
                ],
              });
            }

            if (res.status >= 500) {
              await res.body?.cancel();
              throw new AmigableError({
                code: "UPSTREAM_HTTP_ERROR",
                message: `Error temporal HTTP ${res.status} en apps5.mineco.gob.pe.`,
                exitCode: 4,
                retryable: true,
                details: { status: res.status, url },
              });
            }

            if (!res.ok) {
              await res.body?.cancel();
              throw new AmigableError({
                code: "UPSTREAM_HTTP_ERROR",
                message: `Respuesta HTTP ${res.status} inesperada de apps5.mineco.gob.pe.`,
                exitCode: 4,
                retryable: false,
                details: { status: res.status, url },
              });
            }

            return await readTextBounded(res, MAX_BODY_BYTES);
          } finally {
            clearTimeout(timer);
            externalSignal?.removeEventListener("abort", onAbort);
          }
        });

        const fetched_at = new Date().toISOString();
        const body_sha256 = sha256Hex(html);
        return { html, fetched_at, body_sha256 };
      } catch (err) {
        if (externalSignal?.aborted) {
          throw err;
        }
        if (
          err instanceof AmigableError &&
          (!err.retryable || err.code === "UPSTREAM_BLOCKED")
        ) {
          throw err;
        }
        const isAbort = err instanceof Error && err.name === "AbortError";
        lastErr = isAbort
          ? new AmigableError({
              code: "UPSTREAM_TIMEOUT",
              message: `Timeout tras ${this.timeoutMs} ms consultando apps5.mineco.gob.pe.`,
              exitCode: 4,
              retryable: true,
              details: { timeout_ms: this.timeoutMs, url },
              cause: err,
            })
          : err;

        if (attempt >= this.maxRetries) {
          if (lastErr instanceof AmigableError) throw lastErr;
          throw new AmigableError({
            code: "UPSTREAM_HTTP_ERROR",
            message: `Fallo de red consultando apps5.mineco.gob.pe: ${err instanceof Error ? err.message : String(err)}`,
            exitCode: 4,
            retryable: true,
            details: { url },
            cause: err,
          });
        }
        attempt += 1;
        const jitter = 250 + Math.floor(Math.random() * 400);
        await sleep(500 * attempt + jitter);
      }
    }

    throw new AmigableError({
      code: "UPSTREAM_HTTP_ERROR",
      message: "No se pudo completar la petición al MEF.",
      exitCode: 4,
      cause: lastErr,
    });
  }

  async getCurrentCutoff(
    year: number,
    noCache = false,
    source: SourceFeed = "diario",
  ): Promise<string> {
    const maxAgeMs =
      year >= DEFAULT_YEAR ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
    if (!noCache) {
      const cached = this.cache.getCutoffProbe(year, maxAgeMs, source);
      if (cached) return cached.as_of;
    }
    const { queryPath } = pathsForSource(source);
    const probeUrl = `${BASE_ORIGIN}${queryPath}?_uhc=yes&0=&y=${year}&ap=ActProy&cpage=1&psize=10`;
    const { html, fetched_at, body_sha256 } = await this.fetchRawHtml(probeUrl);
    const parsed = parseNavegarHtml(html, probeUrl);
    this.cache.setCutoffProbe(year, parsed.as_of, source);
    this.cache.setPage({
      url: probeUrl,
      as_of: parsed.as_of,
      fetched_at,
      body_sha256,
      html,
    });
    return parsed.as_of;
  }

  async fetchParsedPage(
    url: string,
    opts: {
      year: number;
      source?: SourceFeed;
      portalUrl?: string;
      noCache?: boolean;
      expectedAsOf?: string;
    },
  ): Promise<FetchPageResult> {
    const source: SourceFeed = opts.source ?? "diario";
    if (!opts.noCache) {
      const requiredAsOf =
        opts.expectedAsOf ??
        (await this.getCurrentCutoff(opts.year, false, source));
      const hit = this.cache.getPage(url, requiredAsOf);
      if (hit) {
        const parsed = parseNavegarHtml(hit.html, url);
        if (opts.expectedAsOf && parsed.as_of !== opts.expectedAsOf) {
          throw new AmigableError({
            code: "MIXED_CUTOFF",
            message: `Corte inconsistente en caché (${opts.year}): esperado ${opts.expectedAsOf}, encontrado ${parsed.as_of}.`,
            exitCode: 5,
            retryable: true,
            details: {
              expected_as_of: opts.expectedAsOf,
              actual_as_of: parsed.as_of,
              url,
            },
          });
        }
        recordEvidenceHtml({
          body_sha256: hit.body_sha256,
          url,
          portal_url: opts.portalUrl ?? null,
          as_of: parsed.as_of,
          fetched_at: hit.fetched_at,
          html: hit.html,
        });
        return {
          url,
          html: hit.html,
          parsed,
          fetched_at: hit.fetched_at,
          body_sha256: hit.body_sha256,
          cache: "hit",
        };
      }
    }

    const { html, fetched_at, body_sha256 } = await this.fetchRawHtml(
      url,
      opts.portalUrl,
    );
    const parsed = parseNavegarHtml(html, url);

    // Always validate expectedAsOf on freshly fetched HTML BEFORE storing/returning!
    if (opts.expectedAsOf && parsed.as_of !== opts.expectedAsOf) {
      // Update probe to newest cutoff so a single retry can converge cleanly
      this.cache.setCutoffProbe(opts.year, parsed.as_of, source);
      throw new AmigableError({
        code: "MIXED_CUTOFF",
        message: `El corte SIAF del año ${opts.year} cambió durante la consulta: esperado ${opts.expectedAsOf}, recibido ${parsed.as_of}.`,
        exitCode: 5,
        retryable: true,
        details: {
          expected_as_of: opts.expectedAsOf,
          actual_as_of: parsed.as_of,
          url,
        },
      });
    }

    this.cache.setCutoffProbe(opts.year, parsed.as_of, source);
    if (!opts.noCache) {
      const entry: CachedHtmlEntry = {
        url,
        as_of: parsed.as_of,
        fetched_at,
        body_sha256,
        html,
      };
      this.cache.setPage(entry);
    }
    recordEvidenceHtml({
      body_sha256,
      url,
      portal_url: opts.portalUrl ?? null,
      as_of: parsed.as_of,
      fetched_at,
      html,
    });
    return {
      url,
      html,
      parsed,
      fetched_at,
      body_sha256,
      cache: opts.noCache ? "bypass" : "miss",
    };
  }
}

export const defaultTransport = new MefTransport();

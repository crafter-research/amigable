import { existsSync, readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";
import { rootCertificates } from "node:tls";
import { PACKAGE_ROOT } from "./catalog.ts";
import { AmigableError } from "./errors.ts";
import { formatCentavos, parseCentavos, sanitizeLabel } from "./parse.ts";
import { ENTRUST_OV_TLS_ISSUING_RSA_CA_2_PEM } from "./ssi-ca.ts";
import { USER_AGENT } from "./transport.ts";
import type { ExactDecimalString } from "./types.ts";

export const SSI_DET_ENDPOINT =
  "https://ofi5.mef.gob.pe/invierteWS/Ssi/traeDetInvSSI";

export interface SsiProjectFicha {
  cui: string;
  nombre: string;
  tipo_formato: string | null;
  marco: string | null;
  situacion: string | null;
  estado: string | null;
  sector: string | null;
  entidad: string | null;
  funcion: string | null;
  programa: string | null;
  subprograma: string | null;
  uei: string | null;
  uf: string | null;
  opmi: string | null;
  departamento?: string | null;
  provincia?: string | null;
  distrito?: string | null;
  modalidad_ejecucion: string | null;
  beneficiarios: number | null;
  monto_viable: ExactDecimalString | null;
  costo_actualizado: ExactDecimalString | null;
  devengado_acumulado: ExactDecimalString | null;
  variacion_costo_pct: number | null;
  avance_financiero_acum_pct: number | null;
  avance_fisico_pct: number | null;
  brecha_financiero_fisico_pp: number | null;
  fecha_registro: string | null;
  fecha_viabilidad: string | null;
  fecha_inicio_ejecucion: string | null;
  fecha_fin_ejecucion: string | null;
  fecha_ult_act_f12b: string | null;
  tiene_expediente_tecnico: boolean | null;
  cierre_registrado: boolean | null;
  ssi_url: string;
  source_endpoint: string;
}

export function buildSsiUrl(cui: string): string {
  return `https://ofi5.mef.gob.pe/ssi/Ssi/Index?codigo=${encodeURIComponent(cui)}&tipo=2`;
}

/** Parses ASP.NET JSON date `/Date(1795472239000)/` into `YYYY-MM-DD`. */
export function parseDotNetDate(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const m = raw.match(/\/Date\((-?\d+)\)\//);
  if (!m?.[1]) return null;
  const ms = Number(m[1]);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function cleanStr(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = sanitizeLabel(raw).replace(/\s+/g, " ").trim();
  return s.length > 0 ? s : null;
}

function toExactCentavos(raw: unknown, allowZero = false): number | null {
  let str: string | null = null;
  if (typeof raw === "string") {
    const cleaned = raw.replace(/,/g, "").trim();
    if (cleaned.length > 0) str = cleaned;
  } else if (typeof raw === "number" && Number.isFinite(raw)) {
    str = raw.toFixed(2);
  }
  if (!str) return null;
  // Normalize scientific or >2 decimal strings cleanly into integer centavos without binary float drift
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(str);
  if (!m) return null;
  const fracRaw = (m[3] ?? "").slice(0, 3);
  const twoDigits = fracRaw.slice(0, 2).padEnd(2, "0");
  const thirdDigit = fracRaw.length >= 3 ? Number(fracRaw[2]) : 0;
  const baseStr = `${m[1]}${m[2]}.${twoDigits}`;
  let c = parseCentavos(baseStr);
  if (c === null) return null;
  if (thirdDigit >= 5) c += c < 0 ? -1 : 1;
  if (!allowZero && c <= 0) return null;
  if (allowZero && c < 0) return null;
  return c;
}

function toExactDecimal(raw: unknown): ExactDecimalString | null {
  const c = toExactCentavos(raw, false);
  return c !== null ? formatCentavos(c) : null;
}

function toOptionalNum(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim()) {
    const n = Number(raw.replace(/,/g, "").trim());
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function toYesNo(raw: unknown): boolean | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toUpperCase();
  if (s === "SI" || s === "SÍ") return true;
  if (s === "NO") return false;
  return null;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function parseSsiDetPayload(
  cui: string,
  payload: unknown,
): SsiProjectFicha | null {
  const row = Array.isArray(payload) ? payload[0] : payload;
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;

  const nombre = cleanStr(r.NOMBRE_INVERSION);
  if (!nombre) return null;

  const montoViableC = toExactCentavos(r.MTO_VIABLE, false);
  const costoActC = toExactCentavos(r.COSTO_ACTUALIZADO, false);
  const devAcumC = toExactCentavos(r.DEV_ACUMULADO, true);
  const avanFisRaw = toOptionalNum(r.AVAN_FISICO);
  const benefRaw = toOptionalNum(r.BENEFICIARIO);

  const monto_viable =
    montoViableC !== null ? formatCentavos(montoViableC) : null;
  const costo_actualizado =
    costoActC !== null ? formatCentavos(costoActC) : null;
  const devengado_acumulado =
    devAcumC !== null ? formatCentavos(devAcumC) : null;

  const variacion_costo_pct =
    montoViableC !== null &&
    montoViableC > 0 &&
    costoActC !== null &&
    costoActC > 0
      ? round1(((costoActC - montoViableC) / montoViableC) * 100)
      : null;

  const avance_financiero_acum_pct =
    costoActC !== null && costoActC > 0 && devAcumC !== null && devAcumC >= 0
      ? round1((devAcumC / costoActC) * 100)
      : null;

  const avance_fisico_pct =
    avanFisRaw !== null && avanFisRaw >= 0 ? round1(avanFisRaw) : null;

  const brecha_financiero_fisico_pp =
    avance_financiero_acum_pct !== null && avance_fisico_pct !== null
      ? round1(avance_financiero_acum_pct - avance_fisico_pct)
      : null;

  return {
    cui,
    nombre,
    tipo_formato: cleanStr(r.TIPO_FORMATO),
    marco: cleanStr(r.MARCO),
    situacion: cleanStr(r.SITUACION),
    estado: cleanStr(r.ESTADO),
    sector: cleanStr(r.SECTOR),
    entidad: cleanStr(r.ENTIDAD),
    funcion: cleanStr(r.FUNCION),
    programa: cleanStr(r.DES_PROGRAMA),
    subprograma: cleanStr(r.DES_SUB_PROGRAMA),
    uei: cleanStr(r.DES_UNIDAD_UEI),
    uf: cleanStr(r.DES_UNIDAD_UF),
    opmi: cleanStr(r.NOMBRE_OPMI),
    modalidad_ejecucion: cleanStr(r.MODAL_EJEC),
    beneficiarios:
      benefRaw !== null && benefRaw > 0 ? Math.round(benefRaw) : null,
    monto_viable,
    costo_actualizado,
    devengado_acumulado,
    variacion_costo_pct,
    avance_financiero_acum_pct,
    avance_fisico_pct,
    brecha_financiero_fisico_pp,
    fecha_registro: parseDotNetDate(r.FEC_REGISTRO),
    fecha_viabilidad: parseDotNetDate(r.FEC_VIABLE),
    fecha_inicio_ejecucion: cleanStr(r.FEC_INI_EJ),
    fecha_fin_ejecucion: cleanStr(r.FEC_FIN_EJ),
    fecha_ult_act_f12b: parseDotNetDate(r.FECHA_ULT_ACT_F12B),
    tiene_expediente_tecnico: toYesNo(r.ET_REGISTRADO),
    cierre_registrado: toYesNo(r.CIERRE_REGISTRADO),
    ssi_url: buildSsiUrl(cui),
    source_endpoint: SSI_DET_ENDPOINT,
  };
}

const SSI_CA_BUNDLE = [
  ...rootCertificates,
  ENTRUST_OV_TLS_ISSUING_RSA_CA_2_PEM,
];

function postFormStrictTls(
  url: string,
  body: string,
  timeoutMs: number,
): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: "POST",
        ca: SSI_CA_BUNDLE,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Content-Length": Buffer.byteLength(body, "utf8"),
          "User-Agent": USER_AGENT,
          Accept: "application/json, text/plain, */*",
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > 2 * 1024 * 1024) {
            clearTimeout(timer);
            req.destroy(new Error("SSI response exceeds 2 MiB"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          clearTimeout(timer);
          resolve({
            status: res.statusCode ?? 0,
            text: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    const timer = setTimeout(() => {
      req.destroy(new Error(`SSI timeout after ${timeoutMs}ms`));
    }, timeoutMs);
    req.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    req.write(body);
    req.end();
  });
}

let cachedSsiSnapshot: Record<string, SsiProjectFicha> | null | undefined;

function lookupBundledSsiSnapshot(cui: string): SsiProjectFicha | null {
  if (cachedSsiSnapshot === undefined) {
    const p = join(PACKAGE_ROOT, "data", "ssi-top-snapshot.json");
    if (existsSync(p)) {
      try {
        const parsed = JSON.parse(readFileSync(p, "utf8")) as {
          by_cui?: Record<string, SsiProjectFicha>;
        };
        cachedSsiSnapshot = parsed.by_cui ?? null;
      } catch {
        cachedSsiSnapshot = null;
      }
    } else {
      cachedSsiSnapshot = null;
    }
  }
  return cachedSsiSnapshot?.[cui] ?? null;
}

export async function fetchSsiProjectFicha(
  rawCui: string,
  opts: {
    timeoutMs?: number;
    fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  } = {},
): Promise<
  { ok: true; ficha: SsiProjectFicha } | { ok: false; reason: string }
> {
  const cui = rawCui.trim();
  if (!/^\d{4,8}$/.test(cui)) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `CUI inválido: "${rawCui}". Debe contener entre 4 y 8 dígitos (ej. 2640680).`,
      exitCode: 2,
    });
  }

  const isCloud = process.env.VERCEL === "1";
  // On cloud deployments where ofi5.mef.gob.pe drops datacenter IPs, check the daily
  // official MEF Datos Abiertos snapshot first for instant verified F12-B data.
  if (isCloud && !opts.fetchImpl) {
    const snap = lookupBundledSsiSnapshot(cui);
    if (snap) return { ok: true, ficha: snap };
  }

  const customBase = process.env.AMIGABLE_SSI_BASE_URL?.trim();
  const endpoint = customBase
    ? `${customBase.replace(/\/$/, "")}/invierteWS/Ssi/traeDetInvSSI`
    : SSI_DET_ENDPOINT;
  const defaultTimeout = isCloud ? 8_000 : 12_000;
  const timeoutMs = opts.timeoutMs ?? defaultTimeout;
  const maxAttempts = isCloud || opts.fetchImpl ? 1 : 2;
  const body = `id=${encodeURIComponent(cui)}&tipo=SSI`;

  let lastReason = "Error desconocido consultando Invierte.pe SSI";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      let status: number;
      let text: string;
      if (opts.fetchImpl) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await opts.fetchImpl(endpoint, {
            method: "POST",
            signal: controller.signal,
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "User-Agent": USER_AGENT,
              Accept: "application/json, text/plain, */*",
            },
            body,
          });
          status = res.status;
          text = await res.text();
        } finally {
          clearTimeout(timer);
        }
      } else {
        const res = await postFormStrictTls(endpoint, body, timeoutMs);
        status = res.status;
        text = res.text;
      }

      if (status < 200 || status >= 300) {
        lastReason = `Invierte.pe SSI devolvió HTTP ${status}`;
        if (status >= 500 && attempt < maxAttempts) continue;
        const fallback = !opts.fetchImpl ? lookupBundledSsiSnapshot(cui) : null;
        if (fallback) return { ok: true, ficha: fallback };
        return { ok: false, reason: lastReason };
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        return { ok: false, reason: "Respuesta no-JSON desde Invierte.pe SSI" };
      }
      const ficha = parseSsiDetPayload(cui, json);
      if (!ficha) {
        const fallback = !opts.fetchImpl ? lookupBundledSsiSnapshot(cui) : null;
        if (fallback) return { ok: true, ficha: fallback };
        return {
          ok: false,
          reason: `CUI ${cui} sin ficha detallada registrada en Invierte.pe SSI`,
        };
      }
      return { ok: true, ficha };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastReason = isCloud
        ? `Invierte.pe SSI (ofi5.mef.gob.pe) no respondió en ${timeoutMs} ms desde la nube (${msg}); ofi5 suele restringir IPs de datacenter. Consulta la ficha en vivo localmente con \`npx amigable project get ${cui}\` o en ${buildSsiUrl(cui)}.`
        : `No se pudo consultar Invierte.pe SSI (${msg})`;
      if (attempt < maxAttempts) continue;
    }
  }
  const fallback = !opts.fetchImpl ? lookupBundledSsiSnapshot(cui) : null;
  if (fallback) return { ok: true, ficha: fallback };
  return { ok: false, reason: lastReason };
}

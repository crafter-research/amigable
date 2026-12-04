import {
  AmigableError,
  MAX_SUPPORTED_YEAR,
  MIN_SUPPORTED_YEAR,
} from "@amigable/core";

/**
 * Per-instance upstream circuit breaker against MEF/Imperva 403 blocks.
 * When tripped, no upstream calls touch MEF for 5 minutes (300s).
 */
let circuitOpenUntilMs = 0;

export function isUpstreamCircuitOpen(): boolean {
  return Date.now() < circuitOpenUntilMs;
}

export function getCircuitRetryAfterSec(): number {
  return Math.max(1, Math.ceil((circuitOpenUntilMs - Date.now()) / 1000));
}

export function tripUpstreamCircuit(cooldownMs = 300_000): void {
  circuitOpenUntilMs = Date.now() + cooldownMs;
}

export function resetUpstreamCircuit(): void {
  circuitOpenUntilMs = 0;
}

export async function withUpstreamGuard<T>(fn: () => Promise<T>): Promise<T> {
  if (isUpstreamCircuitOpen()) {
    throw new AmigableError({
      code: "UPSTREAM_BLOCKED",
      message:
        "Protección activa ante bloqueo temporal del portal MEF. Intenta nuevamente en unos minutos.",
      exitCode: 4,
      retryable: true,
      details: { retry_after_sec: getCircuitRetryAfterSec() },
    });
  }
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AmigableError && err.code === "UPSTREAM_BLOCKED") {
      tripUpstreamCircuit(300_000);
    }
    throw err;
  }
}

export function cacheHeadersForStatus(status: number): Record<string, string> {
  if (status >= 200 && status < 300) {
    return {
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    };
  }
  if (status === 400 || status === 404) {
    return { "Cache-Control": "public, s-maxage=300" };
  }
  return { "Cache-Control": "no-store" };
}

export class ApiValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ApiValidationError";
  }
}

const VALID_BY = new Set([
  "nivel",
  "sector",
  "pliego",
  "ejecutora",
  "departamento",
  "provincia",
  "municipalidad",
  "categoria",
  "proyecto",
  "meta",
  "funcion",
  "division",
  "grupo_funcional",
  "fuente",
  "rubro",
  "generica",
  "subgenerica",
  "especifica",
  "ubicacion",
  "trimestre",
  "mes",
]);

const SORT_RX =
  /^-?(pia|pim|certificacion|comp_anual|comp_mensual|devengado|girado|avance|saldo)$/;
const CONTROL_RX = /[\x00-\x1f\x7f]/;

export function assertAllowedParams(
  sp: URLSearchParams,
  allowed: readonly string[],
): void {
  const allow = new Set(allowed);
  for (const key of sp.keys()) {
    if (!allow.has(key)) {
      throw new ApiValidationError(`Parámetro no permitido: "${key}".`);
    }
  }
}

export function parseSafeYear(
  raw: string | null,
  fallback: number,
): number {
  if (!raw) return fallback;
  if (!/^\d{4}$/.test(raw)) {
    throw new ApiValidationError(`Año inválido: "${raw}".`);
  }
  const yr = Number(raw);
  if (yr < MIN_SUPPORTED_YEAR || yr > MAX_SUPPORTED_YEAR) {
    throw new ApiValidationError(
      `Año fuera de rango (${MIN_SUPPORTED_YEAR}-${MAX_SUPPORTED_YEAR}): ${yr}.`,
    );
  }
  return yr;
}

export function parseSafeSource(raw: string | null): "diario" | "mensual" {
  if (!raw || raw === "diario") return "diario";
  if (raw === "mensual") return "mensual";
  throw new ApiValidationError(`Fuente inválida: "${raw}".`);
}

export function parseSafeScope(
  raw: string | null,
): "todo" | "actividades" | "proyectos" {
  if (!raw || raw === "todo") return "todo";
  if (raw === "actividades" || raw === "proyectos") return raw;
  if (raw === "obras") return "proyectos";
  throw new ApiValidationError(`Tipo de gasto inválido: "${raw}".`);
}

export function parseSafeBy(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (!VALID_BY.has(v)) {
    throw new ApiValidationError(`Dimensión "by" inválida: "${raw}".`);
  }
  return v;
}

export function parseSafeSort(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const v = raw.trim().toLowerCase();
  if (!SORT_RX.test(v)) {
    throw new ApiValidationError(`Orden "sort" inválido: "${raw}".`);
  }
  return v;
}

export function parseSafeTop(
  raw: string | null,
  fallback: number,
  max = 50,
): number {
  if (!raw) return fallback;
  if (!/^\d{1,3}$/.test(raw)) {
    throw new ApiValidationError(`Parámetro "top" inválido: "${raw}".`);
  }
  const n = Number(raw);
  if (n < 1 || n > max) {
    throw new ApiValidationError(`"top" debe estar entre 1 y ${max}.`);
  }
  return n;
}

export function parseSafeText(
  raw: string | null,
  field: string,
  maxLen = 80,
): string | undefined {
  if (!raw) return undefined;
  const v = raw.trim();
  if (!v) return undefined;
  if (v.length > maxLen || CONTROL_RX.test(v)) {
    throw new ApiValidationError(`Parámetro "${field}" inválido.`);
  }
  return v;
}

export function parseSafeCui(raw: string | null): string {
  const v = (raw ?? "").trim();
  if (!/^\d{6,8}$/.test(v)) {
    throw new ApiValidationError(
      `CUI inválido: "${v}". Debe tener entre 6 y 8 dígitos (ej. 2600073).`,
    );
  }
  return v;
}

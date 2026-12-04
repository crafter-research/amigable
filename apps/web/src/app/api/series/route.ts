import {
  ApiValidationError,
  assertAllowedParams,
  cacheHeadersForStatus,
  getCircuitRetryAfterSec,
  parseSafeScope,
  parseSafeSource,
  parseSafeText,
  parseSafeYear,
  withUpstreamGuard,
} from "@/lib/server/guard";
import { AmigableError, DEFAULT_YEAR, querySeries } from "@amigable/core";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const dynamic = "force-dynamic";

const ALLOWED = [
  "entity",
  "from",
  "to",
  "freq",
  "source",
  "scope",
  "categoria",
  "funcion",
  "fuente",
  "rubro",
  "generica",
  "proyecto",
];

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    assertAllowedParams(searchParams, ALLOWED);

    const entity = parseSafeText(searchParams.get("entity"), "entity");
    const from = parseSafeYear(searchParams.get("from"), 2020);
    const to = parseSafeYear(searchParams.get("to"), DEFAULT_YEAR);
    const rawFreq = searchParams.get("freq") || "anual";
    if (rawFreq !== "anual" && rawFreq !== "mensual") {
      throw new ApiValidationError(`Frecuencia inválida: "${rawFreq}".`);
    }
    const source = parseSafeSource(searchParams.get("source"));
    const scope = parseSafeScope(searchParams.get("scope"));

    const filters = {
      categoria: parseSafeText(searchParams.get("categoria"), "categoria"),
      funcion: parseSafeText(searchParams.get("funcion"), "funcion"),
      fuente: parseSafeText(searchParams.get("fuente"), "fuente"),
      rubro: parseSafeText(searchParams.get("rubro"), "rubro"),
      generica: parseSafeText(searchParams.get("generica"), "generica"),
      proyecto: parseSafeText(searchParams.get("proyecto"), "proyecto"),
    };

    const data = await withUpstreamGuard(() =>
      querySeries({
        entity,
        from,
        to,
        freq: rawFreq,
        source,
        scope,
        filters,
      }),
    );

    return NextResponse.json(data, {
      status: 200,
      headers: cacheHeadersForStatus(200),
    });
  } catch (err) {
    if (err instanceof ApiValidationError) {
      return NextResponse.json(
        { ok: false, error: { code: "INVALID_PARAMS", message: err.message } },
        { status: 400, headers: cacheHeadersForStatus(400) },
      );
    }
    if (err instanceof AmigableError) {
      const status =
        err.code === "UPSTREAM_BLOCKED" ? 503 : err.exitCode === 2 ? 400 : 502;
      return NextResponse.json(err.toJSON(), {
        status,
        headers: {
          ...cacheHeadersForStatus(status),
          ...(status === 503
            ? { "Retry-After": String(getCircuitRetryAfterSec()) }
            : {}),
        },
      });
    }
    return NextResponse.json(
      { ok: false, error: { code: "INTERNAL_ERROR", message: String(err) } },
      { status: 500, headers: cacheHeadersForStatus(500) },
    );
  }
}

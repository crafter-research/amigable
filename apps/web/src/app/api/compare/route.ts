import {
  ApiValidationError,
  assertAllowedParams,
  cacheHeadersForStatus,
  getCircuitRetryAfterSec,
  parseSafeScope,
  parseSafeSort,
  parseSafeSource,
  parseSafeText,
  parseSafeTop,
  parseSafeYear,
  withUpstreamGuard,
} from "@/lib/server/guard";
import { AmigableError, DEFAULT_YEAR, compareEntities } from "@amigable/core";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const dynamic = "force-dynamic";

const ALLOWED = ["entities", "year", "source", "by", "scope", "sort", "top"];
const COMPARE_BY = new Set([
  "categoria",
  "funcion",
  "generica",
  "fuente",
  "rubro",
  "ubicacion",
]);

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    assertAllowedParams(searchParams, ALLOWED);

    const rawEntities = parseSafeText(
      searchParams.get("entities"),
      "entities",
      240,
    );
    const entities = (rawEntities ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (entities.length < 2 || entities.length > 10) {
      throw new ApiValidationError(
        "Se requieren entre 2 y 10 entidades separadas por coma.",
      );
    }

    const year = parseSafeYear(searchParams.get("year"), DEFAULT_YEAR);
    const source = parseSafeSource(searchParams.get("source"));
    const scope = parseSafeScope(searchParams.get("scope"));
    const sort = parseSafeSort(searchParams.get("sort")) ?? "-avance";
    const top = parseSafeTop(searchParams.get("top"), 10, 30);
    const rawBy = parseSafeText(searchParams.get("by"), "by", 24);
    if (rawBy && !COMPARE_BY.has(rawBy)) {
      throw new ApiValidationError(
        `Dimensión "by" inválida para compare: "${rawBy}".`,
      );
    }

    const data = await withUpstreamGuard(() =>
      compareEntities({
        entities,
        year,
        source,
        by: rawBy as
          | "categoria"
          | "funcion"
          | "generica"
          | "fuente"
          | "rubro"
          | "ubicacion"
          | undefined,
        scope,
        sort,
        top,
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

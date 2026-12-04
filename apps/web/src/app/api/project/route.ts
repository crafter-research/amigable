import { AmigableError, getProjectByCui } from "@amigable/core";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const cui = (searchParams.get("cui") || "").trim();
  const year = searchParams.get("year") ? Number(searchParams.get("year")) : 2026;

  if (!cui) {
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: "INVALID_CUI",
          message: "Parámetro ?cui= requerido (ej. /api/project?cui=2640680).",
        },
      },
      { status: 400 },
    );
  }

  try {
    const res = await getProjectByCui({ cui, year });
    return NextResponse.json(res, {
      headers: {
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
      },
    });
  } catch (err) {
    if (err instanceof AmigableError) {
      const status =
        err.exitCode === 2 ? 400 : err.exitCode === 3 ? 404 : err.exitCode === 4 ? 502 : 500;
      return NextResponse.json(err.toJSON(), { status });
    }
    return NextResponse.json(
      { ok: false, error: { code: "INTERNAL_ERROR", message: String(err) } },
      { status: 500 },
    );
  }
}

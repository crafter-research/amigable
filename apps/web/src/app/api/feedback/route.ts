import {
  FEEDBACK_MAX_BODY_BYTES,
  clientIpFrom,
  relayFeedback,
} from "@/lib/server/feedback-relay";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const maxDuration = 15;
export const dynamic = "force-dynamic";

const NO_STORE = { "cache-control": "no-store" };

function errorJson(status: number, code: string, message: string) {
  return NextResponse.json(
    { ok: false, status: code.toLowerCase(), error: { code, message } },
    { status, headers: NO_STORE },
  );
}

export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > FEEDBACK_MAX_BODY_BYTES) {
    return errorJson(413, "PAYLOAD_TOO_LARGE", "El reporte supera 16 KiB.");
  }
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return errorJson(
      415,
      "UNSUPPORTED_MEDIA_TYPE",
      "Usa Content-Type: application/json.",
    );
  }

  const buf = await req.arrayBuffer();
  if (buf.byteLength > FEEDBACK_MAX_BODY_BYTES) {
    return errorJson(413, "PAYLOAD_TOO_LARGE", "El reporte supera 16 KiB.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buf));
  } catch {
    return errorJson(400, "INVALID_JSON", "El cuerpo no es JSON válido.");
  }

  const result = await relayFeedback(parsed, { clientIp: clientIpFrom(req) });
  return NextResponse.json(result.body, {
    status: result.status,
    headers: { ...NO_STORE, ...result.headers },
  });
}

export function GET() {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: "METHOD_NOT_ALLOWED",
        message:
          "Envía reportes con POST JSON (o usa `amigable feedback --help`).",
      },
    },
    { status: 405, headers: { ...NO_STORE, allow: "POST" } },
  );
}

import {
  getCircuitRetryAfterSec,
  isUpstreamCircuitOpen,
} from "@/lib/server/guard";
import {
  handleMcpWebRequest,
  recordMcpCircuitBreakerSpan,
} from "@amigable/mcp/http";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const maxDuration = 30;
export const dynamic = "force-dynamic";

const MAX_MCP_BODY_BYTES = 64 * 1024; // 64 KiB cap on public cloud endpoint

export async function POST(req: Request) {
  const cl = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(cl) && cl > MAX_MCP_BODY_BYTES) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Payload exceeds 64 KiB limit" },
      },
      {
        status: 413,
        headers: {
          "access-control-allow-origin": "*",
          "cache-control": "no-store",
        },
      },
    );
  }

  // Enforce actual body byte size even when Content-Length is omitted
  const buf = await req.arrayBuffer();
  if (buf.byteLength > MAX_MCP_BODY_BYTES) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Payload exceeds 64 KiB limit" },
      },
      {
        status: 413,
        headers: {
          "access-control-allow-origin": "*",
          "cache-control": "no-store",
        },
      },
    );
  }

  if (isUpstreamCircuitOpen()) {
    // Allow offline discovery/catalog/search even if upstream circuit is open,
    // otherwise pass through so handleMcpWebRequest handles offline tools cleanly.
    const txt = new TextDecoder().decode(buf);
    if (
      txt.includes('"query_budget"') ||
      txt.includes('"get_overview"') ||
      txt.includes('"compare_entities"') ||
      txt.includes('"query_series"') ||
      txt.includes('"project_alerts"') ||
      txt.includes('"get_project"')
    ) {
      recordMcpCircuitBreakerSpan(req, txt);
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: {
            code: -32000,
            message:
              "Protección temporal activa ante bloqueo MEF. Reintenta en unos minutos o usa el CLI/MCP local.",
          },
        },
        {
          status: 503,
          headers: {
            "Retry-After": String(getCircuitRetryAfterSec()),
            "access-control-allow-origin": "*",
            "cache-control": "no-store",
          },
        },
      );
    }
  }

  const forwarded = new Request(req.url, {
    method: "POST",
    headers: req.headers,
    body: buf,
  });
  return handleMcpWebRequest(forwarded);
}

export async function GET(req: Request) {
  return handleMcpWebRequest(req);
}

export async function DELETE(req: Request) {
  return handleMcpWebRequest(req);
}

export async function OPTIONS(req: Request) {
  return handleMcpWebRequest(req);
}

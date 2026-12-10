import {
  SERVER_CAPABILITIES,
  SERVER_INSTRUCTIONS,
  SUPPORTED_PROTOCOL_VERSIONS,
  serverInfo,
} from "@amigable/mcp/session";
import { TOOL_CATALOG } from "@amigable/mcp/tools";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-static";
export const revalidate = 3600;

const MCP_URL = "https://amigable.crafter.ing/mcp";

function buildServerCard() {
  const info = serverInfo();
  return {
    serverInfo: {
      ...info,
      title: "amigable",
      description:
        "Presupuesto público del Perú (MEF Consulta Amigable / SIAF, 2016-2026) con centavos exactos. Proyecto independiente y no oficial de Crafter Research.",
      websiteUrl: "https://amigable.crafter.ing",
    },
    name: info.name,
    version: info.version,
    transport: { type: "streamable-http", url: MCP_URL },
    authentication: { required: false },
    protocolVersions: [...SUPPORTED_PROTOCOL_VERSIONS],
    capabilities: SERVER_CAPABILITIES,
    instructions: SERVER_INSTRUCTIONS,
    tools: TOOL_CATALOG.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      annotations: tool.annotations,
    })),
    documentation: "https://amigable.crafter.ing/conectar",
    repository: "https://github.com/crafter-research/amigable",
    license: "Apache-2.0",
  };
}

export function GET() {
  return NextResponse.json(buildServerCard(), {
    headers: {
      "cache-control": "public, max-age=3600, s-maxage=3600",
      "access-control-allow-origin": "*",
    },
  });
}

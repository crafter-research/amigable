import { handleMcpWebRequest } from "@amigable/mcp/http";

export const runtime = "nodejs";
export const preferredRegion = ["gru1"];
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return handleMcpWebRequest(req);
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

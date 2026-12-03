import { createServer } from "node:http";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createAmigableMcpServer } from "./server.ts";

const MAX_BODY_BYTES = 1 * 1024 * 1024; // 1 MB cap

function isAllowedLocalHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.split(":")[0]?.toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

function isAllowedOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return true; // Non-browser MCP clients omit Origin
  try {
    const u = new URL(originHeader);
    return (
      u.hostname === "127.0.0.1" ||
      u.hostname === "localhost" ||
      u.hostname === "::1"
    );
  } catch {
    return false;
  }
}

/**
 * Web-standard stateless Streamable HTTP MCP handler usable in Next.js Route Handlers
 * (`apps/web/src/app/mcp/route.ts`) and local Node HTTP servers.
 */
export async function handleMcpWebRequest(req: Request): Promise<Response> {
  if (req.method === "GET") {
    return new Response(
      JSON.stringify({
        error: "METHOD_NOT_ALLOWED",
        message:
          "Este endpoint MCP Streamable HTTP opera en modo JSON stateless por POST /mcp (sin stream SSE persistente en GET).",
      }),
      {
        status: 405,
        headers: {
          "content-type": "application/json",
          allow: "POST, DELETE",
        },
      },
    );
  }

  if (req.method === "DELETE") {
    return new Response(null, { status: 204 });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "METHOD_NOT_ALLOWED" }), {
      status: 405,
      headers: { "content-type": "application/json", allow: "POST, DELETE" },
    });
  }

  const server = createAmigableMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(req);
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}

export async function startMcpHttp(port = 8787): Promise<void> {
  const httpServer = createServer(async (req, res) => {
    const method = req.method ?? "GET";
    const urlPath = (req.url ?? "/").split("?")[0];

    if (!isAllowedLocalHost(req.headers.host)) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          error: "FORBIDDEN_HOST",
          message: "Host no permitido (solo 127.0.0.1/localhost).",
        }),
      );
      return;
    }
    if (!isAllowedOrigin(req.headers.origin)) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          error: "FORBIDDEN_ORIGIN",
          message: "Origin externo rechazado por seguridad DNS-rebinding.",
        }),
      );
      return;
    }

    if (urlPath === "/health" && method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          server: "amigable-mef-peru",
          transport: "http",
        }),
      );
      return;
    }

    if (urlPath !== "/mcp") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(
        JSON.stringify({ error: "NOT_FOUND", endpoints: ["/mcp", "/health"] }),
      );
      return;
    }

    if (method === "GET") {
      res.writeHead(405, {
        "content-type": "application/json",
        allow: "POST, DELETE",
      });
      res.end(
        JSON.stringify({
          error: "METHOD_NOT_ALLOWED",
          message:
            "Este servidor MCP HTTP opera en modo JSON stateless por POST /mcp (sin stream SSE persistente en GET).",
        }),
      );
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let tooLarge = false;
    await new Promise<void>((resolve) => {
      req.on("data", (chunk: Buffer) => {
        totalBytes += chunk.length;
        if (totalBytes > MAX_BODY_BYTES) {
          tooLarge = true;
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => resolve());
      req.on("close", () => resolve());
    });

    if (tooLarge) {
      res.writeHead(413, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "PAYLOAD_TOO_LARGE" }));
      return;
    }

    const bodyBuf = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string") headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(", "));
    }

    const webReq = new Request(`http://127.0.0.1:${port}${req.url ?? "/mcp"}`, {
      method,
      headers,
      body: method === "POST" ? bodyBuf : undefined,
    });

    const response = await handleMcpWebRequest(webReq);
    const outHeaders: Record<string, string> = {};
    response.headers.forEach((v, k) => {
      outHeaders[k] = v;
    });
    const outBuf = Buffer.from(await response.arrayBuffer());
    res.writeHead(response.status, outHeaders);
    res.end(outBuf);
  });

  await new Promise<void>((resolve) => {
    httpServer.listen(port, "127.0.0.1", () => {
      process.stderr.write(
        `amigable MCP HTTP escuchando en http://127.0.0.1:${port}/mcp (health: /health)\n`,
      );
      resolve();
    });
  });
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? "8787");
  startMcpHttp(port).catch((err) => {
    process.stderr.write(`Fatal MCP HTTP error: ${String(err)}\n`);
    process.exit(1);
  });
}

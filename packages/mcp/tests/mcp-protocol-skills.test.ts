import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { PassThrough } from "node:stream";
import { handleMcpWebRequest } from "../src/http.ts";
import { dispatchMcpRequest } from "../src/mcp-dispatch.ts";
import {
  DISCOVER_TTL_MS,
  ERROR_UNSUPPORTED_PROTOCOL_VERSION,
  LIST_TTL_MS,
  META_CLIENT_CAPABILITIES,
  META_PROTOCOL_VERSION,
  META_SERVER_INFO,
  MODERN_PROTOCOL_VERSION,
  McpSession,
  type ProtocolError,
  SKILLS_EXTENSION_ID,
} from "../src/mcp-session.ts";
import {
  MAX_FRAME_BYTES,
  createFrameReader,
  runStdioTransport,
} from "../src/mcp-transport.ts";

const MODERN_META = {
  [META_PROTOCOL_VERSION]: MODERN_PROTOCOL_VERSION,
  [META_CLIENT_CAPABILITIES]: {},
};

function parseSimpleYamlFrontmatter(md: string): Record<string, unknown> {
  const match = md.match(/^---\n([\s\S]*?)\n---/);
  if (!match?.[1]) throw new Error("Missing YAML frontmatter");
  const lines = match[1].split("\n");
  const out: Record<string, unknown> = {};
  let nestedKey: string | null = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    if (line.startsWith("  ") && nestedKey) {
      const idx = line.indexOf(":");
      const k = line.slice(0, idx).trim();
      const rawV = line.slice(idx + 1).trim();
      const target = out[nestedKey] as Record<string, unknown>;
      target[k] = rawV.startsWith('"') ? JSON.parse(rawV) : rawV;
      continue;
    }
    const idx = line.indexOf(":");
    const k = line.slice(0, idx).trim();
    const rawV = line.slice(idx + 1).trim();
    if (rawV === "") {
      out[k] = {};
      nestedKey = k;
    } else {
      nestedKey = null;
      out[k] = rawV.startsWith('"') ? JSON.parse(rawV) : rawV;
    }
  }
  return out;
}

describe("MCP 2026-07-28 protocol + SEP-2640 Skills over MCP", () => {
  test("server/discover advertises 2026-07-28, legacy versions, SEP-2640 skills extension, and serverInfo", async () => {
    const session = new McpSession();
    const res = await dispatchMcpRequest(session, "server/discover", {
      _meta: MODERN_META,
    });
    expect(res.resultType).toBe("complete");
    expect(res.ttlMs).toBe(DISCOVER_TTL_MS);
    expect(res.cacheScope).toBe("public");
    expect(res.supportedVersions).toContain(MODERN_PROTOCOL_VERSION);
    expect(res.supportedVersions).toContain("2025-11-25");
    expect(String(res.instructions)).toContain("skill://amigable/SKILL.md");

    const caps = res.capabilities as Record<string, unknown>;
    const ext = caps.extensions as Record<string, { directoryRead?: boolean }>;
    expect(ext[SKILLS_EXTENSION_ID]?.directoryRead).toBe(true);

    const meta = res._meta as Record<string, { name: string }>;
    expect(meta[META_SERVER_INFO]?.name).toBe("amigable-mef-peru");
  });

  test("rejects unsupported protocol version with -32022 and enforces _meta after modern request", async () => {
    const session = new McpSession();
    let caught: ProtocolError | null = null;
    try {
      await dispatchMcpRequest(session, "server/discover", {
        _meta: {
          [META_PROTOCOL_VERSION]: "2099-01-01",
          [META_CLIENT_CAPABILITIES]: {},
        },
      });
    } catch (e) {
      caught = e as ProtocolError;
    }
    expect(caught?.code).toBe(ERROR_UNSUPPORTED_PROTOCOL_VERSION);

    await dispatchMcpRequest(session, "server/discover", {
      _meta: MODERN_META,
    });
    let missingMetaErr: ProtocolError | null = null;
    try {
      await dispatchMcpRequest(session, "tools/list", {});
    } catch (e) {
      missingMetaErr = e as ProtocolError;
    }
    expect(missingMetaErr?.code).toBe(-32602);
  });

  test("SEP-2640 skills/list, skills/get, resources/read, and resources/directory/read preserve 100% digest, size, and frontmatter parity", async () => {
    const session = new McpSession();
    const listRes = await dispatchMcpRequest(session, "skills/list", {
      _meta: MODERN_META,
    });
    expect(listRes.resultType).toBe("complete");
    expect(listRes.ttlMs).toBe(LIST_TTL_MS);
    expect(listRes.cacheScope).toBe("public");

    const skills = listRes.skills as Array<{
      uri: string;
      frontmatter: Record<string, unknown>;
      resources: Array<{ uri: string; digest: string; size: number }>;
    }>;
    expect(skills.map((s) => s.uri)).toEqual([
      "skill://amigable/SKILL.md",
      "skill://operario/SKILL.md",
      "skill://auditoria/SKILL.md",
    ]);

    for (const skill of skills) {
      // skills/get returns identical entry
      const getRes = await dispatchMcpRequest(session, "skills/get", {
        uri: skill.uri,
        _meta: MODERN_META,
      });
      expect(getRes.skill).toEqual(skill);

      // Every listed resource matches byte size & SHA-256 digest when read via resources/read
      for (const item of skill.resources) {
        const readRes = await dispatchMcpRequest(session, "resources/read", {
          uri: item.uri,
          _meta: MODERN_META,
        });
        const contents = readRes.contents as Array<{
          uri: string;
          mimeType: string;
          text: string;
        }>;
        expect(contents.length).toBe(1);
        const text = contents[0]?.text ?? "";
        const buf = Buffer.from(text, "utf8");
        expect(buf.byteLength).toBe(item.size);
        const computed = `sha256:${createHash("sha256").update(buf).digest("hex")}`;
        expect(computed).toBe(item.digest);

        if (item.uri === skill.uri) {
          // Verify verbatim frontmatter identity per SEP-2640
          expect(parseSimpleYamlFrontmatter(text)).toEqual(skill.frontmatter);
        }
      }
    }

    // resources/directory/read on skill root & references dir
    const rootDir = await dispatchMcpRequest(
      session,
      "resources/directory/read",
      { uri: "skill://amigable", _meta: MODERN_META },
    );
    const rootChildren = rootDir.resources as Array<{
      uri: string;
      name: string;
      mimeType: string;
    }>;
    expect(rootChildren.map((c) => `${c.name}:${c.mimeType}`)).toEqual([
      "SKILL.md:text/markdown",
      "references:inode/directory",
    ]);

    const refsDir = await dispatchMcpRequest(
      session,
      "resources/directory/read",
      { uri: "skill://amigable/references", _meta: MODERN_META },
    );
    const refsChildren = refsDir.resources as Array<{ name: string }>;
    expect(refsChildren.map((c) => c.name)).toEqual([
      "ejecucion.md",
      "trampas.md",
      "reglas.md",
      "dimensiones.md",
    ]);

    // Trailing slash or file URI must reject with -32602
    for (const bad of [
      "skill://amigable/",
      "skill://amigable/SKILL.md",
      "skill://nope",
    ]) {
      let err: ProtocolError | null = null;
      try {
        await dispatchMcpRequest(session, "resources/directory/read", {
          uri: bad,
          _meta: MODERN_META,
        });
      } catch (e) {
        err = e as ProtocolError;
      }
      expect(err?.code).toBe(-32602);
    }
  });

  test("hardened stdio frame reader rejects invalid UTF-8 and >4 MiB frames cleanly", () => {
    const frames: string[] = [];
    let oversizes = 0;
    let invalidUtf8 = 0;
    const reader = createFrameReader({
      onFrame: (f) => frames.push(f),
      onOversize: () => {
        oversizes += 1;
      },
      onInvalidUtf8: () => {
        invalidUtf8 += 1;
      },
    });

    // Invalid UTF-8 bytes
    reader.push(Buffer.from([0xff, 0xfe, 0x0a]));
    expect(invalidUtf8).toBe(1);

    // Oversize frame (> 4 MiB) followed by valid frame
    reader.push(Buffer.alloc(MAX_FRAME_BYTES + 16, 0x61));
    reader.push(Buffer.from('\n{"ok":true}\n', "utf8"));
    expect(oversizes).toBe(1);
    expect(frames).toEqual(['{"ok":true}']);
  });

  test("stdio transport serves 2026-07-28 discover, skills/list, and tools/call over streams", async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const chunks: string[] = [];
    stdout.on("data", (c) => chunks.push(String(c)));

    const handle = runStdioTransport({ stdin, stdout });

    stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: MODERN_META } })}\n`,
    );
    stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "skills/list", params: { _meta: MODERN_META } })}\n`,
    );
    stdin.write(
      `${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_entity", arguments: { query: "minsa" }, _meta: MODERN_META } })}\n`,
    );
    stdin.end();
    await handle.done;

    const responses = chunks
      .join("")
      .trim()
      .split("\n")
      .map(
        (l) => JSON.parse(l) as { id: number; result: Record<string, unknown> },
      );

    expect(responses.length).toBe(3);
    const byId = new Map(responses.map((r) => [r.id, r.result]));
    expect(byId.get(1)?.resultType).toBe("complete");
    expect((byId.get(2)?.skills as unknown[]).length).toBe(3);
    const searchRes = byId.get(3)?.structuredContent as {
      exact_match: { id: string };
    };
    expect(searchRes.exact_match.id).toBe("E.11.011");
  });

  test("HTTP handleMcpWebRequest speaks 2026-07-28, SEP-2640 skills, legacy initialize, and 405 on GET", async () => {
    const getRes = await handleMcpWebRequest(
      new Request("https://amigable.crafter.ing/mcp", { method: "GET" }),
    );
    expect(getRes.status).toBe(405);

    const post = async (body: unknown) => {
      const res = await handleMcpWebRequest(
        new Request("https://amigable.crafter.ing/mcp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      );
      expect(res.status).toBe(200);
      return (await res.json()) as { result: Record<string, unknown> };
    };

    const disc = await post({
      jsonrpc: "2.0",
      id: 1,
      method: "server/discover",
      params: { _meta: MODERN_META },
    });
    expect(disc.result.resultType).toBe("complete");

    const skills = await post({
      jsonrpc: "2.0",
      id: 2,
      method: "skills/list",
      params: { _meta: MODERN_META },
    });
    expect((skills.result.skills as unknown[]).length).toBe(3);

    const legacyInit = await post({
      jsonrpc: "2.0",
      id: 3,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "test", version: "1.0.0" },
      },
    });
    expect(legacyInit.result.protocolVersion).toBe("2025-11-25");
  });
});

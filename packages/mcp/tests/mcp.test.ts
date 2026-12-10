import { describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createAmigableMcpServer } from "../src/server.ts";

async function setupPair() {
  const server = createAmigableMcpServer();
  const client = new Client({ name: "amigable-test-client", version: "0.1.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return { server, client };
}

describe("amigable MCP server", () => {
  test("exposes 7 read-only tools + submit_feedback and 4 methodology/catalog resources", async () => {
    const { client, server } = await setupPair();
    try {
      const tools = await client.listTools();
      const names = tools.tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "compare_entities",
        "get_methodology",
        "get_project",
        "project_alerts",
        "query_budget",
        "query_series",
        "search_entity",
        "submit_feedback",
      ]);
      for (const tool of tools.tools) {
        expect(tool.annotations?.readOnlyHint).toBe(
          tool.name !== "submit_feedback",
        );
      }

      const resources = await client.listResources();
      const uris = resources.resources.map((r) => r.uri).sort();
      expect(uris).toEqual([
        "amigable://catalog/dimensiones",
        "amigable://methodology/ejecucion",
        "amigable://methodology/reglas",
        "amigable://methodology/trampas",
      ]);
    } finally {
      await client.close();
      await server.close();
    }
  });

  test("search_entity resolves minsa, flags EsSalud as ENTITY_NOT_IN_SOURCE, and disambiguates Cusco", async () => {
    const { client, server } = await setupPair();
    try {
      const minsa = await client.callTool({
        name: "search_entity",
        arguments: { query: "minsa" },
      });
      expect(minsa.isError).toBeFalsy();
      const mStruct = minsa.structuredContent as {
        exact_match?: { id: string };
      };
      expect(mStruct?.exact_match?.id).toBe("E.11.011");

      const essalud = await client.callTool({
        name: "search_entity",
        arguments: { query: "EsSalud" },
      });
      expect(essalud.isError).toBe(true);
      const eStruct = essalud.structuredContent as { error?: { code: string } };
      expect(eStruct?.error?.code).toBe("ENTITY_NOT_IN_SOURCE");

      const cusco = await client.callTool({
        name: "search_entity",
        arguments: { query: "cusco" },
      });
      expect(cusco.isError).toBeFalsy();
      const cStruct = cusco.structuredContent as {
        territorial_disambiguation?: boolean;
        candidates?: Array<{ kind: string }>;
      };
      expect(cStruct?.territorial_disambiguation).toBe(true);
      expect((cStruct?.candidates?.length ?? 0) >= 4).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  test("get_methodology returns trampas playbook markdown", async () => {
    const { client, server } = await setupPair();
    try {
      const res = await client.callTool({
        name: "get_methodology",
        arguments: { id: "trampas" },
      });
      expect(res.isError).toBeFalsy();
      const firstText =
        (res.content as Array<{ type: string; text: string }>)[0]?.text ?? "";
      expect(firstText).toContain("table.History");
      expect(firstText).toContain("ENTITY_NOT_IN_SOURCE");
    } finally {
      await client.close();
      await server.close();
    }
  });
});

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createAmigableMcpServer } from "./server.ts";

export async function startMcpStdio(): Promise<void> {
  const server = createAmigableMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

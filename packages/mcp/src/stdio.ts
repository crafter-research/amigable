import { runStdioTransport } from "./mcp-transport.ts";

export async function startMcpStdio(): Promise<void> {
  const handle = runStdioTransport();
  const onSignal = () => {
    void handle.shutdown().finally(() => {
      process.exitCode = 0;
    });
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  await handle.done;
}

if (import.meta.main) {
  startMcpStdio().catch((err) => {
    process.stderr.write(`Fatal MCP stdio error: ${String(err)}\n`);
    process.exit(1);
  });
}

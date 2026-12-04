import type { Readable, Writable } from "node:stream";
import { dispatchMcpRequest } from "./mcp-dispatch.ts";
import {
  ERROR_TOO_MANY_REQUESTS,
  McpSession,
  ProtocolError,
  isObject,
} from "./mcp-session.ts";

export const MAX_FRAME_BYTES = 4 * 1024 * 1024;
export const MAX_IN_FLIGHT = 16;
export const DEFAULT_DRAIN_TIMEOUT_MS = 5_000;

export type RequestId = string | number;

export function idKey(id: unknown): string {
  return `${typeof id}:${String(id)}`;
}

function isRequestId(value: unknown): value is RequestId {
  return (
    typeof value === "string" ||
    (typeof value === "number" && Number.isSafeInteger(value))
  );
}

export interface FrameReader {
  push(chunk: Buffer): void;
  end(): void;
}

export function createFrameReader(handlers: {
  onFrame: (frame: string) => void;
  onOversize: () => void;
  onInvalidUtf8?: () => void;
}): FrameReader {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let chunks: Buffer[] = [];
  let size = 0;
  let discarding = false;

  function flush(): void {
    const frame = Buffer.concat(chunks, size);
    chunks = [];
    size = 0;
    const end =
      frame.length > 0 && frame[frame.length - 1] === 0x0d
        ? frame.length - 1
        : frame.length;
    let line: string;
    try {
      line = decoder.decode(frame.subarray(0, end));
    } catch {
      handlers.onInvalidUtf8?.();
      return;
    }
    if (!line.trim()) return;
    handlers.onFrame(line);
  }

  return {
    push(chunk) {
      let offset = 0;
      while (offset < chunk.length) {
        if (discarding) {
          const nl = chunk.indexOf(0x0a, offset);
          if (nl === -1) return;
          discarding = false;
          offset = nl + 1;
          continue;
        }
        const nl = chunk.indexOf(0x0a, offset);
        const end = nl === -1 ? chunk.length : nl;
        if (end > offset) {
          const piece = chunk.subarray(offset, end);
          chunks.push(piece);
          size += piece.length;
          if (size > MAX_FRAME_BYTES) {
            chunks = [];
            size = 0;
            handlers.onOversize();
            if (nl === -1) {
              discarding = true;
              return;
            }
            offset = nl + 1;
            continue;
          }
        }
        if (nl === -1) return;
        flush();
        offset = nl + 1;
      }
    },
    end() {
      if (size > 0 && !discarding) flush();
      chunks = [];
      size = 0;
      discarding = false;
    },
  };
}

interface InFlightEntry {
  readonly id: RequestId;
  readonly controller: AbortController;
  responded: boolean;
}

export interface StdioTransportHandle {
  readonly done: Promise<void>;
  shutdown(drainMs?: number): Promise<void>;
}

export function runStdioTransport(
  opts: {
    stdin?: Readable;
    stdout?: Writable;
    drainTimeoutMs?: number;
    maxInFlight?: number;
  } = {},
): StdioTransportHandle {
  const stdin = opts.stdin ?? process.stdin;
  const stdout = opts.stdout ?? process.stdout;
  const maxInFlight = opts.maxInFlight ?? MAX_IN_FLIGHT;
  const drainTimeoutMs =
    opts.drainTimeoutMs ??
    Number(
      process.env.AMIGABLE_MCP_DRAIN_TIMEOUT_MS ?? DEFAULT_DRAIN_TIMEOUT_MS,
    );

  const session = new McpSession();
  const inFlight = new Map<string, InFlightEntry>();
  const pendingPromises = new Set<Promise<void>>();
  let closed = false;

  const writeJson = (payload: unknown): void => {
    if (closed) return;
    try {
      stdout.write(`${JSON.stringify(payload)}\n`);
    } catch {
      closed = true;
    }
  };

  const sendError = (
    id: RequestId | null,
    code: number,
    message: string,
    data?: unknown,
  ): void => {
    writeJson({
      jsonrpc: "2.0",
      id,
      error: { code, message, ...(data !== undefined ? { data } : {}) },
    });
  };

  const handleFrame = (raw: string): void => {
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      sendError(null, -32700, "Parse error: invalid JSON");
      return;
    }

    if (
      !isObject(msg) ||
      msg.jsonrpc !== "2.0" ||
      typeof msg.method !== "string"
    ) {
      const id = isObject(msg) && isRequestId(msg.id) ? msg.id : null;
      sendError(
        id,
        -32600,
        "Invalid Request: expected JSON-RPC 2.0 object with string method",
      );
      return;
    }

    const hasId = Object.hasOwn(msg, "id") && msg.id !== undefined;
    // Notification (no id)
    if (!hasId) {
      if (msg.method === "notifications/initialized") {
        session.markReady();
      } else if (msg.method === "notifications/cancelled") {
        const reqId = isObject(msg.params) ? msg.params.requestId : undefined;
        if (isRequestId(reqId)) {
          const entry = inFlight.get(idKey(reqId));
          if (entry) {
            entry.controller.abort();
          }
        }
      }
      return;
    }

    if (!isRequestId(msg.id)) {
      sendError(
        null,
        -32600,
        "Invalid Request: id must be a string or safe integer",
      );
      return;
    }

    const id = msg.id;
    const key = idKey(id);

    // Atomic duplicate in-flight ID rejection with id: null (per emulate#468 / ai-cli#138)
    if (inFlight.has(key)) {
      sendError(null, -32600, `Duplicate in-flight request id: ${String(id)}`);
      return;
    }

    if (inFlight.size >= maxInFlight) {
      sendError(
        id,
        ERROR_TOO_MANY_REQUESTS,
        `Too many concurrent requests (max ${maxInFlight})`,
      );
      return;
    }

    const controller = new AbortController();
    const entry: InFlightEntry = { id, controller, responded: false };
    inFlight.set(key, entry);

    const progressToken =
      isObject(msg.params) && isObject(msg.params._meta)
        ? msg.params._meta.progressToken
        : undefined;
    const validToken =
      typeof progressToken === "string" ||
      (typeof progressToken === "number" && Number.isSafeInteger(progressToken))
        ? progressToken
        : undefined;

    let progressStep = 0;
    const onProgress =
      validToken !== undefined
        ? (message: string) => {
            if (controller.signal.aborted || entry.responded) return;
            progressStep += 1;
            writeJson({
              jsonrpc: "2.0",
              method: "notifications/progress",
              params: {
                progressToken: validToken,
                progress: progressStep,
                message,
              },
            });
          }
        : undefined;

    const work = (async () => {
      try {
        const result = await dispatchMcpRequest(
          session,
          msg.method as string,
          msg.params,
          {
            signal: controller.signal,
            onProgress,
          },
        );
        if (!controller.signal.aborted && !entry.responded) {
          entry.responded = true;
          writeJson({ jsonrpc: "2.0", id, result });
        }
      } catch (err) {
        if (controller.signal.aborted || entry.responded) return;
        entry.responded = true;
        if (err instanceof ProtocolError) {
          sendError(id, err.code, err.message, err.data);
        } else {
          sendError(
            id,
            -32603,
            err instanceof Error ? err.message : String(err),
          );
        }
      } finally {
        inFlight.delete(key);
      }
    })();

    pendingPromises.add(work);
    work.finally(() => pendingPromises.delete(work));
  };

  const reader = createFrameReader({
    onFrame: handleFrame,
    onOversize: () =>
      sendError(
        null,
        -32600,
        `Request frame exceeds ${MAX_FRAME_BYTES} byte limit`,
      ),
    onInvalidUtf8: () =>
      sendError(null, -32700, "Parse error: invalid UTF-8 frame"),
  });

  let resolveDone!: () => void;
  const done = new Promise<void>((res) => {
    resolveDone = res;
  });

  const shutdown = async (timeoutMs = drainTimeoutMs): Promise<void> => {
    if (pendingPromises.size > 0) {
      await Promise.race([
        Promise.allSettled([...pendingPromises]),
        new Promise<void>((r) => setTimeout(r, timeoutMs)),
      ]);
      for (const entry of inFlight.values()) {
        entry.controller.abort();
      }
    }
    closed = true;
    resolveDone();
  };

  const onData = (chunk: Buffer | string) => {
    reader.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk);
  };
  const onEnd = () => {
    reader.end();
    void shutdown();
  };

  stdin.on("data", onData);
  stdin.on("end", onEnd);
  stdin.on("error", () => void shutdown(0));
  stdout.on("error", () => {
    closed = true;
    for (const entry of inFlight.values()) entry.controller.abort();
  });

  return { done, shutdown };
}

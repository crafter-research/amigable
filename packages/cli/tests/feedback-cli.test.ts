import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const CLI = join(import.meta.dir, "..", "src", "cli.ts");
const DEAD_ENDPOINT = "http://127.0.0.1:9/api/feedback";

function runCli(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawnSync(["bun", "run", CLI, ...args], {
    env: {
      ...process.env,
      AMIGABLE_FEEDBACK: "",
      DO_NOT_TRACK: "",
      AMIGABLE_FEEDBACK_URL: DEAD_ENDPOINT,
      NO_COLOR: "1",
      ...env,
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: proc.exitCode,
    stdout: proc.stdout.toString(),
    stderr: proc.stderr.toString(),
  };
}

describe("amigable feedback CLI", () => {
  test("--dry-run prints the exact sanitized payload and exits 0", () => {
    const res = runCli([
      "feedback",
      "by=programa devolvió INVALID_DIMENSION; contacto ana@example.com",
      "--type",
      "bug",
      "--tool",
      "query_budget",
      "--field",
      "expected=desglose por categoria",
      "--field",
      "error_code=INVALID_DIMENSION",
      "--context-json",
      '{"entity":"minsa","by":"programa","token":"x"}',
      "--dry-run",
    ]);
    expect(res.exitCode).toBe(0);
    const out = JSON.parse(res.stdout) as {
      ok: boolean;
      dry_run: boolean;
      endpoint: string;
      payload: Record<string, unknown>;
    };
    expect(out.ok).toBe(true);
    expect(out.dry_run).toBe(true);
    expect(out.endpoint).toBe(DEAD_ENDPOINT);
    expect(out.payload).toMatchObject({
      schema: "crafter.feedback/v1",
      surface: "cli",
      type: "bug",
      tool: "query_budget",
      expected: "desglose por categoria",
      errorCode: "INVALID_DIMENSION",
      impact: "minor",
      queryContext: { entity: "minsa", by: "programa" },
    });
    expect(String(out.payload.note)).toContain("[email]");
    expect(res.stdout).not.toContain("ana@example.com");
  });

  test("non-TTY without --yes prints the preview and exits 2 (CONFIRMATION_REQUIRED) without sending", () => {
    const res = runCli([
      "feedback",
      "algo no cuadra en el PIM de MINSA",
      "--type",
      "data_quality",
    ]);
    expect(res.exitCode).toBe(2);
    const out = JSON.parse(res.stdout) as {
      ok: boolean;
      error: { code: string };
      preview: { note: string };
    };
    expect(out.ok).toBe(false);
    expect(out.error.code).toBe("CONFIRMATION_REQUIRED");
    expect(out.preview.note).toBe("algo no cuadra en el PIM de MINSA");
  });

  test("DO_NOT_TRACK=1 / AMIGABLE_FEEDBACK=0 never send, even with --yes", () => {
    const optOuts: Array<Record<string, string>> = [
      { DO_NOT_TRACK: "1" },
      { AMIGABLE_FEEDBACK: "0" },
    ];
    for (const env of optOuts) {
      const res = runCli(
        ["feedback", "algo no cuadra en el PIM de MINSA", "--yes"],
        env,
      );
      expect(res.exitCode).toBe(0);
      expect(JSON.parse(res.stdout)).toMatchObject({
        ok: false,
        status: "disabled",
      });
    }
  });

  test("invalid input exits 2 with INVALID_PARAMS", () => {
    const short = runCli(["feedback", "corto", "--dry-run"]);
    expect(short.exitCode).toBe(2);
    expect(JSON.parse(short.stdout).error.code).toBe("INVALID_PARAMS");

    const badField = runCli([
      "feedback",
      "nota suficientemente larga",
      "--field",
      "email=a@b.c",
      "--dry-run",
    ]);
    expect(badField.exitCode).toBe(2);
    expect(JSON.parse(badField.stdout).error.code).toBe("INVALID_PARAMS");
  });
});

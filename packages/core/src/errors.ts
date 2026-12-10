export type AmigableErrorCode =
  | "AMBIGUOUS_ENTITY"
  | "ENTITY_NOT_FOUND"
  | "ENTITY_NOT_IN_SOURCE"
  | "UNKNOWN_ALIAS"
  | "AMBIGUOUS_ALIAS"
  | "MISSING_PARENT_FILTER"
  | "UNSUPPORTED_YEAR"
  | "INVALID_SORT"
  | "INVALID_DIMENSION"
  | "METRIC_NOT_AVAILABLE_FOR_DIMENSION"
  | "TOO_LARGE"
  | "PAGE_CAP"
  | "INCOMPLETE_ANCESTRY"
  | "INVALID_CUI"
  | "INVALID_PARAMS"
  | "EMPTY_RESULT"
  | "UPSTREAM_BLOCKED"
  | "UPSTREAM_SOFT_404"
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_HTTP_ERROR"
  | "PARSE_MISMATCH"
  | "SCHEMA_DRIFT"
  | "INCOMPLETE_PAGINATION"
  | "MIXED_CUTOFF"
  | "TOTAL_MISMATCH"
  | "CURSOR_STALE"
  | "BUDGET_EXCEEDED"
  | "EXPORT_NOT_FOUND"
  | "CONFIRMATION_REQUIRED"
  | "INTERNAL_ERROR";

export type ExitCode = 0 | 1 | 2 | 3 | 4 | 5;

export interface NextStep {
  why: string;
  cli?: string;
  mcp?: {
    tool: string;
    arguments: Record<string, unknown>;
  };
}

export interface AmigableErrorOptions {
  code: AmigableErrorCode;
  message: string;
  exitCode: ExitCode;
  retryable?: boolean;
  details?: Record<string, unknown>;
  nextSteps?: NextStep[];
  cause?: unknown;
}

export class AmigableError extends Error {
  readonly code: AmigableErrorCode;
  readonly exitCode: ExitCode;
  readonly retryable: boolean;
  readonly details?: Record<string, unknown>;
  readonly nextSteps: NextStep[];

  constructor(opts: AmigableErrorOptions) {
    super(
      opts.message,
      opts.cause !== undefined ? { cause: opts.cause } : undefined,
    );
    this.name = "AmigableError";
    this.code = opts.code;
    this.exitCode = opts.exitCode;
    this.retryable = opts.retryable ?? false;
    this.details = opts.details;
    this.nextSteps = opts.nextSteps ?? [];
  }

  toJSON() {
    return {
      ok: false as const,
      schemaVersion: "1" as const,
      error: {
        code: this.code,
        message: this.message,
        exitCode: this.exitCode,
        retryable: this.retryable,
        details: this.details ?? null,
      },
      nextSteps: this.nextSteps,
    };
  }
}

export function exitCodeForError(code: AmigableErrorCode): ExitCode {
  switch (code) {
    case "EMPTY_RESULT":
    case "EXPORT_NOT_FOUND":
      return 3;
    case "UPSTREAM_BLOCKED":
    case "UPSTREAM_SOFT_404":
    case "UPSTREAM_TIMEOUT":
    case "UPSTREAM_HTTP_ERROR":
      return 4;
    case "PARSE_MISMATCH":
    case "SCHEMA_DRIFT":
    case "INCOMPLETE_PAGINATION":
    case "MIXED_CUTOFF":
    case "TOTAL_MISMATCH":
    case "CURSOR_STALE":
      return 5;
    case "INTERNAL_ERROR":
      return 1;
    default:
      return 2;
  }
}

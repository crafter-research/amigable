import { type Configuration, registerOTel } from "@vercel/otel";

type SpanProcessorOrName = NonNullable<Configuration["spanProcessors"]>[number];

const REDACTED_ATTRIBUTES = ["http.user_agent", "http.referer"] as const;

class RedactRequestHeadersSpanProcessor {
  onStart(span: { attributes: Record<string, unknown> }): void {
    for (const key of REDACTED_ATTRIBUTES) {
      delete span.attributes[key];
    }
  }

  onEnd(): void {}

  forceFlush(): Promise<void> {
    return Promise.resolve();
  }

  shutdown(): Promise<void> {
    return Promise.resolve();
  }
}

export function register(): void {
  const spanProcessors: SpanProcessorOrName[] = [
    new RedactRequestHeadersSpanProcessor() as unknown as SpanProcessorOrName,
    "auto",
  ];

  registerOTel({
    serviceName: process.env.VERCEL_PROJECT_NAME ?? "amigable",
    spanProcessors,
  });
}

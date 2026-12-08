import type { Instrumentation } from "next";

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { registerCrafterTelemetry } = await import(
      "@crafter/telemetry/next"
    );
    registerCrafterTelemetry({
      serviceName: process.env.VERCEL_PROJECT_NAME ?? "amigable",
    });
  }
}

export const onRequestError: Instrumentation.onRequestError = async (
  err,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { createOnRequestError } = await import("@crafter/telemetry/next");
    const handler = createOnRequestError({
      app: "amigable",
      repo: "crafter-research/amigable",
      release: process.env.VERCEL_GIT_COMMIT_SHA,
      ingestUrl: process.env.CRAFTER_TELEMETRY_INGEST_URL,
      ingestToken: process.env.CRAFTER_TELEMETRY_INGEST_TOKEN,
    });
    await handler(err, request, context);
  }
};

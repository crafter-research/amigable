import type { z } from "zod";
import {
  AmigableError,
  type FeedbackPayload,
  type FeedbackReceipt,
  feedbackEndpoint,
  normalizeFeedbackInput,
  submitFeedbackToEndpoint,
} from "../../core/src/index.ts";
import type { SubmitFeedbackArgs } from "./mcp-tools-schema.ts";

export type FeedbackHandler = (
  payload: FeedbackPayload,
) => Promise<FeedbackReceipt>;

/** Local stdio / HTTP servers relay over HTTPS to the public amigable relay (no secrets). */
export const defaultFeedbackHandler: FeedbackHandler = (payload) =>
  submitFeedbackToEndpoint({ endpoint: feedbackEndpoint(), payload });

export const FEEDBACK_CONSENT_PROMPT =
  "¿Envío un reporte anónimo a amigable con la herramienta, parámetros y lo esperado vs. lo obtenido? No incluye tus mensajes.";

export async function runSubmitFeedback(
  args: z.infer<typeof SubmitFeedbackArgs>,
  handler: FeedbackHandler = defaultFeedbackHandler,
): Promise<Record<string, unknown>> {
  const payload = normalizeFeedbackInput(
    {
      type: args.type,
      note: args.note,
      tool: args.tool,
      task: args.task,
      expected: args.expected,
      actual: args.actual,
      impact: args.impact,
      queryContext: args.query_context,
      errorCode: args.error_code,
      asOf: args.as_of,
      model: args.model,
      userConfirmed: args.user_confirmed,
    },
    { surface: "mcp" },
  );

  if (args.dry_run === true) {
    const body = {
      ok: true,
      schemaVersion: "1",
      dry_run: true,
      status: "preview",
      payload,
    };
    return {
      content: [
        {
          type: "text",
          text: `Vista previa (no enviado). Este es el payload exacto que se enviaría tras la confirmación del usuario:\n${JSON.stringify(payload, null, 2)}`,
        },
      ],
      structuredContent: body,
    };
  }

  if (args.user_confirmed !== true) {
    throw new AmigableError({
      code: "CONFIRMATION_REQUIRED",
      message: `No se envió nada: falta la confirmación explícita del usuario. Pregunta en 1 línea: "${FEEDBACK_CONSENT_PROMPT}" y reintenta con user_confirmed: true solo si acepta (o usa dry_run: true para mostrar la vista previa).`,
      exitCode: 2,
      details: { param: "user_confirmed" },
      nextSteps: [
        {
          why: "Mostrar al usuario la vista previa exacta antes de pedir confirmación",
          mcp: {
            tool: "submit_feedback",
            arguments: {
              type: args.type,
              note: payload.note,
              user_confirmed: false,
              dry_run: true,
            },
          },
        },
      ],
    });
  }

  const receipt = await handler(payload);
  const body = {
    ok: receipt.ok,
    schemaVersion: "1",
    dry_run: false,
    status: receipt.status,
    ...(receipt.id ? { id: receipt.id } : {}),
    ...(receipt.count !== undefined ? { count: receipt.count } : {}),
    ...(receipt.message ? { message: receipt.message } : {}),
  };
  const text = receipt.ok
    ? `Reporte recibido${receipt.id ? `: ${receipt.id}` : ""} (estado: ${receipt.status}${receipt.count && receipt.count > 1 ? `, ${receipt.count} reportes iguales` : ""}). Comparte este id con el usuario.`
    : `No se envió el reporte (estado: ${receipt.status}).${receipt.message ? ` ${receipt.message}` : ""}`;
  return {
    content: [{ type: "text", text }],
    structuredContent: body,
  };
}

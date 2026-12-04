import { ProtocolError } from "./mcp-session.ts";

export interface PromptDescriptor {
  name: string;
  title: string;
  description: string;
  arguments: Array<{
    name: string;
    description: string;
    required: boolean;
  }>;
}

export const PROMPT_CATALOG: readonly PromptDescriptor[] = [
  {
    name: "auditoria_entidad",
    title: "Auditoría rápida de ejecución presupuestal (OPP / OCI)",
    description:
      "Guía paso a paso para auditar el avance SIAF, cuello de botella y proyectos rezagados de una entidad del Estado peruano.",
    arguments: [
      {
        name: "entidad",
        description:
          "Nombre, sigla, RUC o entity_id (ej. MINSA, GORE Cusco, MUNI.300684).",
        required: true,
      },
      {
        name: "anio",
        description: "Año fiscal 2016-2026 (opcional, default 2026).",
        required: false,
      },
    ],
  },
  {
    name: "comparar_entidades",
    title: "Benchmarking multi-entidad y cruce de programas",
    description:
      "Compara 2 a 10 entidades bajo el mismo corte SIAF y cruza los programas presupuestales compartidos.",
    arguments: [
      {
        name: "entidades",
        description:
          "Lista separada por comas (ej. 'MINSA, MINEDU, MTC' o 3 gobiernos regionales).",
        required: true,
      },
      {
        name: "anio",
        description: "Año fiscal 2016-2026 (opcional, default 2026).",
        required: false,
      },
    ],
  },
  {
    name: "investigar_obra_cui",
    title:
      "Investigación integral de obra pública por CUI (SIAF + Invierte.pe SSI)",
    description:
      "Analiza una obra pública por CUI comparando avance físico F12-B vs financiero, sobrecosto viable vs actualizado y ejecución por ejecutora.",
    arguments: [
      {
        name: "cui",
        description: "Código Único de Inversiones de 7 dígitos (ej. 2600073).",
        required: true,
      },
      {
        name: "anio",
        description: "Año fiscal 2016-2026 (opcional, default 2026).",
        required: false,
      },
    ],
  },
];

export function buildPromptMessages(
  name: string,
  args: Record<string, string>,
): {
  description: string;
  messages: Array<{ role: "user"; content: { type: "text"; text: string } }>;
} {
  const prompt = PROMPT_CATALOG.find((p) => p.name === name);
  if (!prompt) {
    throw new ProtocolError(-32602, `Unknown prompt: ${name}`, { name });
  }
  const year = args.anio?.trim() || "2026";

  if (name === "auditoria_entidad") {
    const entidad = args.entidad?.trim();
    if (!entidad) {
      throw new ProtocolError(
        -32602,
        "El prompt auditoria_entidad requiere argumento 'entidad'.",
      );
    }
    return {
      description: prompt.description,
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Realiza una auditoría ejecutiva del presupuesto ${year} de "${entidad}" usando las tools de amigable:`,
              "1. Llama primero a `search_entity` para confirmar el `entity_id` exacto (y RUC si figura). Si hay ambigüedad territorial o fuzzy match, detente y muéstrame las opciones.",
              `2. Llama a \`get_overview\` con el \`entity_id\` resuelto para ${year} (cascada PIA->Girado, cuello de botella, genéricas y top 5 proyectos por saldo).`,
              `3. Llama a \`query_budget\` con \`by: "mes"\` y \`compareYear: ${Math.max(2016, Number(year) - 1)}\` para comparar el ritmo mensual acumulado.`,
              "4. Entrega un resumen conciso con cifras en S/, fecha de corte `as_of`, avisos/alertas y el `portal_url` reproducible.",
            ].join("\n"),
          },
        },
      ],
    };
  }

  if (name === "comparar_entidades") {
    const entidades = args.entidades?.trim();
    if (!entidades) {
      throw new ProtocolError(
        -32602,
        "El prompt comparar_entidades requiere argumento 'entidades'.",
      );
    }
    return {
      description: prompt.description,
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Compara el presupuesto ${year} de estas entidades: ${entidades}.`,
              "1. Resuelve cada entidad con `search_entity` para usar `entity_id` exactos (sin mezclar pliego con sector ni GORE con municipalidad).",
              `2. Ejecuta \`compare_entities\` con \`year: ${year}\` y \`by: "categoria"\` para rankear avance y cruzar programas presupuestales en común.`,
              "3. Presenta tabla comparativa, programas compartidos con mayor brecha y la fecha de corte SIAF común.",
            ].join("\n"),
          },
        },
      ],
    };
  }

  const cui = args.cui?.trim();
  if (!cui) {
    throw new ProtocolError(
      -32602,
      "El prompt investigar_obra_cui requiere argumento 'cui'.",
    );
  }
  return {
    description: prompt.description,
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: [
            `Investiga la obra pública CUI ${cui} en el año ${year}:`,
            `1. Llama a \`get_project\` con \`cui: "${cui}"\` y \`year: ${year}\`.`,
            "2. Reporta avance físico F12-B vs avance financiero acumulado, variación entre costo viable y costo actualizado, plazo, beneficiarios y niveles/ejecutoras del año.",
            "3. Si recibes el aviso `SSI_UNAVAILABLE`, indícalo explícitamente e incluye el enlace a Invierte.pe SSI y el comando local `npx amigable project get`.",
          ].join("\n"),
        },
      },
    ],
  };
}

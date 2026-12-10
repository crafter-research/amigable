import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PACKAGE_ROOT } from "./catalog.ts";
import { AmigableError } from "./errors.ts";
import { METHODOLOGY_DOCS, getMethodologyDoc } from "./service.ts";
import { AMIGABLE_VERSION } from "./transport.ts";

export interface SkillDefinition {
  name: string;
  description: string;
  refs: readonly string[];
  body: () => string;
}

const CORE_SKILL_BODY = () => `---
name: core
version: "${AMIGABLE_VERSION}"
description: "Guía operativa versionada de amigable (CLI + MCP no oficial sobre MEF Consulta Amigable / SIAF)."
---

# amigable core (v${AMIGABLE_VERSION})

Consulta presupuesto público del Perú (MEF Consulta Amigable / SIAF, 2016-2026) con centavos exactos, validación en runtime \`abs(grp1 - td) < S/ 1.00\` y trazabilidad auditable. **Proyecto independiente y no oficial de Crafter Research.**

## Reglas para agentes

1. **Nunca adivines códigos de entidad ni de programa.** Usa \`amigable entity search\` o \`amigable catalog list categorias|funciones\` (0 llamadas de red). Ante \`AMBIGUOUS_ENTITY\`, devuelve los candidatos al usuario.
2. **Nunca sumes ni restes montos manualmente.** Usa \`summary\`, \`fases\`, \`page.rest\`, \`yoy_*\` y \`comparison\` calculados en centavos exactos.
3. **Cita siempre \`provenance.as_of\` y \`provenance.portal_url\`.**
4. **Exit code \`5\` = fallo de integridad** (\`PARSE_MISMATCH\`, \`SCHEMA_DRIFT\`, \`INCOMPLETE_PAGINATION\`, \`MIXED_CUTOFF\`): no confíes ni reportes esos números.
5. **Salida automática:** JSON limpio en \`stdout\` cuando no es TTY (o con \`--json\`); tabla humana con colores 256 en TTY; diagnósticos/banner/progreso siempre en \`stderr\`.

## Comandos principales

\`\`\`bash
# Atajo ejecutivo (cascada SIAF, cuello, genéricas y top 5 proyectos)
amigable avance minsa
amigable avance "municipalidad provincial del cusco" --source mensual

# Resolver entidades y catálogos offline (0 GETs)
amigable entity search "san miguel, lima"
amigable entity search cusco
amigable catalog list categorias --filter materno
amigable catalog list funciones

# Consultas filtradas por los 6 grupos oficiales del MEF
amigable budget get --entity E.11.011 --by generica --year 2026
amigable budget get --entity E.11.011 --categoria "materno" --fuente RO --by mes --compare-year 2025
amigable budget get --entity R --by pliego --scope proyectos --sort -avance --top 25

# Comparar y rankear 2 a 25 entidades (+ cruce de programas en común)
amigable budget compare --entities "minsa,minedu,mtc" --sort -avance
amigable budget compare --entities "R.99.446,R.99.443,R.99.457" --by categoria --scope proyectos

# Series temporales filtrables (anual 2016-2026 o mensual continua YYYY-MM)
amigable budget series --entity E.11.011 --from 2020 --to 2026 --freq anual
amigable budget series --entity MUNI.300684 --from 2025 --to 2026 --freq mensual --generica 2.6

# Proyectos de inversión (CUI) y alertas
amigable project alerts --entity MUNI.300684 --top 15
amigable project get 2001621 --year 2026

# Evidencia OCI, introspección, salud y MCP
amigable budget get --entity E.11.011 --by generica --evidence-dir /tmp/evidencia-oci
amigable schema
amigable doctor --full
amigable mcp
\`\`\`

## Fuentes MEF (\`--source\`)

- \`diario\` (default): \`/transparencia/Navegador/Navegar_7.aspx\`, actualización diaria (corte D-1).
- \`mensual\`: \`/transparencia/mensual/Navegar_6.aspx\`, corte de cierre mensual oficial.
- Consulta Amigable no tiene desagregación por día calendario; la granularidad temporal más fina es \`mes\` (\`23=\`, flujo mensual exacto).

## Tools y Skills sobre MCP (\`amigable mcp\` y \`https://amigable.crafter.ing/mcp\`)

Protocolo **MCP \`2026-07-28\`** (\`server/discover\`, \`_meta\` stateless, \`notifications/cancelled\`, \`notifications/progress\`) con compatibilidad legacy \`2025-11-25\`..\`2024-11-05\` y extensión **SEP-2640 Skills over MCP** (\`io.modelcontextprotocol/skills\`, \`skills/list\`, \`skills/get\`, \`resources/directory/read\`, URIs \`skill://amigable/SKILL.md\`, \`skill://operario/SKILL.md\`, \`skill://auditoria/SKILL.md\` con digests \`sha256:\`).

10 tools de consulta read-only + submit_feedback:

- \`search_entity\`: busca entidades en el catálogo 2026 (3,177 entidades, 1,835 con RUC SUNAT, 0 GETs; acepta nombre, sigla, entity_id, UBIGEO, SEC_EJEC o RUC de 11 dígitos).
- \`get_overview\`: resumen ejecutivo 1-call (cascada SIAF, saldos, cuello de botella, genéricas y top 5 proyectos por saldo).
- \`query_budget\`: consulta una entidad/dimensión con todos los filtros MEF (incl. proyecto, división, grupo funcional, subgenérica, específica) y \`--source\`.
- \`compare_entities\`: compara y rankea 2 a 25 entidades y cruza sus programas (\`by: "categoria"\`, alias \`programa\`).
- \`query_series\`: serie temporal anual (2016-2026) o mensual continua (\`YYYY-MM\`).
- \`project_alerts\`: proyectos de inversión ordenados por saldo por devengar con alertas determinísticas.
- \`get_project\`: desagrega un CUI por nivel (\`E/R/M\`) y ejecutoras + ficha Invierte.pe SSI (avance físico F12-B vs financiero).
- \`list_catalog\`: lista offline programas (91), funciones (25), fuentes, rubros o genéricas.
- \`server_status\`: estado del servidor, cortes SIAF diario y mensual, y cobertura del catálogo.
- \`get_methodology\`: lee \`ejecucion\`, \`trampas\`, \`reglas\` o \`dimensiones\` (parámetro \`doc\`).
- \`submit_feedback\` (no read-only): envía un reporte anónimo a los mantenedores; ver la sección de feedback abajo.

## Reportar problemas a los mantenedores (feedback)

amigable mejora con reportes concretos de agentes. Usa \`submit_feedback\` (MCP) o \`amigable feedback\` (CLI) solo cuando haya un defecto real de amigable, no del usuario ni del MEF.

**Cuándo sí reportar:**
- Cifras no comparables para la misma entidad, año, \`source\` y \`as_of\` (ej. web vs MCP vs CLI).
- Un error que contradice este skill (ej. una dimensión documentada devuelve \`INVALID_DIMENSION\`).
- Exit code \`5\` / \`SCHEMA_DRIFT\` u otro fallo de integridad.
- Una entidad real que no aparece tras 2 búsquedas distintas con \`search_entity\`.
- Fricción de herramienta: necesitaste 3 o más llamadas o aritmética manual para algo que debería ser 1 llamada.

**Cuándo NO reportar:**
- Errores de validación que corregiste al primer reintento.
- Caídas o bloqueos del MEF (\`UPSTREAM_*\`), rate limits (\`429\`) o circuito abierto.
- Texto libre sin consentimiento del usuario, o cualquier dato personal.

**Consentimiento:**
- **Chats (Claude, ChatGPT):** pide SIEMPRE confirmación en 1 línea antes de enviar: *"¿Envío un reporte anónimo a amigable con la herramienta, parámetros y lo esperado vs. lo obtenido? No incluye tus mensajes."* Solo con un "sí" explícito llama \`submit_feedback\` con \`user_confirmed: true\`. Puedes mostrar antes la vista previa exacta con \`dry_run: true\`.
- **Agentes de terminal o código (fx, Codex, Claude Code):** puedes enviar con \`amigable feedback ... --yes\` solo ante defectos reproducibles de amigable y si no hay opt-out (\`AMIGABLE_FEEDBACK=0\` o \`DO_NOT_TRACK=1\`). Informa siempre el \`id\` del recibo (\`fb_...\`) al usuario en tu respuesta final.
- Máximo 1 reporte por problema distinto y 3 por conversación.

**Cero datos personales:** nunca incluyas nombres de personas, emails, teléfonos, DNI, rutas locales, tokens ni mensajes del usuario. Describe el problema en términos de herramienta, parámetros, esperado vs. obtenido y \`as_of\`. amigable además redacta PII en el servidor, pero no confíes en eso.

\`\`\`bash
amigable feedback "query_budget by=programa devuelve INVALID_DIMENSION" --type bug --tool query_budget \\
  --expected "desglose por categoria" --actual "INVALID_DIMENSION" --dry-run   # vista previa exacta
amigable feedback --help
\`\`\`

## Cargar más contexto

\`\`\`bash
amigable skills get core --ref ejecucion     # fases PIA/PIM/Cert/Comp/Dev/Gir
amigable skills get core --ref trampas       # colisión pliego 011, bug de cabecera History, EsSalud/FONAFE, Cusco 4 sentidos
amigable skills get core --ref reglas        # brechas, cuello, SECUENCIA_INVERTIDA, alertas CUI
amigable skills get core --ref dimensiones   # 26 dimensiones y alias observados (2.3, 2.6, RO, FONCOMUN, CANON)
amigable skills get core --full              # guía core + todas las referencias juntas
amigable skills get operario                 # playbooks de gestión OPP / municipalidad / GORE
amigable skills get auditoria                # protocolo OCI de recibos y verificación
\`\`\`
`;

const OPERARIO_SKILL_BODY = () => `---
name: operario
version: "${AMIGABLE_VERSION}"
description: "Flujos diarios para analistas de OPP, municipalidades, gobiernos regionales y gestores de inversión."
---

# amigable operario (v${AMIGABLE_VERSION})

Fija tu entidad una vez para omitir \`--entity\` en tus consultas diarias:

\`\`\`bash
export AMIGABLE_ENTITY=MUNI.300684   # o tu SEC_EJEC / UBIGEO / entity_id
\`\`\`

## 1. Chequeo de lunes por la mañana (saldos y cuello de botella)

\`\`\`bash
amigable avance
amigable budget get --by mes --compare-year 2025
\`\`\`

## 2. Proyectos de inversión atorados antes del cierre fiscal

\`\`\`bash
amigable project alerts --entity "$AMIGABLE_ENTITY" --top 20
amigable project get <CUI> --year 2026
\`\`\`

## 3. Comparar tu ejecución contra pares y cruzar programas

\`\`\`bash
amigable budget compare --entities "R.99.446,R.99.443,R.99.457" --scope proyectos --sort -avance
amigable budget compare --entities "R.99.446,R.99.443" --by categoria --scope proyectos
\`\`\`

## 4. Exportar serie histórica o tabla lista para Excel

\`\`\`bash
amigable budget series --entity "$AMIGABLE_ENTITY" --from 2019 --to 2026 --freq anual --format csv --out /tmp/serie.csv
amigable budget get --entity "$AMIGABLE_ENTITY" --by generica --format csv --out /tmp/genericas.csv
\`\`\`
`;

const AUDITORIA_SKILL_BODY = () => `---
name: auditoria
version: "${AMIGABLE_VERSION}"
description: "Protocolo de integridad numérica y recibos verificables (SHA-256 + portal_url) para informes OCI."
---

# amigable auditoria (v${AMIGABLE_VERSION})

## Recibo verificable con HTML crudo y SHA-256

\`\`\`bash
amigable budget get --entity E.11.011 --by generica --year 2026 --evidence-dir /tmp/evidencia-oci
\`\`\`

Genera dos archivos atómicamente solo si todas las aserciones de integridad pasan:
- \`<timestamp>-<sha10>.html\`: respuesta cruda del MEF.
- \`<timestamp>-<sha10>.receipt.json\`: \`url\`, \`portal_url\` (abrible en navegador oficial), \`as_of\`, \`fetched_at\`, \`body_sha256\` y el sobre JSON completo.

## Validación previa a emitir informe

\`\`\`bash
amigable doctor --full
\`\`\`

Si algún comando sale con **exit code \`5\`** (\`PARSE_MISMATCH\`, \`SCHEMA_DRIFT\`, \`INCOMPLETE_PAGINATION\`, \`MIXED_CUTOFF\`), detén el análisis y no incluyas cifras hasta inspeccionar el portal oficial en \`portal_url\`.
`;

const SKILLS_REGISTRY: Record<string, SkillDefinition> = {
  core: {
    name: "core",
    description:
      "Guía principal agent-first: comandos, filtros MEF, compare, series, MCP e invariantes SIAF",
    refs: METHODOLOGY_DOCS,
    body: CORE_SKILL_BODY,
  },
  operario: {
    name: "operario",
    description:
      "Flujos prácticos para analistas OPP, municipalidades, GORE y gestores de inversión pública",
    refs: ["ejecucion", "reglas"],
    body: OPERARIO_SKILL_BODY,
  },
  auditoria: {
    name: "auditoria",
    description:
      "Protocolo OCI de recibos verificables (--evidence-dir, SHA-256, exit 5 y trampas MEF)",
    refs: ["trampas", "reglas"],
    body: AUDITORIA_SKILL_BODY,
  },
};

export function listBundledSkills(): Array<{
  name: string;
  description: string;
  refs: readonly string[];
  version: string;
}> {
  return Object.values(SKILLS_REGISTRY).map((s) => ({
    name: s.name,
    description: s.description,
    refs: s.refs,
    version: AMIGABLE_VERSION,
  }));
}

export function getBundledSkill(
  name: string,
  opts: { full?: boolean; refs?: string[] } = {},
): {
  name: string;
  version: string;
  refs_included: string[];
  markdown: string;
} {
  const key = name.trim().toLowerCase();
  const def = SKILLS_REGISTRY[key];
  if (!def) {
    throw new AmigableError({
      code: "INVALID_PARAMS",
      message: `Skill desconocido: "${name}". Disponibles: ${Object.keys(SKILLS_REGISTRY).join(", ")}.`,
      exitCode: 2,
      details: { available: Object.keys(SKILLS_REGISTRY) },
      nextSteps: [
        {
          why: "Listar todos los skills empaquetados",
          cli: "amigable skills list",
        },
      ],
    });
  }

  const sections: string[] = [def.body().trim()];
  const refsToInclude: string[] = [];

  if (opts.full) {
    refsToInclude.push(...def.refs);
  } else if (opts.refs && opts.refs.length > 0) {
    for (const rawRef of opts.refs) {
      const stem = rawRef
        .trim()
        .toLowerCase()
        .replace(/^references\//, "")
        .replace(/^methodology\//, "")
        .replace(/\.md$/, "");
      if (!refsToInclude.includes(stem)) refsToInclude.push(stem);
    }
  }

  const loadedRefs: string[] = [];
  for (const refId of refsToInclude) {
    const doc = getMethodologyDoc(refId);
    loadedRefs.push(doc.id);
    sections.push(
      `\n---\n<!-- ref: methodology/${doc.id}.md -->\n\n${doc.markdown.trim()}`,
    );
  }

  // Also ensure methodology directory is accessible (guards broken installs)
  const methodDir = join(PACKAGE_ROOT, "methodology");
  if (!existsSync(methodDir)) {
    throw new AmigableError({
      code: "INTERNAL_ERROR",
      message: `Directorio methodology/ no encontrado en ${PACKAGE_ROOT}.`,
      exitCode: 1,
    });
  }

  // Touch readFileSync import cleanliness if needed; getMethodologyDoc already uses it
  void readFileSync;

  return {
    name: def.name,
    version: AMIGABLE_VERSION,
    refs_included: loadedRefs,
    markdown: `${sections.join("\n")}\n`,
  };
}

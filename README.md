# Amigable (`crafter-research/amigable`)

CLI y servidor MCP (no oficial) para consultar en vivo el presupuesto público del Perú desde **MEF Transparencia Económica / Consulta Amigable (SIAF)** con integridad numérica al centavo, diseñado para operarios del Estado (OPP, unidades ejecutoras, municipalidades, GORE, OCI) y agentes de IA.

> **Aviso importante:** `amigable` es un proyecto independiente y **no oficial** de Crafter Research. No escribe ni modifica nada en el SIAF, no evade controles de acceso y no sustituye los reportes oficiales del Ministerio de Economía y Finanzas (MEF). Todas las respuestas incluyen `as_of` (fecha de corte del portal) y `portal_url` reproducible en navegador.

## Qué resuelve para operarios del Estado

- **Cero navegador en ejecución normal:** consulta directamente la superficie stateless de `Navegar_7.aspx` (2016-2026) con cola serial respetuosa (1 req/s), UA honesto y caché en disco invalidada por `as_of` (nunca mezcla cortes D-1 distintos).
- **Integridad numérica auditable:** extrae centavos exactos desde `input[name="grp1"]` y verifica en runtime `abs(grp1 - td) < S/ 1.00` por cada fila y columna. Ante deriva del portal aborta con **exit code `5`** (`PARSE_MISMATCH` / `SCHEMA_DRIFT`) sin emitir filas.
- **Protección contra bugs silenciosos del portal MEF:**
  - Fuerza `_uhc=yes` y nunca lee `table.History` (evita el bug donde `Certificación` aparece como `81` en lugar de `285,146,328,331`).
  - Exige cadena completa de ancestros (`1=E&2=11&3=011`) para evitar la colisión silenciosa de pliego `011` (+S/ 25.6M entre MINSA y Despacho Presidencial).
  - Precalcula brechas por fase (`por_certificar`, `certificado_sin_comprometer`, `comprometido_sin_devengar`, `devengado_sin_girar`, `saldo_por_devengar`), cuello de botella y alertas mecánicas de proyectos en código determinístico.
  - Detecta `SECUENCIA_INVERTIDA` sin recortar saldos negativos a cero.
- **Resolución inteligente sin adivinar:** catálogo 2026 empaquetado (~3,100 entidades, 0 GETs al arrancar), siglas (`MINSA`, `MML`, `GORE`), alias de clasificadores (`2.3`, `2.6`, `RO`, `RDR`, `FONCOMUN`, `CANON`), conocimiento negativo (`EsSalud` y empresas `FONAFE` devuelven `ENTITY_NOT_IN_SOURCE`) y desambiguación territorial de 4 sentidos para `Cusco`, `Lima` y `Callao`.
- **Evidencia para OCI:** `--evidence-dir <dir>` guarda el HTML crudo y un `receipt.json` con `body_sha256`, `as_of` y `portal_url`.

## Instalación y uso rápido (Node >= 20 o Bun)

```bash
bun install
bun run build
bun link

# Atajo ejecutivo para operarios (saldos, cuello, genéricas y top 5 proyectos por saldo)
amigable avance "minsa"
amigable avance "municipalidad provincial del cusco"

# Resolver entidades sin llamadas de red
amigable entity search "san miguel, lima"
amigable entity search "cusco"

# Consultas cruzadas y curva mensual interanual
# Comparar 2 a 25 entidades lado a lado y cruzar programas en común
amigable budget compare --entities "minsa,minedu,mtc" --by categoria

# Series temporales filtrables (anual 2016-2026 o mensual continua YYYY-MM)
amigable budget series --entity E.11.011 --from 2020 --to 2026 --freq anual
amigable budget series --entity E.11.011 --from 2025 --to 2026 --freq mensual --source mensual

# Catálogo offline de programas (91 categorías), funciones (25), fuentes, rubros y genéricas
amigable catalog list categorias --filter materno

# Manual versionado embebido en el binario (patrón evergreen tipo agent-browser)
amigable skills list
amigable skills get core --full

# Consultas cruzadas por los 6 grupos de filtros MEF y curva mensual comparada
amigable budget get --entity E.11.011 --by generica --year 2026
amigable budget get --entity E.11.011 --by mes --compare-year 2025
amigable budget get --entity E.11.011 --categoria "materno" --fuente RO --by mes

# Alertas de proyectos e inspección por CUI (desagregado por E/R/M y ejecutoras + link Invierte.pe SSI)
amigable project alerts --entity MUNI.300684 --top 15
amigable project get 2001621 --year 2026

# Exportar a CSV (UTF-8 con BOM para Excel) o guardar evidencia OCI
amigable budget get --entity E.11.011 --by generica --format csv --out minsa-2026.csv
amigable budget get --entity E.11.011 --by generica --evidence-dir ./evidencia-oci

# Diagnóstico de salud y canarios de integridad
amigable doctor --full
```

## Servidor MCP (10 tools de consulta + submit_feedback, protocolo 2026-07-28 + SEP-2640 Skills over MCP)

```bash
amigable mcp                  # stdio (Claude Desktop, Cursor, Codex, fx)
amigable mcp --http --port 8787

# Remoto (cero instalación)
claude mcp add --transport http amigable https://amigable.crafter.ing/mcp
```

Sin terminal: abre [amigable.crafter.ing/conectar](https://amigable.crafter.ing/conectar) y pega `https://amigable.crafter.ing/mcp` como conector en Claude, ChatGPT o Cursor (gratis, sin cuenta ni API key).

Configuración MCP (`stdio`):

```json
{
  "mcpServers": {
    "amigable": {
      "command": "npx",
      "args": ["-y", "amigable", "mcp"]
    }
  }
}
```

Tools de consulta (`readOnlyHint: true`): `search_entity` (con RUC oficial SUNAT en 1,835 entidades), `get_overview`, `query_budget`, `compare_entities`, `query_series`, `project_alerts`, `get_project` (SIAF + Invierte.pe SSI), `list_catalog`, `server_status`, `get_methodology`.
`submit_feedback` (`readOnlyHint: false`): reporte anónimo a los mantenedores, solo con `user_confirmed: true` (o `dry_run: true` para la vista previa). Equivalente CLI: `amigable feedback --help`. Opt-out: `AMIGABLE_FEEDBACK=0` o `DO_NOT_TRACK=1`.
Skills over MCP (SEP-2640): `skill://amigable/SKILL.md`, `skill://operario/SKILL.md`, `skill://auditoria/SKILL.md` (`skills/list`, `skills/get`, `resources/directory/read`).
Resources legacy: `amigable://methodology/ejecucion`, `amigable://methodology/trampas`, `amigable://methodology/reglas`, `amigable://catalog/dimensiones`.

## Códigos de salida (CLI)

- `0`: éxito (puede incluir `warnings[]` no fatales como `SECUENCIA_INVERTIDA` o `YTD_VS_FULL_YEAR`)
- `1`: error interno
- `2`: error de entrada o dominio (`AMBIGUOUS_ENTITY`, `ENTITY_NOT_IN_SOURCE`, `UNSUPPORTED_YEAR`, `INCOMPLETE_ANCESTRY`, `MISSING_PARENT_FILTER`, `TOO_LARGE`, `PAGE_CAP`)
- `3`: resultado vacío (`EMPTY_RESULT`)
- `4`: error upstream (`UPSTREAM_BLOCKED`, `UPSTREAM_SOFT_404`, `UPSTREAM_TIMEOUT`)
- `5`: **error de integridad** (`PARSE_MISMATCH`, `SCHEMA_DRIFT`, `MIXED_CUTOFF`: no confiar en los números)

## Licencia

- Código: **Apache-2.0**
- Datos consultados: fuente pública MEF Consulta Amigable (SIAF), atribución obligatoria al MEF.

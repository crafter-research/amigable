# Changelog

Todos los cambios relevantes de `amigable` (CLI, servidor MCP y web `https://amigable.crafter.ing`). Cada release publicado en `main` genera automáticamente un GitHub Release y actualiza `https://amigable.crafter.ing/changelog`.

## [0.1.5] - 2026-12-04

### Novedades

- **Web "Cierre 2026" y páginas citables permanentes:** lanzamiento de `/cierre-2026`, `/e/[id]` (con soporte por año `/e/[id]/[anio]`, redirección desde alias y RUC), `/cui/[cui]` y 3 tarjetas OG dinámicas (`1200x630` en Geist TTF) listas para compartir en X y WhatsApp.
- **Descarga directa en navegador:** exportación de CSV (UTF-8 con BOM y protección contra inyección de fórmulas) y `receipt.json` auditable con `body_sha256`, `csv_sha256` y `portal_url` oficial del MEF.
- **Invierte.pe SSI funcionando desde la nube:** `ssi.ts` migrado a aritmética exacta en centavos enteros e índice diario de las 602 obras más grandes desde `fs.datosabiertos.mef.gob.pe/DETALLE_INVERSIONES.csv`, resolviendo el bloqueo geográfico de `ofi5.mef.gob.pe` en Vercel Cloud.
- **Rollover automático 2027+ sin años futuros falsos:** `MAX_SUPPORTED_YEAR` y `DEFAULT_YEAR` dinámicos (`Math.max(2026, año actual)`), guardrail fail-closed si el MEF responde silenciosamente con un año anterior al solicitado (`UNSUPPORTED_YEAR`), fallback multi-año de catálogo y workflow diario `.github/workflows/refresh-snapshots.yml` (07:30 Lima).
- **Protección anti-Imperva en la web:** caché compartida (`unstable_cache`), circuit breaker de 300 s ante HTTP 403, allowlist de parámetros en `/api/*`, límite de 64 KiB en `/mcp` y rate limit por IP.
- **Página `/changelog` automática y `/metodologia` rediseñada:** renderizado editorial real de Markdown (tablas, listas, bloques de código, callouts) y changelog sincronizado con GitHub Releases.
- **Enlaces citables desde CLI y MCP:** `amigable avance`, `budget get`, `project get`, `entity search` y las tools MCP muestran el enlace directo a `https://amigable.crafter.ing/e/<id>` y `/cui/<CUI>`.

## [0.1.4] - 2026-12-04

### Novedades y correcciones

- **Búsqueda tolerante a erratas (offline):** fallback Damerau-Levenshtein (`minsterio de salud`, `mirafores`, `gobierno regional de arequpa`) que sugiere candidatos sin auto-seleccionar (`exact_match: null`).
- **Normalización sin espacios y mejor ranking:** `provias` devuelve tanto Provías Nacional (`UE.1078`) como Provías Descentralizado (`UE.1250`), y `municipalidad de cuzco` posiciona #1 a la Municipalidad Provincial del Cusco (`MUNI.300684`).
- **Alias institucionales e históricos:** `MINAGRI -> MIDAGRI`, `OSCE -> OECE`, `PRONIED`, `SERVIR`, `AGRORURAL`, `PRONIS`, `PRONABEC`, `PAE`, `Qali Warma`, entre otros.
- **85 Unidades Ejecutoras históricas (2016-2025):** catálogo ampliado a 3,262 entidades con `active_years` y `replaced_by` (ej. Qali Warma `UE.1456` reemplazada por PAE `UE.1786`).
- **Fix MIDIS 2020 (`BLANK_FIELD_ZERO`):** PIA vacío en Juntos/Pensión 65/Contigo y celdas de ejecución vacías con `PIM = 0` en Progresa (`1690`) se interpretan como `S/ 0.00` con aviso explícito en vez de falso `SCHEMA_DRIFT`.
- **Series y superficie MCP completa:** aviso `PARTIAL_MONTH_YOY` en mes en curso, recurso verificable `amigable://evidence/{sha256}`, `outputSchema` en las 10 tools, 3 `prompts` (`auditoria_entidad`, `comparar_entidades`, `investigar_obra_cui`) y cabeceras CORS + `OPTIONS` en `/mcp`.

## [0.1.3] - 2026-12-04

### Correcciones y mejoras

- **Fix totales y resto con filtros combinados (`fuente + generica` y `top < filas`):** suma directa de todas las filas en memoria sin duplicar claves de desglose, y validación `TOTAL_MISMATCH` (exit 5) ante totales padre inconsistentes.
- **Bloqueo de `--by` en el mismo nivel o superior de la entidad:** `MINSA --by pliego`, `GORE Cusco --by sector` y `MP Cusco --by municipalidad` ahora fallan explícitamente con `INVALID_DIMENSION` (exit 2).
- **Validación estricta en MCP:** esquemas Zod `.strict()` devolviendo `isError: true`, fix de `get_methodology` (`doc`) y renderizado completo de warnings, alertas CUI, comparativa mensual y matriz compartida en texto Markdown con unidades `S/ ... mil M`.
- **RUC oficial SUNAT (módulo 11) en 1,835 entidades:** cruce determinista desde Plataforma Nacional de Datos Abiertos (PCM) + búsqueda directa por RUC de 11 dígitos en web, CLI y MCP.
- **3 nuevas tools MCP (10 en total):** `get_overview`, `list_catalog` y `server_status`, además de filtros completos (`proyecto`, `division`, `grupo_funcional`, `subgenerica`, `especifica`).

## [0.1.2] - 2026-12-04

### Novedades

- **Separación por tipo de gasto en la web:** selector `Todo | Actividades | Obras` en vivo contra MEF Consulta Amigable.
- **Integración Invierte.pe SSI (`project get <CUI>` y pestaña `Proyectos (CUI)`):** avance físico Formato 12-B vs avance financiero acumulado, costo viable vs actualizado, plazo, beneficiarios y TLS estricto con CA intermedia pública (`ssi-ca.ts`).

## [0.1.1] - 2026-12-04

### Novedades

- **Protocolo MCP `2026-07-28` + SEP-2640 Skills over MCP:** `server/discover`, `_meta` stateless, `skills/list`, `skills/get`, `resources/directory/read`, URIs `skill://` con digests `sha256:`, transporte `stdio` endurecido con cancelación (`AbortSignal`) y notificaciones de progreso.
- **Publicación automática en npm con OIDC Trusted Publishing** y atestación Sigstore provenance.

## [0.1.0] - 2026-12-03

### Lanzamiento inicial

- CLI en Node ESM + servidor MCP (stdio y Streamable HTTP) + website `https://amigable.crafter.ing` (Geist + Geist Mono).
- Catálogo 2026 empaquetado (3,177 entidades, 91 categorías, 25 funciones), paridad al centavo `abs(grp1 - td) < S/ 1.00` (exit 5), desambiguación territorial de 4 sentidos (Cusco, Lima, Callao), conocimiento negativo (EsSalud, FONAFE), comparativo multi-entidad, series anuales/mensuales, fuente diaria/mensual y evidencia auditable `--evidence-dir`.

# Changelog

Todos los cambios relevantes de `amigable` (CLI, servidor MCP y web `https://amigable.crafter.ing`). Cada release publicado en `main` genera automáticamente un GitHub Release y actualiza `https://amigable.crafter.ing/changelog`.

## [0.2.0] - 2026-12-10

### Agregado
- Onboarding sin terminal en `https://amigable.crafter.ing/conectar` (guías en 2 pasos para Claude y ChatGPT, botón 1-clic para Cursor, 5 preguntas copiables por perfil), redirect `GET /mcp` en navegador hacia `/conectar` y `/.well-known/mcp/server-card.json`.
- Sistema de feedback agent-first: tool MCP `submit_feedback` (con consentimiento explícito `user_confirmed: true`, redacción de PII y modo `dry_run`), comando CLI `amigable feedback` (`--field`, `--dry-run`, `--yes`) y relay firmado `POST /api/feedback`.
- Sección proactiva «Reportar problemas a los mantenedores» en el skill empaquetado (`amigable skills get core` y `skill://amigable/SKILL.md`), `SERVER_INSTRUCTIONS`, `skills/amigable/SKILL.md` y `CONTRIBUTING.md`.

### Mejorado
- Normalización NFD (sin tildes, espacios/guiones, plurales y alias como `programa`, `unidad_ejecutora`, `genericas`, `region`) con sugerencias `did_you_mean` en `parseDimensionKey`, fuente única `DIMENSION_KEYS`, coerción de años/listas en `compare_entities` (límite unificado 2 a 25) y atributo OTel `amigable.error.param`.
- Filtro de probes sintéticos (`isSyntheticRequest`, `syntheticPolicy: "drop"`) y `maxDuration = 60` en `/mcp`.

## [0.1.10] - 2026-12-08

### Observabilidad MCP y web

- **Vercel MCP Observability (OpenTelemetry `SERVER` spans sin dependencias nuevas en el CLI):** `packages/mcp/src/mcp-telemetry.ts` emite spans estándar `mcp.method.name`, `gen_ai.operation.name`, `gen_ai.tool.name` y `gen_ai.prompt.name` (solo registrados), `vercel.rpc.client.name` acotado, `vercel.rpc.outcome`, `error.type` mapeado desde `AmigableErrorCode`, `rpc.response.status_code` y links SEP-414 (`traceparent`/`tracestate`), incluyendo rechazos del circuit breaker MEF (`api_error` / `upstream_blocked`).
- **Instrumentación web con `@crafter/telemetry/next` + Web Analytics y Speed Insights:** `apps/web/src/instrumentation.ts` registra `@vercel/otel` con redacción de `http.user_agent`/`http.referer` y despacha errores de servidor (`onRequestError`) hacia el control plane RSI; `apps/web/src/app/layout.tsx` integra `<Analytics />` y `<SpeedInsights sampleRate={0.1} softNavs={false} />`.

## [0.1.9] - 2026-12-04

### Novedades y correcciones

- **196 provincias municipales en catálogo (`MUNIS.<dep>.<prov>`) + `filters.provincia`:** cosechadas las 196 provincias oficiales del MEF (`3,458` entidades totales, `1,892/1,892` municipalidades enriquecidas con nombre de `provincia`). Ya puedes buscar `"huamalies"` o usar `entity: "MUNIS.10.05"` (o `filters: { provincia: "huamalies" }`) con `by: "municipalidad"` para traer todas las municipalidades de una provincia en 1 sola llamada.
- **`ubigeo`, `departamento` y `provincia` en `format: "rows"` y CSV:** las filas de municipalidades ahora incluyen `ubigeo` (6 dígitos), `departamento_code`, `departamento`, `provincia_code` y `provincia` listos para agrupar y cruzar sin lookups manuales.
- **`query_series` 1D (sin `by`) con presupuesto de tiempo y `cursor`:** elimina los HTTP 504 de Vercel en series largas de un solo proyecto o entidad (`2016-2026`); ante el límite de 24s devuelve resultado parcial honesto (`page.truncated: true`, `actual_from`/`actual_to`, `pending_years`, `page.next_cursor`) para reanudar sin pérdida.
- **`compare_entities` ampliado de 10 a 25 entidades:** permite comparar provincias completas (ej. las 11 municipalidades de Huamalíes) u otros grupos grandes, además de sugerir `MUNIS.<dep>.<prov>` `by: "municipalidad"` en 1 solo GET.
- **Parser `meta_fisica` blindado + columnas físicas en cruces 2D:** corregida la regex `Unidad de Medida:[ \t]*` en `parse.ts` para que nunca capture `"Avance Físico: 0 (0.0 %)"` cuando MEF omite la unidad de medida, agregado fallback a `aria-label` si `td[1]` viene vacío, aviso `META_FISICA_INCOMPLETA`, y preservación de `cantidad`/`unidad_medida`/`avance_fisico` en cruces 2D `by: [A, "meta"]`.

## [0.1.8] - 2026-12-04

### Correcciones y mejoras

- **Series parciales honestas con `cursor` (`query_series`):** si `query_series` (con o sin `by`) alcanza el presupuesto de tiempo/peticiones HTTP antes de completar todo el rango de años, ahora marca `page.truncated: true`, lista explícitamente `data.pending_years`, ajusta `actual_from`/`actual_to` en el encabezado y devuelve `page.next_cursor` para reanudar exactamente desde el año pendiente.
- **Cruce 2D `top: "all"` en remoto:** amplía el techo de peticiones HTTP por llamada de 15 a 22 (manteniendo la guarda de 24s contra timeout de Vercel, de modo que cruces de hasta 20 valores exteriores como los 17 pliegos de PCM salen en 1 sola llamada) y documenta explícitamente cuándo `top: "all"` pagina con `next_cursor`.
- **Etiquetado explícito de Meta Física Anual vs Obra F12-B:** `meta_fisica` ahora declara `alcance: "meta_anual"` + nota y encabezado `"Meta Física Anual (Cant. / UM / Avance del año)"`, diferenciándolo del `"Avance físico acumulado de la obra (F12-B)"` de Invierte.pe SSI (`get_project`).
- **Orden por defecto con filtro de trimestre:** `query_budget` con `filters.trimestre` (donde MEF devuelve `PIA` y `PIM` nulos) ahora ordena por `-devengado` por defecto en vez de `-pim`, y rechaza explícitamente `--sort pim/pia/avance/saldo` con `METRIC_NOT_AVAILABLE_FOR_DIMENSION`.
- **OpenGraph específico por entidad, año, obra y changelog:** corregida la herencia de `openGraph`/`twitter` en `layout.tsx` para que `/e/[id]`, `/e/[id]/[anio]`, `/cui/[cui]`, `/cierre-2026`, `/metodologia` y `/changelog` emitan su propio `og:title`, `og:description` y `og:url` en WhatsApp/X, más nuevas tarjetas OG dinámicas en `/e/[id]/[anio]/opengraph-image` y `/changelog/opengraph-image`.

## [0.1.7] - 2026-12-04

### Correcciones

- **Auto-inferencia de nivel sin `entity` en consultas agrupadas:** llamar a `query_budget` con `by: "municipalidad"` (ej. `{ year: 2026, by: "municipalidad", filters: { categoria: "0068" } }`) sin pasar `entity: "M"` ahora inyecta automáticamente `1=M&37=M` en vez de exigir `MISSING_PARENT_FILTER` (`1=`). Igual para `by: "mancomunidad"` (`1=M&37=N`) y `by: "sector"` (`1=E`).

## [0.1.6] - 2026-12-04

### Novedades (paneles económicos, metas físicas y exportaciones CSV)

- **Consultas agrupadas sin fricción de jerarquía intermedia:** `entity: "M"` con `by: "region"` / `"departamento"` / `"municipalidad"` inyecta automáticamente `37=M` (y `37=N` para `mancomunidad`), `entity: "R"` con `by: "pliego"` inyecta `2=99` (los 26 GOREs) y `by: "region"` sobre Gobierno Nacional/Regional/Total mapea directo a `ubicacion` (`21=`).
- **Metas Físicas del MEF (`by: "meta"`, código `13=`):** extrae directamente en 1 sola llamada la **cantidad programada**, **unidad de medida**, **avance físico** y **% físico** de `<tr class="More">` bajo cualquier entidad o programa presupuestal (ej. `0068`), sin atravesar los 8 pasos manuales del portal.
- **Series temporales desglosadas (`query_series` con `by`):** extrae paneles anuales o mensuales en formato largo por `pliego`, `ejecutora`, `generica`, `categoria`, `meta`, etc. en 1 llamada, con avisos automáticos `LABEL_CHANGED` (cuando un código cambia de nombre entre años) y `ENTITY_ABSENT_YEARS` (omite años sin registro en vez de rellenar con `0.00`).
- **Cruce de 2 dimensiones en formato largo (`by: ["pliego", "generica"]`):** soporta cruces 2D con verificación de suma padre/celdas (`TOTAL_MISMATCH` exit 5), presupuesto explícito anti-timeout (`HTTP 24s / 15 reqs` vs `stdio 120 reqs`) y continuación mediante `next_cursor`.
- **Paginación con `cursor`, `top` hasta `200` o `"all"`, `format: "rows"` y recurso CSV `amigable://export/{id}`:** permite descargar tablas largas (municipalidades, proyectos, hasta 500 ejecutoras en `get_project`) solo con columnas puras del portal (`PIA..Girado` + año + códigos de jerarquía como texto con ceros preservados) y exportarlas a CSV UTF-8 BOM descargable vía `resources/read` sin inflar el contexto JSON del modelo.
- **Visibilidad Sector vs Pliego en `search_entity` y guardrails preventivos:** `search_entity("PCM")` expone `hierarchy` y el sector padre `E.01` junto al pliego `E.01.001`; `search_entity("PCM", type: "sector")` y `"sector pcm"` resuelven directo a `E.01`; `compare_entities` alerta `ANCESTOR_OVERLAP` ante doble conteo jerárquico; `provenance.moneda = "PEN_nominal"` y `maxDuration = 30` en `/mcp`.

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

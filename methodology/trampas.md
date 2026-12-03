# Trampas y Límites de Consulta Amigable (MEF)

Lista verificada empíricamente el 2026-12-03 sobre `apps5.mineco.gob.pe/transparencia/Navegador/Navegar_7.aspx`.

## 1. Colisión silenciosa de códigos de Pliego y Provincia

El código de pliego `011` no es único globalmente: existe `011: M. DE SALUD` (Sector `11`) y `011: DESPACHO PRESIDENCIAL` (Sector `01`). Consultar `3=011` sin `1=E&2=11` devuelve HTTP 200 pero **fusiona ambos pliegos** (+S/ 25.6 millones de error silencioso). Lo mismo ocurre con Provincia `01` entre departamentos. **amigable bloquea filtros sin cadena de ancestros completa.**

## 2. Bug del servidor en `table.History` sin `_uhc=yes`

En peticiones GET directas sin `_uhc=yes`, la tabla `table.History` imprime el `Avance %` redondeado (por ejemplo `81`) en la celda de `Certificación` en lugar del monto real (`285,146,328,331`). **amigable envía siempre `_uhc=yes` y jamás lee `.History`.**

## 3. Redondeo en celdas vs centavos exactos en `grp1`

Las celdas `<td>` visibles redondean a soles enteros. Los montos exactos con centavos están en `<input type="radio" name="grp1" value="...">` en el orden `CODE/PIA/PIM/CompAnual/CompMensual/Devengado/Girado/Certificacion` (donde `Certificación` va al final, no tercera). **amigable valida en runtime `abs(grp1 - td) < 1` sol por cada celda y aborta con exit 5 (`PARSE_MISMATCH`) ante cualquier deriva.**

## 4. `PIA` y `PIM` son `null` en Trimestre y Mes

En las dimensiones `trimestre` (`22=`) y `mes` (`23=`), el portal devuelve cadenas vacías para PIA y PIM porque el marco presupuestal es anual. `mes` es **flujo mensual exacto** (`sum(12 meses) == devengado anual`). Nunca trates `PIA`/`PIM` vacíos como `0`.

## 5. Entidades fuera de Consulta Amigable (`ENTITY_NOT_IN_SOURCE`)

Consulta Amigable cubre entidades del Presupuesto del Sector Público (GN, GR, GL y Mancomunidades). **No incluye** a EsSalud ni a empresas bajo el ámbito de FONAFE (Petroperú, Sedapal, Banco de la Nación, Electroperú, etc.).

## 6. Ambigüedad territorial: "Cusco", "Lima", "Callao"

Preguntar por "presupuesto de Cusco" tiene cuatro lecturas válidas y cifras distintas:
1. Pliego Gobierno Regional del Cusco (`R.99.446`)
2. Municipalidad Provincial del Cusco (`MUNI.<sec_ejec>`)
3. Agregado de todas las municipalidades del departamento de Cusco (`MUNIS.08`)
4. Gasto total ejecutado por los 3 niveles de gobierno en el departamento de Cusco (`GEO.08`, dimensión `21=08`)

## 7. Comparación interanual (YTD vs año cerrado)

Comparar el año en curso (ejecución acumulada hasta la fecha de corte) contra un año cerrado (12 meses completos) subestima el avance del año en curso. Usa `--by mes` con `--compare-year` para comparar avance acumulado al mismo mes.

## 8. Qué NO tiene Consulta Amigable

No expone metas físicas detalladas, notas modificatorias presupuestales, detalle de proveedores/RUC ni expedientes SIAF individuales. Para detalle de obra de un CUI, usa el enlace a Invierte.pe SSI (`https://ofi5.mef.gob.pe/ssi/Ssi/Index?codigo={CUI}&tipo=2`).

# Reglas Determinísticas de Saldos y Alertas (`reglas_version: "2026.1"`)

Todas las brechas, porcentajes y banderas de alerta se calculan en código determinístico con centavos enteros exactos (nunca por el modelo de lenguaje).

## Brechas por fase (`fases`)

Calculadas sobre cada fila cuando `PIM` no es `null`:

| Campo | Fórmula | Significado operativo |
|---|---|---|
| `por_certificar` | `PIM - Certificación` | Crédito presupuestal sin certificar |
| `certificado_sin_comprometer` | `Certificación - Compromiso Anual` | Monto certificado aún no comprometido |
| `comp_anual_sin_mensual` | `Compromiso Anual - Compromiso Mensual` | Brecha de calendarización mensual |
| `comprometido_sin_devengar` | `Compromiso Mensual - Devengado` | Compromiso mensual pendiente de devengado |
| `devengado_sin_girar` | `Devengado - Girado` | Devengado pendiente de pago (tesorería) |
| `saldo_por_devengar` | `PIM - Devengado` | Saldo presupuestal anual por ejecutar |

## Anomalía de secuencia (`SECUENCIA_INVERTIDA`)

Si cualquiera de `por_certificar`, `certificado_sin_comprometer`, `comprometido_sin_devengar` o `devengado_sin_girar` resulta negativo (por rebajas, anulaciones o devoluciones), **no se recorta a cero**. Se emite la bandera `SECUENCIA_INVERTIDA` y `cuello` se marca `null`.

## Cuello de botella (`cuello`)

Cuando no existe `SECUENCIA_INVERTIDA` y `PIM > 0`, `cuello` identifica la mayor de las tres brechas de ejecución previas al devengado: `por_certificar`, `certificado_sin_comprometer`, `comprometido_sin_devengar` (si las tres son 0, `cuello` es `null`).

## Banderas mecánicas de alertas de inversión (`project alerts`)

Evaluadas sobre proyectos (`ap=Proyecto`, dimensión `31=`) ordenados por `saldo_por_devengar` descendente, tomando como referencia el **avance de inversiones de la propia entidad** (sin umbrales arbitrarios inventados):

- `SIN_CERTIFICAR`: `PIM > 0` y `Certificación == 0`
- `SIN_DEVENGADO`: `PIM > 0` y `Devengado == 0`
- `BAJO_PROMEDIO_ENTIDAD`: `PIM > 0` y `avance_pct < avance_inversiones_entidad` (cuando el avance de la entidad > 0)
- `DEVENGADO_SIN_GIRAR`: `Devengado > 0` y `(Devengado - Girado) / Devengado > 0.30`
- `SECUENCIA_INVERTIDA`: secuencia de fases negativa

Si el operador pasa `--avance-max <pct>` o `--min-pim <soles>`, esos filtros de usuario se declaran explícitamente en `query`.

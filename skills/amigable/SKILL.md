---
name: amigable
description: "Consulta el presupuesto publico del Peru (MEF Consulta Amigable / SIAF, 2016-2026) con integridad numerica al centavo para operarios del Estado y agentes de IA (proyecto no oficial de Crafter Research)."
allowed-tools: Bash(amigable:*)
---

# amigable

Este archivo es un **stub evergreen de descubrimiento**, no el manual completo. La documentación exacta viaja embebida dentro del propio binario para que nunca se desactualice respecto a la versión instalada.

## 1. Verifica la instalación

```bash
amigable --version
```

Si `amigable` no está instalado globalmente, usa `npx -y amigable` o enlaza el build local desde `/Users/raillyhugo/Programming/crafter-research/amigable` (`bun run build && bun link`).

## 2. Carga el manual desde el binario

```bash
amigable skills get core               # comandos, filtros MEF, compare, series, MCP e invariantes
amigable skills get core --full        # incluye ejecucion, trampas, reglas y dimensiones
amigable skills get core --ref trampas # solo un playbook puntual
amigable skills get operario           # flujos diarios OPP / municipalidad / GORE
amigable skills get auditoria          # protocolo OCI (--evidence-dir, SHA-256, exit 5)
amigable skills list                   # lista todos los skills empaquetados
```

No pegues el contenido de esos comandos de vuelta en este `SKILL.md`: mantener una sola fuente de verdad en el binario evita deriva entre el skill y el código.

## 3. Reglas invariables

- **Solo lectura, proyecto no oficial:** nunca modifica el SIAF; cita siempre `provenance.as_of` y `provenance.portal_url`.
- **Introspección viva:** usa `amigable schema` para flags/códigos y `amigable entity search` / `amigable catalog list` para resolver nombres sin llamadas de red.
- **Exit code `5`:** error de integridad (`PARSE_MISMATCH`, `SCHEMA_DRIFT`, `INCOMPLETE_PAGINATION`, `MIXED_CUTOFF`); no reportes cifras si aparece.
- **Feedback:** ante cifras no comparables o defectos de amigable, sigue la sección «Reportar problemas» en `amigable skills get core` (`submit_feedback` en MCP o `amigable feedback --help` en CLI).

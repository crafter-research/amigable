# Contribuir a amigable

Gracias por ayudar. amigable es un proyecto independiente y no oficial de Crafter Research sobre datos públicos del MEF (Consulta Amigable / SIAF e Invierte.pe).

## Requisitos

- [Bun](https://bun.sh) (no npm) y Node 20+.
- Lint y formato con Biome: `bun run lint` (o `bun run lint:fix`).

```bash
bun install
bun run typecheck
bun run lint
bun run test
bun run build
```

Para la web (`apps/web`): `cd apps/web && bun install && bun run build`.

## Cómo contribuir y reportar diferencias en los datos

Antes de reportar que una cifra "no cuadra", verifica que estás comparando lo mismo. La mayoría de diferencias se explican por una de estas causas:

- [ ] **`source`**: `diario` (Navegar_7, corte D-1) y `mensual` (Navegar_6, cierre mensual) dan cifras distintas para el mismo día.
- [ ] **`as_of`**: compara solo respuestas con la misma fecha de corte (`provenance.as_of`).
- [ ] **`scope`**: `todo`, `actividades` o `proyectos` cambian el total.
- [ ] **Pliego vs. sector**: MINSA pliego `011` (`E.11.011`) no es el sector Salud completo; el sector agrupa varios pliegos.
- [ ] **Genérica corriente vs. capital**: `2.4`, `2.5` y `2.0` existen en gasto corriente (`5-2-*`) y de capital (`6-2-*`); usa el código completo.
- [ ] **Año fiscal**: amigable soporta 2016 al año en curso; nunca hay datos de años futuros.

Si después del checklist la diferencia persiste, repórtala con la evidencia mínima reproducible:

```bash
# Vista previa exacta del payload (no envía nada)
amigable feedback "PIM de E.11.011 difiere entre web y MCP con igual as_of" \
  --type data_quality --tool get_overview --impact wrong_data \
  --field as_of=2026-12-08 --context-json '{"entity":"E.11.011","year":2026,"source":"diario"}' \
  --dry-run

# Enviar (sin TTY requiere --yes)
amigable feedback "..." --type data_quality --tool get_overview --yes
```

El reporte nunca incluye datos personales: emails, teléfonos, DNI, URLs no MEF, tokens y rutas locales se redactan. Desactívalo con `AMIGABLE_FEEDBACK=0` o `DO_NOT_TRACK=1`. También puedes abrir un issue en GitHub con el mismo contenido.

## Pull requests

1. Crea una rama desde `main` y mantén el cambio acotado.
2. Agrega o actualiza tests en `packages/*/tests` (fixtures offline, sin red).
3. Corre `bun run typecheck`, `bun run lint`, `bun run test` y `bun run build`.
4. **No cambies `version` en `package.json` ni `AMIGABLE_VERSION`**: los mantenedores hacen el bump al publicar.
5. No incluyas `.env*`, `.vercel` ni lockfiles con registros privados.
6. Describe el problema, el cambio y cómo lo verificaste (comando + salida).

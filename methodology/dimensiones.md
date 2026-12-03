# Dimensiones y Alias de Consulta Amigable (`Navegar_7.aspx`, 2016-2026)

Referencia de las dimensiones soportadas por `amigable` y sus códigos observados en MEF Consulta Amigable.

## Dimensiones (`--by`)

| Nombre (`--by`) | Código MEF | Prerrequisito padre | Notas |
|---|---|---|---|
| `nivel` | `1` | Ninguno | `E` Nacional, `R` Regional, `M` Local |
| `sector` | `2` | `nivel` (`E` o `R`) | 30 sectores en `E`, 2 en `R` (`98`, `99`) |
| `pliego` | `3` | `nivel` + `sector` | Nunca filtrar `3=` sin `1=` y `2=` |
| `ejecutora` | `4` | `nivel` (`E` o `R`) | `SEC_EJEC` es único globalmente |
| `subtipo_local` | `37` | `1=M` | `M` Municipalidades, `N` Mancomunidades |
| `departamento` | `5` | `1=M&37=M` | 25 departamentos municipales |
| `provincia` | `6` | `1=M&37=M&5=` | Código de 2 dígitos (ej. `01`, no `0101`) |
| `municipalidad` | `7` | `1=M&37=M` | 1,892 municipalidades; `SEC_EJEC` único |
| `mancomunidad` | `36` | `1=M&37=N` | 27 mancomunidades municipales |
| `categoria` | `30` | Ninguno | Categoría Presupuestal (91 programas) |
| `proyecto` | `31` | Ninguno (entidad requerida en CLI/MCP) | Producto / Proyecto (CUI); link SSI |
| `actividad_obra` | `32` | `proyecto` (`31=`) | Act. / Acción de Inv. / Obra |
| `funcion` | `8` | Ninguno | 25 funciones |
| `division` | `33` | `funcion` (`8=`) | División Funcional |
| `grupo_funcional` | `34` | `funcion` + `division` | Grupo Funcional |
| `fuente` | `14` | Ninguno | 5 fuentes de financiamiento |
| `rubro` | `15` | Ninguno (o `fuente`) | 9 rubros |
| `tipo_recurso` | `17` | `fuente` + `rubro` | Subcuentas / tipos de recurso |
| `generica` | `24` | Ninguno | 12 genéricas de gasto |
| `subgenerica` | `25` | `generica` (`24=`) | Sub-Genérica |
| `subgenerica_detalle` | `26` | `generica` + `subgenerica` | Detalle Sub-Genérica |
| `especifica` | `27` | `generica..subgenerica_detalle` | Específica |
| `especifica_detalle` | `28` | `generica..especifica` | Detalle Específica |
| `ubicacion` | `21` | Ninguno | Departamento de la meta (26: 24 + Callao + Exterior) |
| `trimestre` | `22` | Ninguno | 4 trimestres (`PIA`/`PIM` = `null`) |
| `mes` | `23` | Ninguno (o `trimestre`) | 12 meses, flujo mensual exacto (`PIA`/`PIM` = `null`) |

## Alias observados de clasificadores

- **Genéricas (`--generica`):** `2.1` -> `5-2-1` (Personal), `2.2` -> `5-2-2` (Pensiones), `2.3` -> `5-2-3` (Bienes y Servicios), `2.6` -> `6-2-6` (Activos No Financieros / Inversión), `2.7` -> `6-2-7` (Activos Financieros), `2.8` -> `7-2-8` (Servicio de la Deuda). Nota: `2.0`, `2.4` y `2.5` existen en gasto corriente (`5-2-*`) y gasto de capital (`6-2-*`); usa el código completo (`5-2-4` o `6-2-4`).
- **Fuentes (`--fuente`):** `RO` -> `1`, `RDR` -> `2`, `ROOC` -> `3`, `DyT` -> `4`, `RD` -> `5`.
- **Rubros (`--rubro`):** `RO` -> `00`, `FONCOMUN` -> `07`, `IMPUESTOS` -> `08`, `RDR` -> `09`, `DyT` -> `13`, `FONCOR` -> `15`, `CANON` -> `18`, `ROOC` -> `19`.

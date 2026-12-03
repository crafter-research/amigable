# Ejecución Presupuestal en el Perú (MEF / SIAF)

Guía metodológica breve para interpretar las cifras de Consulta Amigable (`apps5.mineco.gob.pe`). **amigable es un proyecto independiente y no oficial de Crafter Research.**

## Fases del ciclo del gasto público

1. **PIA (Presupuesto Institucional de Apertura):** presupuesto inicial aprobado por Ley de Presupuesto al inicio del año fiscal. No cambia durante el año.
2. **PIM (Presupuesto Institucional Modificado):** presupuesto actualizado tras transferencias, créditos suplementarios y modificaciones presupuestarias. Es el denominador oficial del avance.
3. **Certificación (CCP):** reserva de crédito presupuestario para iniciar un proceso de gasto. Si `PIM - Certificación` es alto, faltan requerimientos o aprobaciones previas.
4. **Compromiso Anual:** respaldo contractual anual (contrato, orden, planilla). Si `Certificación - Compromiso Anual` es alto, el cuello de botella suele estar en procesos de selección o contratación.
5. **Atención de Compromiso Mensual:** afectación mensual del presupuesto. No implica obligación de pago.
6. **Devengado:** reconocimiento formal de la obligación de pago tras recibir el bien, servicio o valorización de obra. Es el numerador oficial del avance presupuestal: `Avance % = (Devengado / PIM) * 100`.
7. **Girado:** emisión del pago (cheque, carta orden, abono en cuenta). Si `Devengado - Girado` es alto, el cuello de botella está en tesorería.

## Alcance (`ap`)

- **Actividades y Proyectos (`ActProy`):** gasto total (corriente + inversión + deuda).
- **Sólo Actividades (`Actividad`):** operación corriente, planillas, bienes y servicios recurrentes.
- **Sólo Proyectos (`Proyecto`):** proyectos de inversión pública e IOARR identificados por CUI de 7 dígitos (generalmente inician con `2`).

## Actualización y fecha de corte

Consulta Amigable se actualiza diariamente con rezago habitual de 1 día calendario (D-1). Toda cifra debe citar su `as_of` (`Última actualización` del portal) y el enlace reproducible `portal_url`.

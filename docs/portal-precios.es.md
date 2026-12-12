# Portal de partners · Fase 3 · Catálogo y precios

12 de diciembre de 2026 · Trabajo local con datos sintéticos en la rama codex/partner-portal-baseline. La versión pública sigue intacta.

## Regla económica de las ventas del portal

Se calcula un único cargo de agencia por orden. La base es lo que paga el cliente después de descuentos menos la suma de los costos internos por unidad. El importe es el 10 % del margen positivo, redondeado a centavos sobre el total. No se añade al precio del paciente. Un margen nulo genera $0. Una comisión de vendedor nula no exime la venta.

En marca blanca el administrador define el precio al partner y el mínimo al paciente. El partner elige el precio final, respetando ese mínimo. Para proteger el costo de Go Virtual Health, el partner ve una sola línea de agency fee con el 10 % de su margen. El administrador ve el cargo completo. La diferencia de redondeo queda en la parte de Go Virtual Health. El fondo que se reparte con los porcentajes del equipo es el margen del partner menos su participación en el cargo. El modelo porcentual mantiene el porcentaje pactado sobre el margen y no vuelve a descontar el fee del fondo.

| Ejemplo con costo $60 y precio al partner $70 | Paciente | Margen total | Fee total | Fee visible al partner | Fondo de equipo | Neto GVH antes de otros gastos |
|---|---:|---:|---:|---:|---:|---:|
| Precio inicial | $100 | $40 | $4 | $3 | $27 | $9 |
| Aumento de $20 | $120 | $60 | $6 | $5 | $45 | $9 |
| Aumento con descuento de $10 | $110 | $50 | $5 | $4 | $36 | $9 |

En marca blanca se aplican los descuentos autorizados al precio final antes de calcular el margen del partner. Se bloquea el descuento si cruza el mínimo. Esta decisión debe revisarse para promociones que el dueño quiera financiar de otra manera. El importe calculado, una transferencia pendiente y una transferencia confirmada son estados diferentes. Si no hay conexión habilitada se conserva el importe y se señala que hace falta configuración. El sistema no intenta transferir fondos sin un destino válido.

## Operación

- En **Partner pricing** el administrador elige un partner de su empresa. Puede configurar marca, color, etiqueta, idiomas, soporte, catálogo, precio, porcentaje o marca blanca, estados permitidos y descuentos. El catálogo se basa en los productos existentes. No se copian productos. Las preferencias de marca e idioma se guardan para la futura tienda personalizada.
- En **Products** el partner de marca blanca abre el detalle para cambiar el precio al paciente. El servidor determina el partner por la sesión. La revisión del catálogo impide aceptar una cotización obsoleta. En **Sales** se revalidan importes, productos y destino antes de crear la orden. La orden, su registro de condiciones, el uso del cupón y las comisiones se guardan en la misma transacción.
- El administrador puede suspender un catálogo sin modificar órdenes anteriores. Con la función activa, un nuevo partner creado desde el administrador empieza suspendido hasta configurar sus productos. Un partner existente sin configuración o en borrador conserva el catálogo general. Una configuración activada solo pasa a suspendida o activa. Ninguna suspensión cancela por sí sola sesiones de pago ya emitidas.

## Cambios de datos y controles de salida

La [migración aditiva](../prisma/migrations/20261212121000_partner_catalog/migration.sql) añade PartnerSettings, PartnerProduct y PartnerOrderTerms con índices, verificaciones y acceso restringido. La prueba aplica ese SQL a un esquema local previo preparado con Prisma. No demuestra la actualización desde una copia de producción. No aplicar en bloque las migraciones históricas pendientes de RX y afiliados. El indicador PORTAL_PARTNER_CATALOG está apagado por defecto y controla el editor y la selección del menú. La tarifa fija, la reserva de cupones y la protección del costo en las vistas del portal son cambios compartidos.

Antes de publicar se necesita un entorno de prueba independiente, respaldo y ensayo de restauración, revisión de sesiones abiertas y pruebas completas con autenticación, Stripe y Qualiphy de prueba. Siguen vigentes los pendientes de la [fase 2](portal-integridad.es.md). Para retirar un catálogo ya activo hay que pausar las ventas de ese partner y conciliar las órdenes abiertas antes de revertir el código. Apagar el indicador por sí solo devuelve el catálogo general y no es una suspensión. Mantener las tablas y los registros históricos.

Quedan para las siguientes fases el enlace público y QR, la tienda personalizada, las reglas de recompra y autorreferidos, la cancelación y los controles de escala. La creación de un usuario nuevo mediante el proveedor de identidad no se validó de extremo a extremo. Los partners de prueba se crearon localmente. Este trabajo no cambia la tienda RX independiente, Pharmacy ni GPO.

[Extracto de las pruebas locales](portal-precios-pruebas.txt). Para reproducirlas ejecutar `bash scripts/tests/portal-baseline.sh` en una copia limpia sin credenciales y con PostgreSQL 16, las dependencias instaladas y el cliente de Prisma generado.

La compilación local de producción terminó correctamente y pasaron las 122 pruebas automatizadas. En una verificación adicional en Chromium con autenticación y cobro simulados, el administrador habilitó el catálogo y el partner aumentó el precio de $100 a $120. Se comprobó la vista móvil de 390 px, el precio en ventas, un solo cargo visible de $5 en el detalle de la orden del partner, $45 en su reporte de comisiones y $6 en la vista administrativa. Los importes en órdenes, comisiones y pagos se presentan con centavos. No se movió dinero real.

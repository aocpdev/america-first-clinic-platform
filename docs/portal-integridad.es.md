# Portal de partners · Fase 2 · Integridad de operaciones

12 de diciembre de 2026 · Validación local sobre la base de la [auditoría inicial](portal-partners-audit.es.md).

**Estado** — Los siete resultados incorrectos del diagnóstico se corrigieron en las pruebas locales. La publicación sigue pendiente. Esta fase no cambió datos, dominios, credenciales ni servicios en producción. Tampoco añadió partners reales ni migraciones.

## Cambios y resultados

| Área | Comportamiento comprobado con datos ficticios |
|---|---|
| Historial | Al mover un agente de A a B, A conserva la orden. B recibe cero órdenes y cero distribuciones anteriores. Se comprueban empresa y asignación guardada. También se restringe entrar como otro usuario con historial ajeno. |
| Pago | Cuatro avisos simultáneos de la sesión y el mismo pago producen una captura interna. El valor del cliente aumenta una vez. Repetir la captura mantiene el envío y la comisión aprobada. El recibo y la notificación de pago tienen identificadores persistentes distintos. |
| Reportes | Las 502 ventas suman $601. El CSV contiene 502 ventas y su encabezado. El resumen muestra las 12 más recientes. Se recuperan las 503 distribuciones. Las ganancias del panel y del reporte excluyen las rechazadas. |
| Devoluciones | Tres avisos simultáneos del mismo reembolso parcial producen un solo ajuste. La devolución completa registra únicamente la diferencia. Se conservan los pagos ya hechos para revisión y se rechazan las comisiones sin pagar de la orden totalmente reembolsada. |
| Agency fee | Con Stripe simulado, el 10 % de $40 de margen equivale a $4. Tras un fallo y un cambio de tarifa se reutilizan el importe original y la misma clave. Dos reversiones parciales acumulan $4. La prueba usa un porcentaje de ejemplo y respeta la tarifa configurada. |
| Consulta | Se rechazaron avisos sin verificación válida, con otro examen o de otro entorno. Un resultado repetido se procesó una vez y uno tardío conservó el envío. Las invitaciones de prueba requieren una clave distinta. |

También se unificó el reembolso de Stripe desde órdenes y pipeline. Se exige seguimiento para registrar el envío y se excluyen del pago las comisiones sin importe positivo o con devolución pendiente de resolución. Las operaciones simultáneas entre estas pantallas requieren pruebas adicionales.

## Reproducción y límites

Ejecutar `bash scripts/tests/portal-baseline.sh` con la preparación descrita en la fase 1. [Extracto de la ejecución local](portal-integridad-pruebas.txt) con 52 controles y 122 pruebas anteriores aprobadas, sin omisiones. Se usó PostgreSQL temporal con datos sintéticos y proveedores simulados. El esquema local de Prisma no sustituye el ensayo de actualización desde la base desplegada. No se enviaron invitaciones, transferencias ni cargos reales.

Los reportes consultan por lotes y el CSV conserva todas las filas solicitadas. Las listas operativas de ventas y órdenes mantienen límites de presentación. Una devolución parcial conserva el ingreso bruto capturado en reportes hasta conciliar el ajuste. Las comisiones ya desembolsadas requieren decisión administrativa. No se reescribió historial.

## Condiciones previas a la publicación

1. Verificar en un entorno independiente con autenticación de prueba el acceso por rol, los cambios de equipo y los registros antiguos sin asignación. Ensayar la actualización desde una copia saneada del esquema de producción, con respaldo y restauración comprobados.
2. Revisar capturas duplicadas y sesiones antiguas sin los datos de identificación actuales. Probar pagos, reintentos, conciliación de transferencias pendientes y devoluciones simultáneas con envío o pago a vendedores. Verificar que los receptores reconozcan el identificador de entrega. Referencias de Stripe sobre [eventos repetidos](https://docs.stripe.com/webhooks) y [claves de idempotencia](https://docs.stripe.com/api/idempotent_requests).
3. Verificar con Qualiphy que la cuenta de prueba esté aislada y devuelva el identificador del examen y el token de la invitación. La separación de claves por sí sola no confirma un entorno aislado. Las invitaciones anteriores sin token recibirían un rechazo 403. Antes de activar el cambio, completar las pendientes o implementar y probar una transición compatible.
4. Hacer una compra de prueba desde móvil y escritorio, sin mensajes reales. Revisar los saldos antes y después y preparar la reversión con conciliación de pagos en curso. No habilitar módulos externos ni ejecutar las migraciones pendientes de RX o afiliados como parte de esta fase.

**Siguiente fase** — Catálogo, productos y precios configurables por partner desde el administrador del portal, con activación individual, pruebas entre partners ficticios y condiciones históricas por venta. Quedan pendientes los enlaces y QR, el recorrido público de compra y la cancelación con auditoría.

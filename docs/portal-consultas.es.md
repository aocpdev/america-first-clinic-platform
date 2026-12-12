# Fase 6 · Consulta tras el pago de la tienda

La versión local del 12 de diciembre de 2026 utiliza datos sintéticos. No habilita ventas reales. La migración 20261212165408 añade StoreConsultation con lectura exclusiva de servidor. No se migran ventas previas. Con PORTAL_STORE_QUALIPHY vacío se conserva la ruta anterior.

## Recorrido

Una nueva compra de tienda habilitada reserva una consulta. La página de retorno de Stripe consulta el pago registrado y conserva el idioma. La captura de prueba validada por el servidor inicia la invitación independientemente del reparto. El cliente debe verificar su cuenta y pertenecer al pedido y a la marca para abrir la consulta desde Mis pedidos. La consulta se abre fuera del portal y solo se admite el origen de reuniones configurado en el código. La entrevista clínica corresponde al proveedor.

Cada invitación usa una URL de retorno con un secreto aleatorio y una referencia al examen. Se persiste el hash del secreto. El servidor verifica el examen y contrasta los identificadores adicionales cuando llegan. No almacena el cuerpo médico del aviso. Mantener la URL y el enlace de reunión fuera de registros, herramientas de analítica y enlaces de soporte.

- La revisión clínica y la aprobación actualizan la etapa de la orden. El estado del cliente solo sigue la última compra.
- La confirmación de farmacia y el rastreo esperan la aprobación. El rastreo manual tiene prioridad. El equipo confirma la salida del paquete y conserva los controles de comisiones.
- Una denegación o resultado no aplicable retiene la orden y rechaza comisiones pendientes. El administrador revisa y tramita el reembolso completo con el proceso existente. Un aviso clínico por sí solo no mueve fondos. Tras un reembolso el equipo debe confirmar la detención externa con farmacia y Qualiphy.
- Una ausencia requiere reprogramación. Si el envío de la invitación es incierto, revisar con Qualiphy antes de reintentar. Una reserva interrumpida durante más de dos minutos pasa a revisión al reprocesar el pago. No se repite el envío automáticamente. Supervisar también pedidos pagados en espera sin reintento.

## Validación y pendientes

Con la cuenta y la tienda habilitadas, demo exige una base temporal local y no contacta proveedores. Ejecutar `bash scripts/tests/portal-baseline.sh` en una copia limpia. Incluye una prueba sin red de la ruta test con el transporte simulado. El navegador usa una cuenta y códigos ficticios separados.

El modo test exige una vista previa de Vercel, clave de pruebas independiente, cuenta de cliente y checkout de prueba. Conservar una base de pruebas y autenticación separadas. El examen de prueba es 5359 y ambos estados usan TE según la [guía de Qualiphy](https://api-docs.qualiphy.me/). Se aplica la restricción de examen a todas las invitaciones de prueba. Usar exclusivamente datos ficticios también en la ruta manual.

Antes de abrir al público faltan la validación externa en cuentas aisladas de Stripe y Qualiphy, confirmar la entrega de eventos y la recuperación de avisos tempranos, validar certificados y redacción de secretos, definir el examen por producto y los carritos con varios exámenes, recopilar los datos mínimos de identidad y ubicación y revisar permisos, retención y reembolsos. No existe modo real habilitable por variable en esta fase.

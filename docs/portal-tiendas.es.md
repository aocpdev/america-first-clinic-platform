# Fase 4 · Tiendas de marca blanca dentro del portal

12 de diciembre de 2026. Implementación local en una copia independiente, sin cambios en producción. Las ventas manuales del portal continúan usando su flujo actual. La tienda externa RX, GPO y Pharmacy están fuera del cambio.

## Enlaces y catálogo

Cada catálogo activo tiene una dirección de marca en `/store/<slug>`. El administrador configura el nombre, color, idiomas, contacto, destinos, precios y productos desde Partner pricing. La marca se presenta con un símbolo de hoja compartido. El catálogo usa las fotos del producto cuando están configuradas y fotos de categoría del sitio en caso contrario. Los nombres, categorías y descripciones mantienen el idioma del catálogo.

Los agentes encuentran su enlace en Referrals. Partners, managers y líderes lo encuentran en Products. El enlace personal `/c/gv_<código aleatorio>` y los archivos SVG y PNG del QR apuntan a la misma tienda. La nueva tabla PortalStoreLink reserva el código por usuario. No contiene nombre del paciente ni del producto. El servidor también resuelve el slug y código del consultor y los alias antiguos de ReferralLink sin seguir destinos externos. La página de demostración con código fijo se retiró. Un enlace no válido, un catálogo sin activar o un perfil suspendido no muestra datos de la cuenta.

El identificador personal se mantiene al cambiar el nombre. El slug de la marca es editable, por lo que para material impreso debe usarse el enlace personal permanente. Antes de migrar, cotejar los enlaces impresos antiguos con cuentas eliminadas, ascensos y colisiones. Eliminar un perfil antiguo puede borrar sus alias con las acciones actuales del administrador. Falta completar la conservación de esos alias antes de publicar.

## Compra y atribución

El carrito funciona en inglés y español. Se guarda por pestaña y por enlace. La revisión valida de nuevo catálogo, revisión de precios, estado de envío, cantidades, cupón y total. No se cobra envío ni impuestos adicionales. En la vista previa sin conexión de pago se puede revisar el total y la pantalla de entrega, con los campos personales y el pago bloqueados.

El enlace determina la atribución en el servidor. Para clientes verificados, la primera orden capturada prevalece sobre el enlace de entrada dentro de la misma marca. Diferencias de partner, identidad no verificada, jerarquía inválida o vendedor inactivo bloquean la reserva. La [fase 5](portal-cuentas.es.md) incorpora acceso para clientes vinculados y activación de la primera compra de invitados verificados. Un correo por sí solo no otorga acceso al historial.

El portal crea la orden, registra el origen y vendedor, congela precios y reparto, y reserva el descuento dentro de una transacción antes de iniciar Stripe. El cliente no elige la comisión. La solicitud de checkout tiene un identificador único por empresa. Si se repite con los mismos datos e identidad, se reutiliza la orden pendiente. La confirmación depende de una captura registrada y de la sesión asociada. El retorno del navegador por sí solo no marca la venta pagada.

## Pruebas y publicación

Ejecutar `bash scripts/tests/portal-baseline.sh` sin credenciales en una copia local con PostgreSQL 16 y Prisma generado. Las pruebas aplican las dos migraciones aditivas a un esquema temporal. La prueba de tienda usa el SDK de Stripe con transporte simulado y eventos firmados localmente, sin llamadas a Stripe. El ejemplo de $120 menos $10 de descuento y $60 de costo genera $5 de agency fee, $36 para el equipo y $9 para GVH. Avisos simultáneos producen una captura y una sola clave de transferencia. Dos avisos de devolución completa producen una reversión. Se prueba la recompra desde la URL general con vendedor original. [Resultados locales](portal-tiendas-pruebas.txt).

La vista pública requiere PORTAL_PARTNER_CATALOG y PORTAL_STOREFRONTS, apagados por defecto. PORTAL_STORE_TEST_CHECKOUT solo permite el checkout de prueba con Stripe en modo test, configuración de webhook y destino de agencia habilitado. Está bloqueado en Vercel Production y con Stripe live. No activar estas funciones sobre la base pública. Desactivar la tienda detiene nuevas compras y no detiene la conciliación de eventos ya recibidos.

## Pendientes antes de cobrar

- **Stripe Sandbox aplazado por el usuario.** Validar en una cuenta aislada el destino Connect, el pago con tarjeta, el cargo original, el abono de la agencia, la firma del webhook, reintentos y reversiones. Confirmar importes con saldos de prueba. La simulación no demuestra recepción en Stripe.
- Completar la recuperación de cuentas y de checkout abandonado o interrumpido. Revisar sesiones abiertas y reservas de cupón, evitar duplicados entre pestañas, añadir controles de abuso, conciliación y revisión de autorreferidos.
- Completar el inicio de consulta y los estados de Qualiphy con datos sintéticos, cancelación y reembolso auditables, aprobación tras envío y seguimiento. Revisar los textos, traducciones y condiciones de la marca antes de su uso público.
- Ensayar migración, respaldo y restauración en un entorno independiente. Revisar la carga del índice parcial sobre Order y desplegar en etapas. La publicación de pagos reales requiere una fase separada. Conservar tablas y registros si se revierte la interfaz.

La [fase de marca y dominios](portal-marca.es.md) traslada las nuevas direcciones públicas a RX o al subdominio verificado del partner. El portal sigue administrando los datos.

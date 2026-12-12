# Fase 5 · Mis pedidos en las tiendas de marca blanca

12 de diciembre de 2026. Cambios locales con datos sintéticos. El portal conserva sus tablas de clientes, usuarios y pedidos. Esta fase no modifica el esquema ni activa pagos.

## Recorrido

En el enlace del vendedor o de marca, el icono de cuenta abre «Mis pedidos». La ruta mantiene el código del referido y el idioma. El acceso del carrito regresa a los productos seleccionados en la misma pestaña. El cliente vuelve a revisar estado de entrega, cupón y total. El servidor exige que el correo coincida con la identidad verificada.

La cuenta muestra seis pedidos por página, con los más recientes primero. Incluye pedidos del portal de la misma empresa, cliente y partner, excepto borradores. Presenta el estado registrado en el portal, productos, cantidades e importes de la orden. El nombre del producto proviene del catálogo actual. Solo se ofrece rastreo externo para transportistas reconocidos cuando hay un código. No se interpreta «completado» como confirmación de entrega.

## Acceso

- PORTAL_STORE_ACCOUNTS está apagado por defecto. Requiere PORTAL_PARTNER_CATALOG y PORTAL_STOREFRONTS. No depende de la tienda RX.
- La sesión del comprador utiliza una cookie de servidor distinta a la del equipo. Cada consulta vuelve a verificar la identidad, su relación con el perfil y la marca. El enlace por sí solo no da acceso. Se excluyen comisiones, notas clínicas, documentos y datos internos.
- El acceso de un cliente existente requiere un usuario de cliente activo vinculado. Se solicita un código de un solo uso. Los correos no elegibles reciben la misma respuesta en pantalla.
- Para la primera compra como invitado, se exige un único pedido de tienda con pago capturado, correo verificado, la prueba aleatoria de ese navegador y una antigüedad máxima de 24 horas desde la creación de la orden. Solo se guarda un resumen criptográfico de la prueba en la orden. Se registra el vínculo en la auditoría. No se asignan clientes históricos por coincidencia de correo.
- Si no se conserva el navegador, se agota el plazo o hay registros históricos sin vincular, queda pendiente la recuperación asistida con validación de identidad. La ventana de 24 horas es una decisión provisional para evaluar en pruebas.

## Validación y pendientes

Ejecutar bash scripts/tests/portal-baseline.sh en el entorno local aislado. El archivo scripts/tests/portal-store.ts cubre activación, usuario equivocado, correo sin confirmar, cuenta inactiva, pago pendiente, vencimiento, partner distinto, acceso a pedidos ajenos, rastreo, recompra y reembolso simulado.

Antes de publicar, probar la entrega y los códigos en un proyecto de autenticación aislado. Revisar las plantillas de alta y acceso con código numérico, los límites por origen y correo, el vencimiento y la renovación de sesión y la recuperación entre dispositivos. No cambiar las plantillas compartidas de producción sin validar el resto del portal. La vista previa utiliza un simulador local para los códigos. Quedan pendientes la integración de la consulta posterior al pago y la validación de la transferencia de la agencia en Stripe.

La [fase 6](portal-consultas.es.md) añade el acceso a la consulta desde el pedido pagado de la tienda.

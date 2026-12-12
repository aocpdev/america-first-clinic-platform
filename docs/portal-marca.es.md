# Fase 7 · Marca y dominios de la tienda

Implementación local del 12 de diciembre de 2026. Los cambios no se han desplegado. El sitio RX externo conserva sus páginas. El portal mantiene los registros de productos, precios, referidos, pedidos, consultas y pagos.

## Direcciones después de la activación

| Destino | Dirección |
| --- | --- |
| Panel del partner | `https://portal.govirtualhealth.com/partner/branding` |
| Catálogo por marca | `https://rx.govirtualhealth.com/store/<marca>` |
| Vendedor y QR | `https://rx.govirtualhealth.com/c/<código>` |
| Marca con dominio verificado | `https://shop.sumarca.com/` y `/c/<código>` |
| Pedidos y consulta | En la misma tienda con `?lang=es&account=1` |

Los enlaces personales mantienen su identificador. Los enlaces antiguos del portal dirigen al mismo camino en RX. La cuenta y el retorno desde Stripe conservan el origen por el que el cliente entró, incluso si ya existe un dominio personalizado. Las cookies de cuenta e invitado pertenecen a ese origen. Al cambiar de dominio hay que verificar la cuenta de nuevo. No imprimir un QR de un dominio que vaya a retirarse.

## Personalización

El partner activo con catálogo WHITE_LABEL usa Branding en el menú. Appearance permite elegir un logo PNG, JPG o WebP de hasta 750 KB y dos colores con contraste suficiente. Los archivos se decodifican, redimensionan y convierten a WebP. El logo sustituye a la marca del encabezado. El nombre sigue disponible como texto alternativo. Los cambios se aplican a tienda, cuenta y navegación del partner. El nombre comercial, los productos y los precios se administran por separado.

Domain permite un subdominio por partner. No se admiten dominios raíz, comodines ni direcciones de Go Virtual Health. Primero se comprueba un TXT aleatorio en `_gvh.<subdominio>`. Después se solicita la asociación al proyecto. Si Vercel requiere otro TXT se presenta el desafío. Se usa el CNAME devuelto para ese proyecto. La conexión requiere la combinación de titularidad, asociación al proyecto y configuración DNS correcta. Verify DNS permite volver a comprobar estos pasos. Una consulta DNS sin respuesta puede desactivar el enlace personalizado hasta la próxima verificación. El enlace RX continúa disponible. Desconectar una marca elimina la asignación al proyecto, y el titular retira sus registros DNS.

## Activación pendiente

1. Mantener el sitio existente de RX y reservar las rutas de tienda. Ensayar en un proyecto aislado la entrada de RX y la convivencia de los recursos, acciones de servidor, políticas, sesión, encabezados y retorno de pago. No basta con redirigir al portal. Si RX se sirve desde otro proyecto, integrar las rutas en la aplicación pública o usar un enrutador que preserve el host original y separe los recursos de cada aplicación. No mover el dominio sin verificar el resto de sus páginas y enlaces.
2. Aplicar la migración 20261212171051 tras las de tiendas y consultas. Activar PORTAL_STORE_BRANDING junto con PORTAL_STOREFRONTS y PORTAL_PARTNER_CATALOG cuando las rutas estén listas. Configurar las cuentas por separado. El checkout y la consulta reales permanecen bloqueados.
3. Configurar únicamente en servidor STORE_DOMAINS_TOKEN, STORE_DOMAINS_TEAM_ID y STORE_DOMAINS_PROJECT_ID con el proyecto que sirve las tiendas. El adaptador exige que el proyecto coincida con VERCEL_PROJECT_ID en su despliegue de producción. Para validar en infraestructura aislada usar un proyecto de prueba independiente con sus propios dominios de ensayo. La demostración local guarda solicitudes y muestra el TXT, sin consultar DNS ni registrar dominios externos.
4. Probar un subdominio de ensayo y comprobar el certificado HTTPS antes de distribuir enlaces. Verificar además acceso cruzado entre partners, DNS retirado y reintentos al desconectar. El estado conectado comprueba la asociación y el DNS. Faltan la confirmación automática del certificado y la revisión periódica de propiedad. Si una operación externa termina con resultado incierto, conciliar la asignación en Vercel y en StoreBrand antes de reintentar.
5. Para revertir, retirar primero las asignaciones externas tras restablecer los enlaces de RX. Conservar la tabla, los códigos y el historial. No deshabilitar la separación de dominios mientras existan dominios de terceros conectados.

Pruebas reproducibles con `bash scripts/tests/portal-baseline.sh`. El proveedor de dominio se simula en scripts/tests/portal-branding.ts y el transporte de pagos se simula en scripts/tests/portal-store.ts. Consultar [dominios personalizados de Vercel](https://vercel.com/docs/platforms/multi-tenant-platforms/configuring-domains) y [configuración DNS del proyecto](https://vercel.com/docs/rest-api/domains/get-a-domain-s-configuration).

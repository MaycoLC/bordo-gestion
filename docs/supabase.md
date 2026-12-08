# Supabase: base de datos, autenticación, storage y funciones

Todo lo que protege los datos vive en PostgreSQL: RLS en todas las tablas, funciones RPC transaccionales y privilegios mínimos por rol. El frontend es solo una vista sobre eso: si alguien se saltea la interfaz y llama a la API directamente, la base aplica las mismas reglas.

El proyecto usa Supabase con PostgreSQL 17 en la región de São Paulo, la más cercana para usuarios en Argentina. Elegir otra región implicaría una transferencia internacional de datos que tendría que constar en la política de privacidad (ver [privacidad.md](privacidad.md)).

## Migraciones

El esquema completo está en 22 migraciones SQL, en `supabase/migrations/`. Se aplican en orden y nunca se editan una vez aplicadas: cada cambio posterior es una migración nueva.

| Migración | Contenido |
|---|---|
| 0100 base | Esquemas `public` y `private`, extensión `pg_trgm` (búsqueda), `private.fail()`, utilidades y triggers comunes |
| 0200 tenancy_rbac | Organizaciones, perfiles, catálogo de permisos, roles por organización, miembros, sucursales, depósitos, ubicaciones; funciones `has_permission`, `is_member` y acceso por sucursal |
| 0300 audit_notifications | Auditoría inmutable, notificaciones con destinatario o permiso, numeración correlativa de documentos por organización (segura ante concurrencia) |
| 0400 catalog | Categorías jerárquicas, marcas, unidades, productos y variantes con SKU y código de barras únicos por organización, imagen |
| 0500 inventory | Saldos con costo promedio ponderado, movimientos inmutables con idempotencia, transferencias entre depósitos, inventarios físicos, lotes y vencimientos |
| 0600 purchasing | Proveedores, productos por proveedor, órdenes de compra con aprobación, recepciones parciales |
| 0700 sales_crm | Clientes, contactos, interacciones, presupuestos y pedidos internos, reservas, entregas, devoluciones |
| 0800 finance | Categorías y movimientos de caja internos; cobros y pagos vinculados a documentos |
| 0900 onboarding_members | Alta de organización, perfil, miembros, invitaciones con token de un solo uso (se guarda solo su hash SHA-256) |
| 1000 privacy | Aceptación de políticas, solicitudes de derechos (Ley 25.326) con plazos, exportación de datos propios, anonimización de clientes |
| 1100 reports | Panel, reportes y búsqueda global. `SECURITY INVOKER`: el RLS de quien consulta filtra los datos |
| 1200 storage_grants | Buckets privados con políticas por permiso; recorte de privilegios de `anon` y `authenticated`; permisos por columna |
| 1300 demo_data | Organización de demostración (`is_demo = true`) con datos ficticios; alta y baja a pedido |
| 1400 realtime | Publicación de `notifications` para la campana en vivo (Realtime respeta RLS) |
| 1500 warehouse_guards | Impide dar de baja depósitos o sucursales con stock o documentos abiertos |
| 1600 document_save | `save_purchase_order` y `save_sales_order`: cabecera y renglones en una transacción |
| 1700 profitability_references | Rentabilidad sin doble conteo de cobros y pagos vinculados |
| 1800 ship_idempotency | Reintentar una entrega no vuelve a descontar ni a liberar reservas |
| 1900 role_management | `save_role` y `delete_role`; nadie otorga, asigna ni edita permisos que no tiene |
| 2000 privacy_request_guards | Plazos legales de solicitudes no editables; fecha de recepción no futura |
| 2100 server_support | Marca de envío de invitaciones por email; `purge_demo_organization` solo para `service_role` |
| 2200 function_privileges | Funciones nuevas cerradas por defecto; lista blanca de funciones privadas |

Las migraciones de la 1500 en adelante surgieron de revisiones y pruebas posteriores al primer esquema: cada una corrige o endurece algo que apareció al usar la aplicación (ver [historia.md](historia.md)).

Los tipos de TypeScript de la base se generan a partir de las migraciones aplicadas en PGlite, sin necesidad de credenciales ni de la CLI de Supabase.

Los avisos de lotes por vencer los genera `refresh_expiry_alerts`, que es idempotente por lote. Hoy se invoca desde el panel, y está preparada para programarse con `pg_cron`.

## Tablas y relaciones

Todas las tablas de negocio tienen `organization_id` y claves foráneas compuestas `(organization_id, id)` hacia sus padres. Borrar una organización borra todo en cascada, y eso solo está permitido para las organizaciones de demostración.

```
platform_admins (superadministradores de la plataforma, sin acceso a datos de negocio)

organizations ─┬─ organization_settings (1:1)
               ├─ roles ── role_permissions ── permissions (catálogo global)
               ├─ organization_members ── member_branches ── branches
               │        └─ auth.users / user_profiles
               ├─ invitations
               ├─ branches ── warehouses ── warehouse_locations
               ├─ product_categories (árbol) · brands · units_of_measure
               ├─ products ── product_variants
               ├─ inventory_balances (variante × depósito)
               │        └─ inventory_movements (inmutable; referencia al documento de origen)
               ├─ stock_transfers ── stock_transfer_items
               ├─ stock_counts ── stock_count_items
               ├─ suppliers ── supplier_products
               ├─ purchase_orders ── purchase_order_items
               │        └─ purchase_receipts ── purchase_receipt_items
               ├─ customers ─┬─ customer_contacts
               │             └─ customer_interactions
               ├─ sales_orders ── sales_order_items
               │        └─ sales_returns ── sales_return_items
               ├─ finance_categories ── finance_transactions (opcionalmente ligada a un pedido u orden)
               ├─ notifications ── notification_reads (por usuario)
               ├─ audit_logs · document_sequences
               └─ data_subject_requests · policy_acceptances (por usuario)
```

## Modelo de seguridad en la base

- **RLS en todas las tablas de `public`**, verificado por una prueba. Las políticas consultan `private.has_permission(org, 'clave')`, `private.is_member(org)` y `private.can_access_warehouse(id)`.
- **Claves foráneas compuestas `(organization_id, id)`**: PostgreSQL impide enlazar un registro de otra organización aunque se conozca su UUID.
- **Escrituras críticas solo por RPC.** El rol `authenticated` no tiene `INSERT`, `UPDATE` ni `DELETE` sobre saldos, movimientos, transferencias, recepciones, devoluciones, miembros, invitaciones, auditoría, notificaciones, roles ni permisos de rol. Un trigger rechaza cambios de saldo hechos fuera de `private.post_movement()`, incluso con la clave de servicio.
- **Permisos por columna** donde se edita directamente:
  - `organizations`: nombre, datos legales, logo, moneda, zona horaria e idioma.
  - `organization_settings`: opciones de negocio.
  - `stock_count_items`: solo `counted_qty`.
  - Solicitudes de derechos: sin plazos ni fecha de recepción.
- **Funciones `SECURITY DEFINER`** con `search_path = ''` y nombres calificados, verificado por una prueba. Validan el permiso con `private.require_permission()` antes de tocar datos.
- **Errores de negocio** con `private.fail(código, mensaje)`, que devuelve SQLSTATE `P0001`. El frontend muestra el mensaje y nunca detalles internos.
- **Esquema `private` no expuesto** por la API. `anon` no tiene `USAGE` sobre él, y `authenticated` solo ejecuta la lista blanca de funciones que usan las políticas.
- **Funciones nuevas cerradas por defecto** (migración 2200): se revoca `EXECUTE` a `PUBLIC` para toda función futura. Así, si más adelante se habilita una extensión, sus funciones no quedan abiertas a cualquiera.
- **Sin escalada de privilegios** (migración 1900):
  - nadie puede otorgar a un rol un permiso que no tiene;
  - nadie puede asignar un rol que lo supera;
  - nadie puede editar a un miembro cuyo rol lo supera;
  - el rol Administrador es fijo.

### Límite de filas de la API

PostgREST corta cada respuesta en `max_rows`, 1000 filas en Supabase, **sin avisar**.

- Las tablas de la app paginan.
- Las exportaciones CSV y los reportes grandes piden por páginas con orden estable, hasta 20 000 filas (`src/lib/fetch-all.ts`).
- Si hay más filas, la interfaz lo dice y pide acotar los filtros en lugar de entregar un archivo incompleto.

## Autenticación

La configuración de Auth está declarada en `supabase/config.toml`, y en staging se replicó en el panel:

| Ajuste | Elección |
|---|---|
| Confirmación de email | Activada |
| Cambio de email | Doble confirmación, en la dirección vieja y en la nueva |
| Cambio de contraseña | Requiere una sesión reciente |
| Contraseña | Mínimo 10 caracteres, con letras y dígitos. El panel exige lo mismo que valida la app |
| Rotación de refresh token | Activada |
| Inicio de sesión anónimo | Desactivado |
| Redirecciones permitidas | Solo las del dominio de la app: `/ingresar`, `/restablecer` y `/mi-cuenta` |
| MFA (TOTP) | Habilitado en el proyecto. La pantalla para activarlo todavía no está en la app (ver el [README](../README.md#estado)) |
| Envío de correos | El servicio incluido en Supabase, con su límite bajo de mensajes por hora. Para producción corresponde un SMTP propio |

## Storage

Tres buckets **privados**, creados por la migración 1200. Las rutas empiezan con el `organization_id` y las políticas de `storage.objects` exigen permiso sobre esa organización:

| Bucket | Ruta | Lectura | Escritura | Tipos y tamaño |
|---|---|---|---|---|
| `product-images` | `{org}/{producto}/{archivo}` | `products.read` | `products.write` | JPG, PNG, WebP; 5 MB |
| `org-assets` | `{org}/logo/{archivo}` | cualquier miembro | `settings.manage` | JPG, PNG, WebP; 2 MB |
| `documents` | `{org}/{purchases\|sales\|crm\|finance}/{id}/{archivo}` | `*.read` del módulo | `*.write` del módulo | PDF, JPG, PNG, WebP; 10 MB |

SVG quedó excluido porque puede contener scripts. La app muestra los archivos con URLs firmadas de corta duración.

## Edge Function de invitaciones

La función `send-invitation` envía por email el enlace de una invitación ya creada, usando [Resend](https://resend.com) como proveedor. Es opcional: sin ella, las invitaciones funcionan igual con un enlace que se copia y se comparte por otro canal. En staging no está desplegada, porque requiere una cuenta del proveedor y un dominio verificado. El código está completo y la interfaz detecta si el envío por correo está habilitado.

Garantías de la función:

- Exige JWT y verifica, con el cliente del usuario y su RLS, que pueda ver la invitación (`users.manage`).
- Compara el token contra el hash guardado en tiempo constante. Rechaza invitaciones vencidas, aceptadas o creadas hace más de 30 minutos.
- Reclama el envío de forma atómica (`email_sent_at`), así una invitación no sirve para mandar correos repetidos. Si el proveedor falla, libera el reclamo.
- CORS solo para el dominio de la app. Nunca registra emails ni tokens en los logs.
- Si le faltan secretos responde 503, y la interfaz lo informa en lugar de simular un envío.

Es el único componente desplegado que usa la clave de servicio, y la recibe como secreto del entorno de Supabase.

## Datos de demostración

Los datos de demostración siempre están separados de los reales por `organizations.is_demo = true`. Hay dos formas de crearlos:

1. **Desde la app**: Configuración → Datos de demostración. Crea una organización con datos ficticios y, para borrarla, pide escribir el nombre de la organización.
2. **Con scripts locales**, pensados para desarrollo y staging:
   - Crean siete usuarios `demo.<rol>@example.com`, uno por rol, marcados en `app_metadata`.
   - Crean una organización demo y aceptan las invitaciones correspondientes.
   - Las contraseñas aleatorias se guardan en un archivo local excluido del repositorio, nunca en pantalla.
   - La baja muestra primero qué borraría. Después elimina archivos, organizaciones demo (con una función que rechaza organizaciones reales) y los usuarios demo que no pertenezcan a otra organización.

## Verificación en staging

- Las 22 migraciones se aplicaron sobre un proyecto vacío.
- La firma del esquema en staging resultó idéntica a la que arma PGlite en las pruebas: funciones, permisos de funciones, tablas y columnas, restricciones, índices, políticas RLS, triggers, permisos por columna y catálogos de permisos y roles.
- Se confirmaron tres buckets privados, la tabla `notifications` publicada en Realtime y ninguna tabla de `public` sin RLS.

El asesor de Supabase marcó tres grupos de avisos, y todos se revisaron:

- **Funciones `SECURITY DEFINER` ejecutables por usuarios autenticados (34) y una por `anon`.**
  - Es el diseño: son las RPC de la app y cada una valida el permiso por dentro.
  - La única abierta a `anon` es la vista previa de una invitación, que exige el token exacto y devuelve el email enmascarado.
- **Claves foráneas sin índice propio (76) e índices sin uso (41).**
  - Son informativos. Los índices figuran "sin uso" porque la base estaba vacía.
  - Las claves foráneas se revisarán cuando haya volumen real.
- **Dos políticas permisivas sobre la misma tabla** (`data_subject_requests`, para el propio usuario y para quien gestiona solicitudes).
  - Son correctas.
  - Unirlas en una sola política por acción ahorraría una evaluación por fila.

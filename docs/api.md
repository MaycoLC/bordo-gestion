# API

No hay un servidor de API propio. La API es **PostgREST de Supabase** (`/rest/v1`) sobre el esquema `public`, protegida por RLS, más funciones RPC transaccionales. La app no tiene caminos privilegiados: lo que un usuario no puede ver o hacer en la interfaz, tampoco lo puede hacer llamando a la API directamente.

## Autenticación

Cada pedido lleva dos datos:

- la clave pública del proyecto, que identifica al proyecto pero no da acceso a nada;
- el JWT del usuario, que entrega Supabase Auth al iniciar sesión. Dura una hora y se renueva con el refresh token.

Sin un usuario autenticado, la API no devuelve datos de negocio, porque el rol `anon` no tiene privilegios sobre las tablas.

El diseño contempla integraciones externas con un usuario técnico, invitado a la organización con un rol que tenga solo los permisos necesarios. La clave de servicio no sirve para eso, porque ignora RLS. Por eso solo la usan la Edge Function de invitaciones y los scripts locales de demostración.

## Errores

| Situación | Respuesta |
|---|---|
| Regla de negocio (stock insuficiente, estado inválido, sin permiso en una RPC) | HTTP 400, `code: "P0001"`, `message` legible en español, `hint` con el código estable (`insufficient_stock`, `forbidden`, `cannot_grant`, …) |
| RLS rechaza una escritura | HTTP 403, `code: "42501"` |
| Fila no visible por RLS | Lista vacía o 0 filas afectadas (no se distingue de "no existe") |
| Violación de unicidad (SKU repetido) | HTTP 409, `code: "23505"` |
| Token vencido o ausente | HTTP 401 |

El código estable va en `hint` para que el cliente no dependa del texto de `message`. La app lo traduce a mensajes de interfaz en `src/lib/errors.ts`.

## Lectura y escritura directa de tablas

Las tablas de catálogo y datos maestros se leen y escriben con PostgREST, filtradas por RLS:

| Tabla | Leer | Escribir |
|---|---|---|
| `products`, `product_variants`, `product_categories`, `brands`, `units_of_measure` | `products.read` | `products.write` (borrado lógico con `products.delete`) |
| `inventory_balances`, `inventory_movements`, `stock_transfers`, `stock_counts` | `inventory.read` + depósito asignado | **Solo por RPC** |
| `warehouses`, `branches`, `warehouse_locations` | miembros | `warehouses.manage` |
| `suppliers`, `supplier_products` | `suppliers.read` | `suppliers.write` |
| `purchase_orders`, `purchase_order_items` | `purchases.read` | `save_purchase_order` / `set_purchase_order_status` |
| `customers`, `customer_contacts`, `customer_interactions` | `customers.read` | `customers.write` |
| `sales_orders`, `sales_order_items` | `sales.read` | `save_sales_order` y RPC de estado |
| `finance_transactions`, `finance_categories` | `finance.read` | `finance.write` |
| `notifications` | destinatario o permiso de la audiencia | marcar leída (`notification_reads`) |
| `audit_logs` | `audit.read` | nadie (lo escriben triggers) |
| `organizations` | miembros | columnas permitidas, `settings.manage` |
| `organization_settings` | miembros | columnas permitidas, `settings.manage` |

La app filtra siempre por `organization_id`. RLS ya impide ver otras organizaciones, pero el filtro evita traer datos de todas las organizaciones a las que pertenece el usuario.

**Límite de filas**: cada respuesta trae como máximo `max_rows` (1000). La app pagina con un orden estable.

## Funciones RPC

Se invocan con `POST /rest/v1/rpc/<nombre>` y los parámetros en JSON. Las marcadas **D** son `SECURITY DEFINER` y validan el permiso por dentro. Las demás corren con los permisos del usuario, a través de RLS.

Todas las operaciones que mueven stock reciben `p_idempotency_key`. Un reintento con la misma clave, por ejemplo tras un corte de red, no duplica el efecto.

### Organización, sesión y miembros

| Función | Permiso | Descripción |
|---|---|---|
| `create_organization(p_name, p_legal_name?, p_tax_id?, p_currency='ARS', p_timezone='America/Argentina/Buenos_Aires', p_is_demo=false)` **D** | cualquier usuario | Crea la organización con roles, sucursal y depósito iniciales; el creador queda como Administrador |
| `get_my_organizations()` **D** | — | Organizaciones activas del usuario con su rol |
| `get_my_permissions(p_organization_id)` **D** | miembro | Claves de permiso efectivas |
| `get_my_profile()` **D** | — | Perfil propio |
| `touch_last_access(p_organization_id)` **D** | miembro | Registra el último acceso |
| `get_organization_members(p_organization_id)` **D** | `users.read` | Miembros con email, rol, estado y sucursales |
| `update_member(p_member_id, p_role_id, p_status, p_all_branches, p_branch_ids='{}', p_job_title?)` **D** | `users.manage` | No permite asignar un rol que supere al propio ni modificarse a uno mismo el rol o el estado |
| `create_invitation(p_organization_id, p_email, p_role_id, p_all_branches=true, p_branch_ids='{}')` **D** | `users.manage` | Devuelve `{invitation_id, token, expires_at}`. El token solo se devuelve aquí; se guarda su hash |
| `revoke_invitation(p_invitation_id)` **D** | `users.manage` | Revoca una invitación pendiente |
| `get_invitation_preview(p_token)` **D** | anónimo | Organización, rol y pista del email de la invitación |
| `accept_invitation(p_token)` **D** | el usuario invitado | Une al usuario a la organización (el email debe coincidir) |
| `save_role(p_organization_id, p_name, p_description, p_permissions text[], p_role_id?)` **D** | `users.manage` | Crea o edita un rol. Rechaza permisos que el usuario no tiene (`cannot_grant`) |
| `delete_role(p_role_id)` **D** | `users.manage` | Rechaza roles del sistema y roles en uso |
| `platform_set_organization_status(p_organization_id, p_status)` **D** | superadministrador de plataforma | Suspende o reactiva una organización (sin acceso a sus datos) |

### Inventario

| Función | Permiso | Descripción |
|---|---|---|
| `register_stock_movement(p_organization_id, p_variant_id, p_warehouse_id, p_movement_type, p_quantity, p_idempotency_key, p_unit_cost?, p_location_id?, p_lot_code?, p_expires_at?, p_reason?, p_occurred_at?)` **D** | `inventory.move`; ajustes `inventory.adjust` | Entrada, salida o ajuste. Bloquea el saldo, valida stock y registra el movimiento inmutable |
| `create_stock_transfer(p_organization_id, p_from_warehouse_id, p_to_warehouse_id, p_items, p_idempotency_key, p_notes?)` **D** | `inventory.transfer` | `p_items`: `[{"variant_id", "quantity"}]`. Compromete stock en origen |
| `dispatch_stock_transfer(p_transfer_id)` **D** | `inventory.transfer` | Descuenta del origen y deja en tránsito |
| `receive_stock_transfer(p_transfer_id, p_items?)` **D** | `inventory.transfer` (diferencias: `inventory.adjust`) | `p_items`: `[{"item_id", "quantity_received"}]`; sin `p_items` recibe todo |
| `cancel_stock_transfer(p_transfer_id)` **D** | `inventory.transfer` | Libera lo comprometido (solo antes de despachar) |
| `create_stock_count(p_organization_id, p_warehouse_id, p_category_id?, p_notes?)` **D** | `inventory.count` | Toma la foto del stock teórico |
| `post_stock_count(p_count_id)` **D** | `inventory.adjust` | Genera los ajustes por diferencia |
| `cancel_stock_count(p_count_id)` **D** | `inventory.count` | Anula un conteo abierto |
| `refresh_expiry_alerts(p_organization_id)` **D** | `inventory.read` | Genera notificaciones de lotes por vencer |

### Compras

| Función | Permiso | Descripción |
|---|---|---|
| `save_purchase_order(p_organization_id, p_header, p_items, p_purchase_order_id?)` | `purchases.write` (RLS) | Cabecera `{supplier_id, warehouse_id, order_date, expected_date, notes, status}` y renglones `[{id?, variant_id, description, quantity, unit_cost, tax_rate}]` en una transacción |
| `set_purchase_order_status(p_purchase_order_id, p_status)` **D** | `purchases.write`; aprobar `purchases.approve` | Transiciones válidas de estado |
| `receive_purchase_order(p_purchase_order_id, p_items, p_idempotency_key, p_supplier_document?, p_notes?, p_update_product_cost=true)` **D** | `purchases.receive` | `p_items`: `[{"item_id", "quantity", "unit_cost"?, "lot_code"?, "expires_at"?}]`. Recepción parcial o total; actualiza costo promedio |
| `reorder_suggestions(p_organization_id)` | `purchases.read` + `inventory.read` (RLS) | Productos bajo mínimo con cantidad sugerida y último proveedor |

### Ventas

| Función | Permiso | Descripción |
|---|---|---|
| `save_sales_order(p_organization_id, p_header, p_items, p_sales_order_id?)` | `sales.write` (RLS) | Cabecera `{customer_id, warehouse_id, order_date, valid_until, notes}` y renglones `[{id?, variant_id, description, quantity, unit_price, discount_pct, tax_rate}]` |
| `confirm_sales_order(p_sales_order_id)` **D** | `sales.write` | Presupuesto → pedido; reserva stock |
| `ship_sales_order(p_sales_order_id, p_idempotency_key, p_items?)` **D** | `sales.write` | `p_items`: `[{"item_id", "quantity"}]`; sin `p_items` entrega todo lo pendiente |
| `cancel_sales_order(p_sales_order_id)` **D** | `sales.write` | Libera reservas |
| `create_sales_return(p_sales_order_id, p_items, p_reason, p_idempotency_key, p_is_exchange=false, p_warehouse_id?)` **D** | `sales.return` | `p_items`: `[{"item_id", "quantity", "restock"?}]` |

Los pedidos y presupuestos son **comprobantes internos**, no facturas fiscales.

### Reportes y panel

Corren con los permisos del usuario: cada reporte solo ve lo que su RLS le deja ver.

| Función | Devuelve |
|---|---|
| `dashboard_inventory(p_organization_id)` | Productos activos, unidades, valor, bajo mínimo, sin stock |
| `dashboard_commercial(p_organization_id, p_days=30)` | Ventas del período y anterior, pedidos y compras pendientes |
| `report_sales_by_period(p_organization_id, p_from, p_to, p_bucket='day', p_warehouse_id?)` | Pedidos, ingresos, costo y margen por día, semana o mes |
| `report_top_products(p_organization_id, p_from, p_to, p_limit=10, p_warehouse_id?, p_category_id?)` | Productos más vendidos |
| `report_profitability(p_organization_id, p_from, p_to)` | Ingresos, costo de mercadería, margen, gastos, resultado |
| `report_inventory_valuation(p_organization_id, p_warehouse_id?, p_category_id?)` | Stock valorizado por producto y depósito |
| `report_inventory_rotation(p_organization_id, p_from, p_to)` | Rotación y días de stock |
| `report_stale_products(p_organization_id, p_days=60)` | Productos sin salidas |
| `report_movements_summary(p_organization_id, p_from, p_to, p_warehouse_id?)` | Movimientos por tipo |
| `report_stock_evolution(p_organization_id, p_days=30)` | Unidades por día |
| `report_purchases_by_supplier(p_organization_id, p_from, p_to)` | Compras y plazo de entrega por proveedor |
| `report_finance_by_month(p_organization_id, p_from, p_to)` | Ingresos, egresos y saldo por mes |
| `search_global(p_organization_id, p_query, p_limit=5)` | Búsqueda en productos, clientes, proveedores y documentos |

### Notificaciones, privacidad y demo

| Función | Permiso | Descripción |
|---|---|---|
| `mark_all_notifications_read(p_organization_id)` | miembro | Marca leídas las visibles |
| `export_my_data()` **D** | el propio usuario | JSON con perfil, membresías, aceptaciones y solicitudes (derecho de acceso) |
| `anonymize_customer(p_customer_id, p_request_id?)` **D** | `privacy.manage` | Supresión: anonimiza al cliente y sus contactos conservando los documentos |
| `report_client_error(p_organization_id, p_message, p_path?)` **D** | miembro | Avisa un error de la app a quienes tienen `settings.manage` (notificación deduplicada por hora; mensaje recortado y ruta saneada) |
| `create_demo_organization()` **D** | cualquier usuario | Organización ficticia `is_demo` |
| `delete_demo_organization(p_organization_id)` **D** | `settings.manage` | Solo organizaciones demo |
| `purge_demo_organization(p_organization_id)` **D** | solo `service_role` | La usa el script local que borra los datos de demostración |

## Realtime

La tabla `notifications` está publicada en Realtime. La app se suscribe a los cambios filtrando por `organization_id`, y Realtime aplica la política de lectura con el JWT de cada suscriptor.

## Edge Function

`POST /functions/v1/send-invitation` recibe el JWT del usuario y el cuerpo `{"invitation_id": "<uuid>", "token": "<64 hex>"}`. Responde:

- `{ "sent": true }` si envió el correo;
- 409 si la invitación ya se envió;
- 503 si la función no está configurada.

Sus garantías se detallan en [supabase.md](supabase.md#edge-function-de-invitaciones).

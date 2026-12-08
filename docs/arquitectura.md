# Arquitectura

## Componentes

```
Navegador (SPA React)
   │  HTTPS
   ▼
Cloudflare Worker ── sirve /assets, aplica cabeceras de seguridad
   │                 /api/health y /api/csp-report con límite de pedidos
   │
   │  (el navegador habla directo con Supabase usando el JWT del usuario)
   ▼
Supabase
   ├─ Auth             ← registro, ingreso, recuperación, sesiones
   ├─ PostgREST        ← API REST sobre las tablas, con RLS, y funciones RPC
   ├─ Realtime         ← notificaciones en vivo (respeta RLS)
   ├─ Storage privado  ← imágenes de producto, logos y documentos adjuntos
   └─ Edge Function    ← envío de invitaciones por email (único lugar con la clave de servicio)
```

## Reglas de diseño

1. **El navegador solo conoce la URL de Supabase y la clave pública.** La clave de servicio vive en los secretos de la Edge Function y en scripts locales de demostración, nunca en el código que descarga el navegador.
2. **Toda escritura de stock pasa por funciones RPC.** Cada una bloquea la fila del saldo (`select … for update`), valida permiso y depósito, registra el movimiento y actualiza el saldo en la misma transacción. Los usuarios no pueden insertar, editar ni borrar saldos o movimientos, y un trigger rechaza cambios de saldo hechos fuera de esas funciones, incluso con la clave de servicio.
3. **Aislamiento entre empresas.** Cada tabla de negocio tiene `organization_id` y RLS. Las claves foráneas son compuestas, `(organization_id, id)`, así PostgreSQL impide enlazar un registro de otra empresa aunque se conozca su identificador.
4. **Permisos configurables (RBAC).** Los permisos son un catálogo global (`products.read`, `inventory.adjust`, `users.manage`…). Los roles son de cada empresa, y la matriz rol-permiso se edita desde la app. Las políticas consultan `private.has_permission(empresa, 'clave')`.
5. **Acceso por sucursal.** Un miembro puede tener todas las sucursales o una lista. Inventario, movimientos, transferencias, compras y ventas se filtran por depósito según esa asignación.
6. **Funciones auxiliares fuera de la API.** Viven en el esquema `private`, que no se expone, con `search_path` vacío.

## Roles por defecto

Siete roles por empresa, más un superadministrador de la plataforma:

| Rol | Alcance |
|---|---|
| Administrador | Todo, incluidos usuarios, roles y configuración |
| Gerente | Todo lo operativo y los reportes, sin configuración de seguridad ni gestión de roles |
| Encargado de depósito | Productos, inventario, depósitos, transferencias, conteos y recepción de compras |
| Comprador | Proveedores y compras; inventario en lectura |
| Vendedor | Clientes, CRM, presupuestos y pedidos; inventario en lectura |
| Operador | Entradas, salidas y conteos de inventario; productos en lectura |
| Consulta | Solo lectura de los módulos operativos |

Cada empresa puede crear roles nuevos. El **superadministrador de plataforma** puede listar y suspender empresas, pero no lee sus datos de negocio.

## Modelo de stock

Cada combinación de variante de producto y depósito tiene un saldo con cinco cantidades:

| Campo | Significado | Lo modifica |
|---|---|---|
| `on_hand` | Existencia física en el depósito | Movimientos |
| `reserved` | Apartado por pedidos de venta confirmados y todavía no entregados | Confirmar, entregar o cancelar un pedido |
| `committed` | Apartado por transferencias de salida pendientes de despacho | Crear, despachar o cancelar una transferencia |
| `in_transit` | Transferencias despachadas que todavía no llegaron (se cuenta en el destino) | Despachar o recibir una transferencia |
| `available` | `on_hand − reserved − committed` (columna calculada) | — |

Cada cambio de `on_hand` genera una fila inmutable en `inventory_movements` con:

- tipo y cantidad con signo;
- costo y lote con su vencimiento;
- el documento de origen;
- usuario y fecha;
- el saldo resultante;
- una clave de idempotencia única.

El costo de cada producto es el promedio ponderado de sus compras.

## Ciclo de los documentos

| Documento | Pasos | Efecto en el stock |
|---|---|---|
| Orden de compra | Borrador → aprobación → recepción parcial o total | La recepción suma existencia, registra lotes y vencimientos y actualiza el costo promedio |
| Pedido de venta | Presupuesto → pedido confirmado → entregas parciales o total; o cancelación | Confirmar reserva; entregar descuenta y libera la reserva; cancelar libera |
| Devolución de venta | Sobre un pedido entregado, con motivo | Puede reingresar la mercadería al depósito o registrarse como cambio |
| Transferencia | Creada → despachada → recibida; o cancelada antes de despachar | Crear compromete en el origen; despachar descuenta y deja en tránsito; recibir suma en el destino. Las diferencias requieren permiso de ajuste |
| Inventario físico | Abierto → conteo → aplicado; o anulado | Al aplicar, genera ajustes por la diferencia entre lo contado y lo teórico |

Las entregas, recepciones, transferencias y devoluciones llevan clave de idempotencia: reintentarlas no repite el efecto.

## Riesgos técnicos y cómo se mitigaron

| Riesgo | Mitigación |
|---|---|
| Sin Docker ni Supabase al empezar: no se podía probar contra el servicio real | PGlite con una capa que imita `auth` y `storage`. Después, verificación en staging con cuentas reales |
| PGlite usa una sola conexión y no reproduce transacciones simultáneas | El bloqueo y la idempotencia se prueban en PGlite de forma secuencial, y la carrera real con 20 operaciones contra PostgreSQL de staging |
| Tipos de TypeScript de la base sin la CLI oficial | Un script genera los tipos a partir de las migraciones aplicadas en PGlite |
| Envío de invitaciones sin proveedor de correo | Enlace copiable con token de un solo uso. La Edge Function de correo queda lista, y la interfaz avisa si no está disponible |
| Lectura de códigos de barras con la cámara: Safari en iOS no tiene la API | Se detecta la capacidad. Sin soporte, queda el ingreso manual o con lector USB |
| Exportar a Excel | CSV con BOM UTF-8 y separador elegible, que Excel abre directo, y PDF por la vista de impresión |
| Cumplimiento legal | Las páginas legales son plantillas: requieren los datos del titular y revisión profesional según el uso |

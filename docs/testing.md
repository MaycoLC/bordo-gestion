# Pruebas y verificación

Cómo se verificó el sistema: las suites automatizadas, qué cubre cada una, las pruebas con usuarios reales en staging y la revisión visual.

## Resumen

| Suite | Carpeta | Entorno | Archivos | Pruebas |
|---|---|---|---|---|
| Unitarias y de componentes | `src/**/*.test.ts(x)` | jsdom y Testing Library | 15 | 91 |
| Base de datos (RLS, permisos, stock) | `tests/db` | PGlite: PostgreSQL compilado a WebAssembly | 11 | 89 |
| Worker de Cloudflare | `tests/worker` | Node | 1 | 12 |
| Concurrencia real | `tests/concurrency` | PostgreSQL de staging, con varias conexiones | 1 | 2 |

- La suite completa da **192 pruebas aprobadas**.
- Las 2 de concurrencia se omiten en la corrida normal porque necesitan una base real. Se corrieron aparte contra staging, y aprobaron.
- El chequeo de tipos, el linter y la compilación de producción pasan sin errores.

Ninguna prueba necesita credenciales reales, y las pruebas de base de datos no se conectan a ningún servidor.

## Cómo se prueba la base de datos

Las pruebas de base levantan un PostgreSQL real en memoria con PGlite y aplican **todas** las migraciones en orden, las mismas que usa Supabase.

- **Una capa mínima que imita a Supabase**, porque PGlite no lo es:
  - el esquema `auth` y la función `auth.uid()`;
  - los roles `anon`, `authenticated` y `service_role`;
  - las tablas de `storage`, con RLS.
- **Cada consulta corre como un usuario concreto**: con el rol `authenticated` y los claims JWT de ese usuario, igual que PostgREST. Por eso las pruebas atacan directamente las tablas y las funciones RPC, sin pasar por la interfaz: lo que se verifica es el control del servidor, no un filtro del frontend.
- **Los datos de prueba se cargan por los mismos caminos que la app**:
  - organizaciones con su administrador y su depósito;
  - miembros de cada rol, sumados con invitaciones reales;
  - productos y stock cargados con las mismas RPC que usa la app.
- Las pruebas de aislamiento usan siempre al menos dos organizaciones.

PGlite ejecuta PostgreSQL 19 y staging ejecuta PostgreSQL 17. La firma del esquema resultó idéntica en ambos (ver [supabase.md](supabase.md#verificación-en-staging)).

## Escenarios críticos

Siete escenarios definidos desde el principio como condiciones de aceptación, con las pruebas que los cubren.

### 1. Un usuario no accede a datos de otra organización

`tests/db/isolation.test.ts`, 11 pruebas:

- cada usuario ve solo su organización;
- no lista productos, clientes, saldos ni movimientos ajenos;
- no inserta, modifica ni borra registros de otra organización: la operación afecta 0 filas;
- no puede mover un registro propio a otra organización;
- las claves foráneas compuestas `(organization_id, id)` impiden enlazar un cliente ajeno a un pedido propio;
- las RPC rechazan operar sobre stock de otra organización;
- los reportes, la búsqueda, la lista de miembros y los permisos efectivos solo devuelven datos propios;
- un usuario anónimo no lee ninguna tabla;
- una organización suspendida deja de ser accesible.

Lo complementan las pruebas de Storage (archivos de otra organización) y las de documentos (un pedido no acepta productos de otra organización).

### 2. Un vendedor no realiza acciones administrativas

En las pruebas de permisos, el vendedor:

- no cambia la configuración;
- no se da permisos ni administra usuarios;
- no ajusta stock ni ve la auditoría;
- no puede crear un pedido ya confirmado para saltear la reserva;
- no puede fijar el costo de un renglón ni la cantidad entregada.

Las pruebas de roles cubren la escalada de privilegios en general:

- nadie otorga permisos que no tiene;
- nadie modifica a un usuario con más permisos ni le asigna un rol superior;
- el rol Administrador no se puede editar ni eliminar.

### 3. Un operador no altera inventario sin movimiento

- El operador no escribe saldos ni movimientos directamente.
- Registra entradas y salidas, y cada una deja un movimiento trazable.
- No puede registrar ajustes ni pérdidas sin el permiso `inventory.adjust`.
- El saldo no se puede modificar sin un movimiento **ni siquiera con la clave de servicio**.
- Los movimientos son inmutables, incluso para el superusuario de la base.

### 4. Las operaciones concurrentes no generan inconsistencias

El stock se modifica solo dentro de RPC que bloquean la fila del saldo (`select … for update`) antes de validar y escribir. Cada operación lleva además una clave de idempotencia única.

PGlite usa una sola conexión: prueba la lógica, pero no el bloqueo real entre transacciones. Por eso este escenario se verificó en dos partes.

- **En PGlite, de forma secuencial**:
  - no se puede reservar más que el disponible con dos pedidos sobre el mismo stock;
  - la misma clave de idempotencia no duplica el movimiento;
  - reintentar una entrega parcial con la misma clave no vuelve a entregar;
  - guardar un documento es atómico: si un renglón es inválido, no queda la orden creada.
- **Contra el PostgreSQL de staging, con 10 conexiones simultáneas**:
  - se lanzaron 20 salidas simultáneas de 1 unidad sobre 10 en stock;
  - 10 se registraron y 10 se rechazaron, todas por "Stock insuficiente" y ninguna por error de conexión;
  - el saldo final quedó en 0;
  - la misma operación enviada 10 veces en paralelo generó un único movimiento.

La prueba de concurrencia crea su propio usuario y su organización, y los borra al terminar. Después de correrla quedaron 0 restos en las 39 tablas con `organization_id`. El número de conexiones se limitó para no agotar el pooler del plan gratuito, y las 20 operaciones igual compitieron entre sí.

### 5. Trazabilidad de productos

- Cada cambio de stock deja un movimiento con el saldo resultante.
- Compras, ventas, devoluciones, transferencias (incluido el tránsito) y conteos físicos generan sus movimientos.
- Los cambios relevantes quedan en la auditoría, con los datos personales redactados.
- Con el set completo de datos de demostración, cada saldo coincide con la suma de sus movimientos.

### 6. Los permisos se verifican en el backend

Todas las pruebas de base actúan como un usuario autenticado contra la base, sin interfaz. Además:

- **Privilegios de funciones**:
  - `anon` solo ejecuta la vista previa de invitaciones;
  - `authenticated` solo ejecuta las funciones privadas de una lista blanca de 14;
  - las funciones de datos demo y de borrado de servidor no son ejecutables desde la app;
  - una función nueva no queda abierta a `PUBLIC` por defecto.
- **Estructura del esquema**:
  - RLS está habilitado en todas las tablas de `public`;
  - ninguna tabla de negocio es escribible por `anon`;
  - todas las funciones `SECURITY DEFINER` fijan `search_path`;
  - las vistas usan `security_invoker`.
- **Columnas y tablas protegidas**: las columnas de aprobación y recepción y las tablas de roles no se escriben directamente, solo con RPC que validan el permiso.

### 7. Usuarios no autorizados no acceden a documentos privados

- Los buckets no son públicos y excluyen SVG.
- La app acepta exactamente los tipos, extensiones y tamaños de cada bucket.
- Otra organización no lee ni sube archivos en rutas ajenas.
- Los documentos de compras exigen `purchases.read`, así que el vendedor no accede.
- Las rutas malformadas no rompen la política ni dan acceso.
- Un usuario anónimo no accede a ningún archivo.

En PGlite, la capa de Storage reproduce la tabla `storage.objects` con RLS, que es donde Supabase aplica las políticas. La API HTTP de Storage (URLs firmadas, subida real) se verificó después en staging.

## Otras áreas cubiertas

| Área | Dónde |
|---|---|
| Autenticación: formulario de ingreso, errores claros, redirección interna, sin redirección abierta | `LoginPage.test.tsx`, `utils.test.ts` |
| Navegación por permisos y breadcrumbs | `navigation.test.ts` |
| Formularios: errores conectados al campo con `aria-describedby` | `LoginPage.test.tsx` |
| Componentes: tabla y confirmación de acciones destructivas | `DataTable.test.tsx`, `ConfirmDialog.test.tsx` |
| Gráficos: alternar entre gráfico y tabla, períodos incompletos marcados | `ChartFrame.test.tsx`, `charts.test.ts`, `periods.test.ts` |
| Exportaciones: CSV sin inyección de fórmulas, paginación sin cortes silenciosos | `csv.test.ts`, `fetch-all.test.ts` |
| Fechas por zona horaria de la organización, moneda y porcentajes | `format.test.ts` |
| Errores de la base traducidos a mensajes claros, y reportes de error sin datos sensibles | `errors.test.ts`, `report-error.test.ts` |
| Configuración del cliente: rechaza una clave de servicio en el navegador | `env.test.ts` |
| Seguridad del Worker: CSP que falla cerrada, cabeceras, HSTS, caché, límite de pedidos, reportes CSP sin tokens | `tests/worker` |
| Roles, bajas de depósitos y sucursales, invitaciones, suspensión, acceso por sucursal | Pruebas de roles, depósitos y permisos |
| Privacidad: exportación de datos propios, solicitudes con plazo legal, anonimización, aceptación de políticas | Pruebas de Storage y privacidad |
| Datos demo: carga identificada, borrado total, negativa a borrar una organización real | Pruebas de reportes y de soporte de servidor |

## Pruebas con usuarios reales en staging

Con la app publicada en staging se probaron los flujos que las suites no alcanzan, con cuentas reales y correos reales.

**Registro y organización**

- Registro, confirmación por email, guardado del perfil y aceptación de políticas.
- Alta de una organización de demostración desde la app.

**Invitaciones y roles**

- Una invitación fue aceptada con el rol invitado (Comprador).
- Después, el Administrador cambió el rol a Encargado de depósito.
- La auditoría registró el valor anterior y el nuevo, y el cambio generó una notificación.

**RLS medido en la base, con la identidad de cada usuario**

- El Administrador ve todo.
- El Encargado de depósito ve productos, stock y compras, y 0 registros de ventas, clientes, caja, auditoría e invitaciones.
- Un usuario sin organización ve 0 registros en todo.

**Storage**

- Desde la app se subieron una imagen de producto, el logo y un PDF adjunto a una orden de compra. Cada archivo quedó en la carpeta de su organización y enlazado a su registro.
- Por HTTP y sin sesión:
  - la URL pública falla, porque el bucket es privado;
  - al descargarlo o firmarlo, el objeto aparece como inexistente;
  - el listado sale vacío;
  - la subida se rechaza por RLS.
- En la base, un usuario de otra organización no ve ningún archivo. El Encargado de depósito ve la imagen, el logo y el PDF de compras, porque tiene `purchases.read`.

**Realtime**

- Una notificación enviada a la cuenta Administrador hizo que la campana pasara de 5 a 6 sin leer en menos de 3 segundos, sin recargar la página.
- La app también consulta las notificaciones cada 60 segundos como respaldo. Para descartar que fuera esa consulta, se repitió con un cambio a la misma notificación: la app volvió a consultar 4,4 segundos después, cuando su consulta periódica anterior había sido 33 segundos antes.

**Errores**

- Durante estas pruebas, la app no reportó ningún error inesperado.

No se verificó en staging:

- la Edge Function de invitaciones por email, que no está desplegada;
- la recuperación de contraseña;
- las pantallas con volúmenes reales de datos.

## Revisión visual y responsive

No hay pruebas automatizadas de extremo a extremo. La revisión visual se hizo en un navegador, contra el Worker real y un backend simulado local que devolvía una sesión y datos de ejemplo mínimos. Se recorrieron unas 30 rutas a 1280 px y a 375 px de ancho, comprobando:

- que no hubiera scroll horizontal;
- que todos los controles tuvieran nombre accesible, con un único `h1` por página;
- objetivos táctiles de al menos 24 px (las excepciones son casillas dentro de su etiqueta y enlaces dentro de texto, permitidas por WCAG 2.5.8);
- foco visible en cada parada al recorrer el panel con Tab;
- que la CSP no registrara violaciones y que `/api/health` respondiera.

Esa revisión encontró y corrigió:

- porcentajes de margen y variación mostrados 100 veces más chicos;
- etiquetas del eje X superpuestas;
- un aviso de React Router por falta de `HydrateFallback`;
- la página 404 sin `h1`;
- el rango de fechas desbordando en móvil;
- cifras cortadas en las tarjetas de reportes a 375 px;
- enlaces "Ver todo" con un objetivo táctil chico;
- un indicador de foco de bajo contraste en las columnas de los gráficos.

Más tarde, con el sistema en staging, apareció un error que esa revisión no había cubierto. Al pasar de "Ver tabla" a "Ver gráfico", el gráfico desaparecía, porque el componente seguía midiendo un elemento que ya no existía. Se corrigió, y una prueba de componente reproduce ese ida y vuelta para que no vuelva a pasar.

## Lo que quedaría para una verificación completa

1. Desplegar la Edge Function con un proveedor de correo, y probar las invitaciones por email y la recuperación de contraseña.
2. Repetir la revisión visual con datos de demostración completos, desde cada rol.
3. Sumar pruebas de extremo a extremo para los flujos de compra, venta y transferencia, y correrlas en integración continua.

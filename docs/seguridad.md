# Seguridad

Principio rector: **el navegador no es una frontera de seguridad**. Todo control que importa está en Postgres (RLS, RPC con validación de permisos, privilegios por columna y triggers) o en el borde (Worker de Cloudflare). La interfaz oculta lo que el usuario no puede usar solo por usabilidad.

## 1. Activos y actores

| Activo | Riesgo principal |
|---|---|
| Datos de negocio de cada organización (stock, costos, precios, clientes, proveedores, finanzas) | Acceso entre organizaciones, fuga a usuarios sin permiso |
| Datos personales (usuarios, clientes, contactos) | Ley 25.326: acceso indebido, retención excesiva |
| Integridad del stock y de los documentos | Saldos alterados, movimientos duplicados, carreras |
| Cuentas y roles | Escalada de privilegios, toma de cuentas |
| Clave de servicio de Supabase | Acceso total sin RLS |

Actores: usuario anónimo, usuario autenticado sin membresía, miembro con permisos limitados, miembro con `users.manage`, administrador de otra organización, superadministrador de plataforma, atacante con el JWT de un usuario robado.

## 2. Amenazas y controles

| Amenaza | Control | Verificación |
|---|---|---|
| Ver o modificar datos de otra organización | RLS en todas las tablas; FKs compuestas `(organization_id, id)`; RPC que validan pertenencia | `tests/db/isolation.test.ts` |
| Saltear la interfaz y llamar la API con permisos de menos | Las RPC validan `private.require_permission`; `authenticated` sin `INSERT/UPDATE/DELETE` en tablas críticas; permisos por columna | `tests/db/permissions.test.ts` |
| Escalada de privilegios mediante roles | `save_role`, `update_member` y `create_invitation` rechazan permisos o roles que superan al usuario; rol Administrador fijo; nadie cambia su propio rol | `tests/db/roles.test.ts` |
| Alterar stock por fuera de los movimientos | Trigger que rechaza cambios de saldo fuera de `private.post_movement()`, incluso con `service_role` | `tests/db/inventory.test.ts` |
| Doble descuento por reintento o doble clic | Clave de idempotencia única por movimiento, transferencia, recepción, entrega y devolución | `tests/db/inventory.test.ts`, `documents.test.ts` |
| Carreras de stock (dos ventas del último ítem) | `SELECT … FOR UPDATE` sobre el saldo dentro de la transacción | `tests/concurrency/stock-race.test.ts` (aprobada contra staging el 07/12/2026) |
| Funciones privadas invocables | Esquema `private` no expuesto; `anon` sin `USAGE`; lista blanca para `authenticated`; funciones nuevas cerradas por defecto | `tests/db/privileges.test.ts` |
| Inyección SQL en funciones | Sin SQL dinámico con entrada del usuario; `search_path = ''` en funciones `SECURITY DEFINER` | `tests/db/migrations.test.ts` |
| XSS | React escapa por defecto; ESLint prohíbe `dangerouslySetInnerHTML`, `innerHTML`, `eval`; CSP sin `unsafe-inline`; SVG no admitido en Storage | Reglas de ESLint, `tests/worker` |
| Clickjacking | `frame-ancestors 'none'` y `X-Frame-Options: DENY` | `tests/worker` |
| Robo de token de invitación o recuperación | Token aleatorio de 256 bits, se guarda solo el hash SHA-256, un solo uso, vence; rutas con `no-store` y `no-referrer` | `tests/db/permissions.test.ts`, `tests/worker` |
| Clave de servicio en el navegador | La app se niega a arrancar si `VITE_SUPABASE_ANON_KEY` es una clave de servicio (`src/lib/env.ts`); los scripts de demo validan lo inverso | Código |
| Archivos maliciosos | Buckets privados, tipos MIME y tamaños por bucket, sin SVG, URLs firmadas de corta duración | `tests/db/storage-privacy.test.ts` |
| Abuso de `/api/*` | Rate limiting por IP y ruta en el Worker; WAF de Cloudflare | `tests/worker` |
| Fuerza bruta de login | Rate limits de Supabase Auth; contraseña mínima de 10 caracteres con letras y números | Configuración (`supabase/config.toml`) |
| Sesión abandonada en un equipo compartido | Cierre por inactividad configurable por organización (`session_timeout_minutes`), sincronizado entre pestañas; "cerrar sesión en todos los dispositivos" en Mi cuenta | Código |
| Datos sensibles en logs | Errores del cliente con ruta saneada (sin query string ni tokens); la Edge Function no registra emails ni tokens; reportes de CSP redactados | `tests/worker`, código |
| Borrado accidental de datos reales al limpiar la demo | `delete_demo_organization` y `purge_demo_organization` rechazan organizaciones con `is_demo = false` | `tests/db/server-support.test.ts` |

## 3. Permisos sensibles

- **`users.manage`** permite invitar, cambiar roles y suspender miembros, y crear roles. No puede otorgar más de lo que tiene, pero sí puede dar **todo lo que él mismo tiene** a otra persona. Por eso, en los roles por defecto, solo lo tiene el Administrador.
- **`settings.manage`** cambia datos legales, módulos habilitados, stock negativo y el tiempo de sesión.
- **`privacy.manage`** ve y resuelve solicitudes de derechos y puede anonimizar clientes.
- **`audit.read`** ve quién hizo qué, con los valores anteriores y nuevos.

## 4. Autenticación

- Supabase Auth con email y contraseña.
  - El email se confirma al registrarse, y un cambio de email requiere confirmación doble.
  - Cambiar la contraseña requiere una sesión reciente.
- Los refresh tokens rotan, y el access token dura una hora.
- En staging, la política de contraseñas y la rotación de tokens se configuraron en el panel de Supabase para que coincidan con lo que valida la app.
- MFA (TOTP) está habilitado en el proyecto, pero **la app todavía no ofrece la pantalla para activarlo ni lo exige** para roles administrativos. Es la mejora de seguridad pendiente más importante (ver el [README](../README.md#estado)).

## 5. Secretos

| Secreto | Dónde vive | Nunca en |
|---|---|---|
| Clave de servicio de Supabase | Secretos de la Edge Function (los inyecta Supabase) y un archivo local para los scripts de demostración | Frontend, repositorio, Worker, logs |
| Clave del proveedor de correo | Secretos de la Edge Function | Frontend, repositorio |
| Token de despliegue de Cloudflare | Secretos del entorno de CI | Repositorio |
| Contraseñas de usuarios demo | Archivo local generado por el script | Pantalla, repositorio |

`.gitignore` excluye todos los archivos `.env*` (salvo `.env.example`, que solo tiene nombres de variables), `.dev.vars` y las credenciales de demostración. Ante una filtración, la respuesta prevista es rotar la clave en el panel de Supabase y revisar `audit_logs`.

## 6. Dependencias

- Pocas dependencias de producción (ver [dependencias.md](dependencias.md)). Los gráficos son SVG propios en lugar de una librería.
- `npm audit` sobre las dependencias de producción se revisa antes de cada despliegue, y las actualizaciones mayores se hacen con la suite de pruebas como red.

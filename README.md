# Bordó · Sistema de gestión empresarial

Plataforma web multiempresa para que comercios, distribuidoras, depósitos y empresas con varias sucursales gestionen productos, stock en varios depósitos, compras, ventas, clientes, finanzas internas y reportes. Cada organización habilita los módulos que usa y define sus propios roles.

Proyecto de portafolio de **Mayco Correa**. Está publicado en un entorno de prueba (staging) y se verificó con cuentas reales. Todavía no tiene un despliegue de producción.

> Los pedidos, presupuestos y movimientos de caja son **comprobantes internos**: el sistema no emite facturas fiscales ni reemplaza un sistema contable.

![Panel de Bordó con indicadores de ventas, pedidos, valor del inventario y alertas de stock, un gráfico de ventas netas por día y otro de unidades en stock](docs/capturas/panel.png)

## Lo más importante

- **La seguridad vive en la base de datos, no en la pantalla.** Todas las tablas tienen Row Level Security desde la primera migración, y cada operación que cambia stock o estados es una función de PostgreSQL que valida el permiso por dentro. La interfaz oculta lo que cada usuario no puede usar, pero no es la barrera.
- **El stock no se descuadra.** Los saldos solo cambian con un movimiento inmutable, y la base rechaza cualquier otra escritura incluso con la clave de servicio. 20 salidas simultáneas sobre 10 unidades, probadas contra la base real, dieron 10 registradas, 10 rechazadas y saldo 0.
- **Multiempresa por construcción.** Las claves foráneas compuestas `(organization_id, id)` impiden enlazar un registro de otra empresa aunque se conozca su identificador.
- **Verificado en uso real.** 192 pruebas automáticas, más pruebas en staging con cuentas reales: registro, invitaciones, permisos medidos por rol, archivos privados, notificaciones en vivo y concurrencia. Los errores que aparecieron ahí se corrigieron junto con una prueba que los reproduce.

## Funcionalidades

| Módulo | Qué hace |
|---|---|
| Panel | Indicadores de stock y comerciales, ventas y stock en el tiempo, más vendidos, productos bajo el mínimo y pedidos por entregar, según los permisos de cada rol |
| Productos | Catálogo con variantes, SKU (código único interno) y código de barras únicos, categorías jerárquicas, marcas, unidades, imagen, stock mínimo y máximo, exportación CSV |
| Inventario | Saldos por depósito (físico, reservado, comprometido, en tránsito, disponible), movimientos inmutables con motivo y usuario, transferencias, inventarios físicos, lotes y vencimientos. Búsqueda por nombre, SKU o código de barras, también con la cámara del celular |
| Depósitos y sucursales | Alta, baja segura y ubicaciones; acceso de cada usuario por sucursal |
| Compras | Proveedores, órdenes con aprobación, recepción parcial o total, costo promedio ponderado, reposición sugerida |
| Ventas | Presupuestos, pedidos con reserva de stock, entregas parciales, cancelación y devoluciones |
| Clientes (CRM) | Fichas, contactos, interacciones, adjuntos e historial de pedidos |
| Finanzas | Ingresos y egresos internos por categoría, cobros y pagos vinculados a documentos, resumen mensual |
| Reportes | Ventas, productos, rentabilidad, valorización, rotación, inmovilizados, movimientos, compras y finanzas; exportación CSV e impresión o PDF |
| Usuarios y roles | Invitaciones por enlace (o por email), roles editables sin escalada de privilegios, suspensión inmediata |
| Notificaciones | Stock bajo, vencimientos, aprobaciones y eventos, en vivo |
| Configuración | Datos de la empresa y logo, módulos, reglas de stock, impuesto por defecto, tiempo de sesión, auditoría, solicitudes de datos personales, datos de demostración |
| Mi cuenta | Perfil, email, contraseña, cierre de sesión en todos los dispositivos, descarga de datos propios |

Además: búsqueda global, menú según módulos y permisos, diseño adaptado a celulares, navegación por teclado, modo de impresión y páginas legales con inventario de licencias.

## Capturas

Tomadas en staging con la organización de demostración: todos los productos, clientes y movimientos son ficticios.

**Stock por producto.** Cada saldo separa lo que está en el depósito, lo reservado por pedidos, lo disponible y lo que viaja en una transferencia.

![Tabla de stock con columnas en stock, reservado, disponible, en tránsito y valor, filtros por depósito y acciones para exportar, transferir y registrar movimientos](docs/capturas/inventario.png)

**Reportes.** Ventas netas y margen por período, calculados en la base con los permisos de quien consulta. El día en curso se marca aparte, porque todavía no terminó.

![Reporte de ventas con indicadores de ventas netas, pedidos entregados, ticket promedio y margen bruto, y un gráfico de ventas netas y margen por día](docs/capturas/reportes.png)

**Finanzas.** Ingresos y egresos internos de los últimos 12 meses. El mes en curso se dibuja con borde punteado para que no se compare con meses completos.

![Pantalla de finanzas con totales del período y un gráfico de columnas de ingresos y egresos por mes, con el mes en curso punteado](docs/capturas/finanzas.png)

**Roles y permisos.** Cada empresa edita sus roles. El Administrador es un rol protegido, y la base rechaza que alguien otorgue permisos que no tiene.

![Pantalla de roles y permisos con la lista de los siete roles por defecto y los permisos del Administrador agrupados por módulo](docs/capturas/roles.png)

**En el celular.** El mismo panel, con la navegación en la parte inferior.

<img src="docs/capturas/panel-movil.png" width="320" alt="Panel de Bordó en un celular, con los indicadores apilados y la barra de navegación inferior">

## Con qué está hecho

| Capa | Tecnología | Por qué |
|---|---|---|
| Interfaz | React 19, TypeScript 5.9, Vite 7 | La app está detrás de un login: no necesita renderizado en servidor ni SEO, así que una SPA estática es lo más simple de servir |
| Estilos | Tailwind CSS 4 con tokens propios | Un sistema de diseño propio con colores, tipografía y espaciado centralizados |
| Rutas | React Router 7 | Rutas anidadas, carga diferida por módulo y breadcrumbs |
| Datos en el cliente | TanStack Query 5 y supabase-js | Caché, reintentos y estados de carga y error uniformes |
| Formularios | React Hook Form y Zod 4 | Validación inmediata en el navegador; la base vuelve a validar todo |
| Backend | Supabase: PostgreSQL 17, Auth, Storage, Realtime y Edge Functions | Toda la lógica crítica en Postgres, con RLS y funciones transaccionales |
| Hosting | Cloudflare Workers con Static Assets | Un Worker sirve la app y agrega cabeceras de seguridad por entorno y límite de pedidos |
| Gráficos | Componentes SVG propios | Evitan una librería de más de 100 KB y siguen reglas de accesibilidad |
| Pruebas | Vitest, Testing Library y PGlite | PGlite es PostgreSQL real compilado a WebAssembly: prueba RLS y funciones sin servidor |

**Desarrollo asistido por IA.** El código, las pruebas y la documentación se escribieron con [Claude Code](https://claude.com/claude-code) (Anthropic), un asistente de programación con IA. El autor escribió el pedido inicial con el alcance, el stack y las reglas de seguridad. También decidió la infraestructura y las prioridades, configuró los servicios y probó el sistema con cuentas reales; varios de los errores corregidos salieron de esas pruebas. Las decisiones técnicas de detalle se propusieron durante el desarrollo y quedaron documentadas con su motivo. Más en [Historia del proyecto](docs/historia.md).

## Arquitectura

```mermaid
flowchart LR
  N["Navegador<br/>SPA React"] -->|HTTPS| W["Cloudflare Worker<br/>archivos estáticos, cabeceras de seguridad,<br/>/api con límite de pedidos"]
  N -->|"JWT del usuario"| SB
  subgraph SB [Supabase]
    A[Auth]
    R["API REST y funciones RPC<br/>con RLS"]
    RT[Realtime]
    ST[Storage privado]
    EF["Edge Function<br/>invitaciones por email"]
    R --> DB[(PostgreSQL 17)]
  end
```

- El navegador solo conoce la URL de Supabase y la clave pública. La clave de servicio existe únicamente en la Edge Function y en scripts locales.
- Toda escritura de stock pasa por funciones que bloquean la fila del saldo, validan permiso y depósito, registran el movimiento y actualizan el saldo en una sola transacción.
- Cada tabla de negocio tiene `organization_id`, RLS y claves foráneas compuestas.
- Los permisos son un catálogo global; los roles son de cada organización y se editan desde la app.

Detalle en [Arquitectura](docs/arquitectura.md).

## Decisiones destacadas

| Decisión | Motivo |
|---|---|
| Lógica crítica en PostgreSQL, no en el frontend | Un usuario puede saltear la interfaz y llamar a la API directamente: el control tiene que estar donde están los datos |
| Movimientos de stock inmutables y saldos solo por funciones | Trazabilidad completa; un trigger rechaza cambios de saldo hechos por fuera, incluso con la clave de servicio |
| Bloqueo de fila y claves de idempotencia | Evitan vender dos veces la última unidad y duplicar un movimiento cuando alguien reintenta o hace doble clic |
| Probar el SQL con PGlite | Al empezar no había Docker ni credenciales: PostgreSQL en WebAssembly permitió probar RLS, triggers y funciones desde el primer día |
| Worker de Cloudflare en lugar de Pages | La política de seguridad de contenido (CSP) necesita la URL de Supabase de cada entorno, y el límite de pedidos necesita un binding que Pages no ofrece sin Functions |
| Tipografía y gráficos servidos desde el propio dominio | Ningún pedido a terceros: CSP más estricta y sin enviar la IP del usuario a otros servicios |
| Invitaciones por enlace; el email es opcional | El sistema funciona sin un proveedor de correo; el envío por email queda listo para activar |

Todas las decisiones, con la alternativa descartada, están en [Decisiones técnicas](docs/decisiones.md).

## Cómo se verificó

- **192 pruebas automáticas** aprobadas:
  - 91 unitarias y de componentes;
  - 89 de base de datos (RLS, permisos, stock, archivos y privacidad), corridas sobre las 22 migraciones reales;
  - 12 del Worker (cabeceras, CSP y límite de pedidos).
- **Concurrencia contra la base real de staging:** 2 pruebas aprobadas.
- **Siete escenarios críticos** cubiertos de punta a punta:
  - una empresa no ve datos de otra;
  - un vendedor no hace tareas de administración;
  - nadie altera el stock sin un movimiento;
  - las operaciones simultáneas no generan inconsistencias;
  - cada producto tiene trazabilidad;
  - los permisos se validan en el servidor;
  - los documentos privados no se filtran.
- **Pruebas en staging con cuentas reales:**
  - registro con confirmación por email;
  - invitación y cambio de rol, con auditoría;
  - permisos medidos en la base con la identidad de cada rol;
  - archivos inaccesibles sin sesión;
  - notificaciones que llegan en menos de 3 segundos sin recargar.
- **Revisión visual** de unas 30 pantallas a 375 y 1280 px: sin desbordes, foco visible y controles con nombre accesible.

Detalle en [Pruebas y verificación](docs/testing.md).

## Estado

| | |
|---|---|
| Staging | Publicado en Cloudflare y Supabase (región São Paulo) y probado con cuentas reales |
| Producción | No desplegada. Falta un proyecto propio de Supabase, un servicio de correo (SMTP) y, opcionalmente, un dominio |

### Verificación en dos pasos (MFA): lista para agregar

El ingreso es con email y contraseña. La verificación en dos pasos con una app de códigos (TOTP, como Google Authenticator o Authy) **todavía no está en la app**, pero se puede agregar sin cambiar la base ni la arquitectura:

- Supabase Auth ya la admite y está habilitada en la configuración del proyecto.
- Faltan la pantalla para activarla en **Mi cuenta** (código QR y confirmación) y el paso del código al ingresar. Si se quiere, también se puede exigir a los roles administrativos: las políticas RLS pueden pedir una sesión verificada en dos pasos para las operaciones sensibles.

### Otras mejoras pendientes

- Pruebas de extremo a extremo en un navegador (compra, venta y transferencia) en integración continua.
- Depuración automática de datos al cumplirse el plazo de conservación de cada empresa.
- Feriados en los plazos legales de las solicitudes de datos personales (hoy solo se excluyen fines de semana).
- Pantalla de administración de la plataforma (la función para suspender empresas ya existe).
- Exportación a Excel nativa (hoy se exporta CSV, que Excel abre), interfaz en otros idiomas y notificaciones por email.

Fuera de alcance por decisión: facturación fiscal (AFIP/ARCA) y contabilidad profesional.

## Estructura del código

```
src/
  app/            rutas, permisos, navegación, versiones legales
  components/
    shell/        layout: barra lateral, barra superior, menú móvil, búsqueda, notificaciones
    ui/           botones, formularios, tablas, diálogos, avisos
    charts/       gráficos SVG propios
  features/       un directorio por módulo (páginas, hooks y consultas)
  lib/            cliente de Supabase, entorno, formato, CSV, períodos, errores, paginación
  types/          tipos generados de la base
worker/           Worker de Cloudflare (cabeceras, CSP, /api)
supabase/
  migrations/     22 migraciones: esquema, RLS, funciones y datos demo
  functions/      Edge Function de invitaciones
scripts/          generación de tipos, inventario de licencias y datos demo
tests/
  db/             RLS, permisos, aislamiento, inventario, archivos (PGlite)
  worker/         Worker
  concurrency/    carrera real contra PostgreSQL
docs/             historia, decisiones, arquitectura y documentación técnica
```

## Documentación

| Documento | Contenido |
|---|---|
| [Historia del proyecto](docs/historia.md) | De la idea a staging: cómo se trabajó, cada etapa, los problemas que aparecieron y cómo se resolvieron |
| [Decisiones técnicas](docs/decisiones.md) | Cada decisión con su motivo y la alternativa descartada |
| [Arquitectura](docs/arquitectura.md) | Componentes, multiempresa, roles, modelo de stock y ciclo de los documentos |
| [Base de datos y Supabase](docs/supabase.md) | Migraciones, modelo de datos, seguridad en la base, Auth, Storage y Edge Function |
| [Despliegue en Cloudflare](docs/cloudflare.md) | Worker, entornos, rutas, cabeceras de seguridad y límite de pedidos |
| [API](docs/api.md) | Cómo responde la API, tablas y funciones RPC |
| [Seguridad](docs/seguridad.md) | Amenazas, controles y cómo se verifica cada uno |
| [Privacidad](docs/privacidad.md) | Ley 25.326: datos tratados, derechos de los titulares y límites del sistema |
| [Pruebas y verificación](docs/testing.md) | Suites, escenarios críticos, revisión visual y pruebas en staging |
| [Dependencias](docs/dependencias.md) | Cada dependencia con su licencia y su motivo |

## Autor y licencia

Desarrollado por **Mayco Correa**, 2026.

El código se publica para mostrarlo como parte de un portafolio: © 2026 Mayco Correa, todos los derechos reservados. No se otorga permiso para copiarlo ni reutilizarlo; ver [LICENSE.md](LICENSE.md). Los componentes de terceros conservan sus licencias: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

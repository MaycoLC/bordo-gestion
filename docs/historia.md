# Historia del proyecto

Cómo se construyó Bordó, de la idea a un entorno de prueba usado con cuentas reales, en diciembre de 2026. Cada etapa cuenta qué se hizo, qué problemas aparecieron y cómo se resolvieron. Las decisiones están resumidas en [Decisiones técnicas](decisiones.md).

## El punto de partida

La idea: un sistema de gestión para pymes argentinas que sirva a comercios, distribuidoras, depósitos e industrias con varias sucursales. Tenía que cubrir productos, inventario en varios depósitos, compras, ventas, clientes, finanzas internas y reportes, y atender a muchas empresas en una sola plataforma sin que ninguna vea los datos de otra.

El pedido inicial fijó el stack y un conjunto de reglas no negociables:

- **Stack:** React, TypeScript, Vite y Tailwind en el frontend; Supabase como backend; Cloudflare para publicar.
- **Seguridad desde el principio:** RLS desde la primera migración y nunca como tarea posterior; la clave de servicio de Supabase jamás en el navegador; ninguna validación que dependa solo del frontend; nada de contraseñas ni tokens en los logs; ninguna credencial real en el repositorio.
- **Honestidad sobre lo que falta:** si algo no se podía completar por falta de credenciales o servicios, debía quedar documentado y preparado, sin simular que funcionaba.
- **Límites legales:** no afirmar que el sistema cumple la ley por tener páginas legales; no copiar código, imágenes ni logotipos de terceros.
- **Fuera de alcance:** facturación fiscal y contabilidad profesional.

## Cómo se trabajó

El desarrollo se hizo con **Claude Code** (Anthropic), un asistente de programación con IA, que escribió el código, las pruebas y la documentación. El autor:

- escribió el pedido inicial;
- decidió la infraestructura y las prioridades en cada etapa;
- configuró los servicios: cuentas, panel de Supabase y datos de prueba;
- probó el sistema con cuentas reales e informó los errores que encontró.

Antes de escribir código se revisaron las *skills* disponibles, guías especializadas que el asistente puede seguir:

| Skill | Cómo se usó |
|---|---|
| `senior-frontend` | Estados de cada pantalla, HTML semántico, foco visible y verificación en un navegador real a 375 y 1280 px |
| `frontend-design` | Sistema de diseño propio y revisión contra los rasgos de un diseño genérico |
| `dataviz` | Forma de cada gráfico, colores por función y paleta comprobada con un validador de daltonismo y contraste |
| `code-reviewer` | Revisión de las migraciones y funciones críticas |
| `senior-backend`, `senior-security` | **No se usaron:** eran plantillas vacías. El diseño del backend y el modelo de amenazas se hicieron y documentaron sin ellas |

Cada etapa cerraba con verificación: pruebas automáticas, typecheck, lint y build, y revisión en el navegador cuando había interfaz.

## 1. Investigación y arquitectura

**Referencia funcional.** Se tomó como referencia conceptual un artículo público que compara diez sistemas de inventario comerciales. De ahí salieron requisitos como stock en tiempo real, varios depósitos, reposición con alertas, código de barras, reportes y una API abierta. No se copió interfaz, texto ni código de ninguno. El sistema suma lo que esos productos no detallaban: trazabilidad inmutable, control de concurrencia, lotes con vencimiento, aislamiento entre empresas y auditoría.

**Entorno disponible.** Al empezar no había Docker, Supabase CLI ni credenciales de ningún servicio. En lugar de esperar, las pruebas de base de datos se armaron con **PGlite**, PostgreSQL real compilado a WebAssembly, más una capa que imita lo mínimo de Supabase:

- el esquema `auth` y la función `auth.uid()`;
- los roles `anon`, `authenticated` y `service_role`;
- las tablas de Storage.

Así, RLS, triggers y funciones se probaron con el mismo SQL que después fue a staging.

**Arquitectura.**
- **Hosting:** una SPA estática, porque la app vive detrás de un login y no necesita renderizado en servidor.
- **Lógica:** toda la lógica crítica va en PostgreSQL.
- **Publicación:** un Worker de Cloudflare sirve los archivos y agrega las cabeceras de seguridad.
- **Roles:** los nueve del pedido quedaron en siete por defecto más un superadministrador de plataforma, porque cada empresa puede crear los roles que le falten.
- **Stock:** se modeló con cinco cantidades, que son existencia física, reservado, comprometido, en tránsito y disponible.

Detalle en [Arquitectura](arquitectura.md).

## 2. La base de datos primero

Antes que las pantallas se escribieron las **22 migraciones**: esquema, permisos, funciones transaccionales, auditoría, notificaciones, privacidad, reportes, archivos y datos de demostración. Las piezas centrales:

- **RLS en todas las tablas** desde la primera migración, con funciones auxiliares en un esquema privado que la API no expone.
- **Claves foráneas compuestas `(organization_id, id)`:** la base misma impide mezclar registros de dos empresas.
- **Escrituras críticas solo por funciones RPC** que validan el permiso por dentro. Un trigger rechaza cambios de saldo hechos por fuera, incluso con la clave de servicio.
- **Bloqueo de fila y claves de idempotencia** en cada operación de stock.
- **Anti escalada de privilegios:** nadie puede dar un permiso que no tiene ni asignar un rol superior al suyo.

## 3. La aplicación

Sobre esa base se construyeron los módulos: panel, productos, inventario, depósitos, compras, ventas, CRM, finanzas, reportes, usuarios, notificaciones, configuración, cuenta y páginas legales.

- **Diseño propio.** Una paleta en tonos bordó, de donde sale el nombre, y la tipografía Instrument Sans, servida desde el propio dominio.
- **Gráficos propios en SVG** con tooltip, navegación con teclado y vista de tabla.
- **Estados completos en cada pantalla:** carga, vacío y error.
- **Uso desde el celular** y lectura de códigos de barras con la cámara, con alternativa manual donde el navegador no la soporta.
- **Exportación CSV** que Excel abre directo, e impresión a PDF.

## 4. Verificación local

Las pruebas de base actúan como un usuario real contra la base, sin pasar por la interfaz: lo que se comprueba es el control del servidor. Cubren siete escenarios críticos: aislamiento entre empresas, un vendedor sin acciones de administración, stock sin movimientos, concurrencia, trazabilidad, permisos en el servidor y documentos privados.

La revisión en el navegador recorrió unas 30 pantallas a 375 y 1280 px contra un backend simulado. Entre la revisión y las pruebas aparecieron estos errores, todos corregidos:

| Problema | Solución |
|---|---|
| PostgreSQL deja ejecutables por cualquiera (`PUBLIC`) las funciones nuevas | Una migración que las cierra por defecto, y una prueba que lo verifica |
| La API corta cada respuesta en 1000 filas sin avisar, y las exportaciones grandes podían quedar incompletas | Exportación por páginas con orden estable; si se supera el máximo, la interfaz lo dice |
| El script que borra datos de demostración podía borrar todas las demos si se le pasaba mal un parámetro | Validación del identificador y listado previo de lo que se va a borrar |
| Márgenes mostrados 100 veces más chicos, etiquetas de ejes superpuestas, desbordes en el celular, botones chicos para el dedo y foco poco visible | Correcciones de formato, diseño y accesibilidad, con pruebas donde correspondía |

## 5. Publicación en staging

**Lugar para el proyecto.** El plan gratuito de Supabase admite dos proyectos activos. Para crear el de staging se unieron dos proyectos personales anteriores en uno, con copia de seguridad previa.

**Base de datos en São Paulo,** la región más cercana a la Argentina. La ley argentina de datos personales restringe enviarlos a países sin protección adecuada, así que conviene una región cercana y dejarlo declarado en la política de privacidad.

**Migraciones.** Se aplicaron una por una con el conector de Supabase. Después se comparó una "firma" del esquema de staging con la que arma PGlite en las pruebas: funciones, permisos, tablas, columnas, restricciones, índices, políticas y triggers.

- **Diferencias encontradas:** aparecieron algunas, pero venían de las versiones. PGlite 0.6.1 corre PostgreSQL 19 y staging PostgreSQL 17, que registran distinto ciertas restricciones e índices.
- **Resultado:** al normalizar esas diferencias, las firmas coincidieron en todas las categorías.

**Avisos del asesor de Supabase,** revisados uno por uno:

- **Funciones con privilegios elevados:** las advertencias son intencionales, porque cada función valida el permiso por dentro.
- **Índices:** los de rendimiento se dejaron para cuando haya volumen real de datos.

**Cloudflare.** El Worker de staging quedó publicado con:

- una política de seguridad de contenido limitada a la URL de Supabase de ese entorno;
- HSTS y protección contra el uso de la app dentro de otra página.

## 6. Pruebas con usuarios reales

El autor creó dos cuentas reales, las confirmó por email y armó una empresa de demostración desde la app. La segunda cuenta entró por invitación con el rol Comprador, y el administrador después la pasó a Encargado de depósito. La auditoría registró el valor anterior y el nuevo, y el cambio generó una notificación.

**Permisos medidos en la base** con la identidad de cada usuario:

- El administrador ve todo.
- El Encargado de depósito ve productos, stock y compras, y no ve ninguna venta, cliente, movimiento de caja, registro de auditoría ni invitación.
- Un usuario sin empresa no ve nada.

**Configuración de seguridad en el panel de Supabase,** hecha por el autor:

- contraseña mínima de 10 caracteres con letras y números;
- doble confirmación al cambiar el email;
- sesión reciente para cambiar la contraseña;
- detección de reutilización de tokens de sesión.

### Archivos privados

Se subieron desde la app una imagen de producto, el logo y un PDF adjunto a una orden de compra.

- **Sin sesión:** el acceso por la web se rechaza; los archivos aparecen como inexistentes y la subida la bloquea RLS.
- **Con sesión:** un usuario de otra empresa no ve ninguno.

**Problema:** la app dejaba elegir archivos de Excel, Word o CSV para adjuntar, pero el almacenamiento solo acepta PDF e imágenes. El archivo pasaba la validación de la pantalla y fallaba después con un error confuso.

**Solución:** las reglas de tipos y tamaños quedaron en un solo lugar del código, y una prueba compara esas reglas con la configuración real de cada bucket. Si alguna vez difieren, la prueba falla.

### Notificaciones en vivo

Una notificación de prueba hizo que la campana pasara de 5 a 6 sin recargar, en menos de 3 segundos. Faltaba descartar que ese cambio viniera de la consulta de respaldo que la app hace cada 60 segundos.

Se repitió midiendo los tiempos. La app volvió a consultar 4,4 segundos después del cambio, cuando su consulta periódica anterior había sido 33 segundos antes y no le tocaba. El aviso vino del canal en vivo (Realtime).

### Concurrencia real

PGlite usa una sola conexión, así que el bloqueo entre transacciones simultáneas solo se podía probar contra un PostgreSQL real. Hubo que resolver dos problemas de conexión:

- **IPv6.** La conexión directa a la base de staging solo funciona por IPv6, y la red usada no lo tenía. Se usó el *pooler* de conexiones de Supabase.
- **Pocas conexiones.** El pooler gratuito admite pocas conexiones a la vez, así que la prueba se limitó a 10 simultáneas. Las 20 operaciones igual compiten entre sí.
- **Rechazos confundibles.** Además, la prueba se endureció para distinguir un rechazo por stock de un error de conexión. Si no, un corte de red podía pasar por un rechazo correcto.

**Resultado:**

- 20 salidas de 1 unidad sobre 10 en stock dieron 10 registradas, 10 rechazadas por stock insuficiente y saldo 0.
- La misma operación enviada 10 veces en paralelo quedó registrada una sola vez.
- La prueba borró sus datos, y se verificó que no quedara ninguna fila en las 39 tablas con datos de empresas.

## 7. Ajustes por el uso

Usar el sistema con datos de demostración mostró dos problemas en los gráficos.

**El gráfico desaparecía.** Lo informó el autor: al pasar a "Ver tabla" y volver a "Ver gráfico", el gráfico no volvía a dibujarse.

- **Causa:** el componente seguía midiendo el contenedor viejo, ya eliminado, que medía 0 de ancho.
- **Arreglo:** el componente ahora mide cada contenedor nuevo, y la prueba que lo cubre falla con el código anterior.
- **Mejoras de paso:** la tabla ocupa el mismo alto que el gráfico, su encabezado queda fijo y "Más vendidos" muestra el nombre del producto.

**El día en curso parecía una caída.** El último punto del gráfico de ventas caía casi a 0, porque el día todavía no terminó.

- **Línea:** ahora los períodos sin terminar van punteados, con un punto hueco y una nota debajo.
- **Primera semana:** en la vista semanal aparecía el mismo problema, porque el rango empieza a mitad de semana. Ahora se marca como incompleta.
- **Finanzas:** el mes en curso se muestra como una columna tenue con borde punteado.

## Dónde quedó

- **Staging:** publicado y probado con cuentas reales.
- **Pruebas:** 192 automáticas aprobadas, más 2 de concurrencia contra la base real.
- **Producción:** no está desplegada. Necesita un proyecto propio de Supabase, un servicio de correo y, opcionalmente, un dominio.
- **Pendiente:** la primera mejora es la verificación en dos pasos, que Supabase ya admite pero la app no ofrece todavía. El resto de lo pendiente está en el [README](../README.md#estado).

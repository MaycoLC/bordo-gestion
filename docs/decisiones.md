# Decisiones técnicas

Cada decisión importante del proyecto, con su motivo. Algunas resolvieron un problema concreto y otras se tomaron por conveniencia. Cuando hubo una alternativa evaluada y descartada, figura en el motivo. El orden en que se tomaron está en la [Historia del proyecto](historia.md).

## Arquitectura

| Decisión | Por qué |
|---|---|
| SPA con Vite, sin renderizado en servidor | La app vive detrás de un login: no necesita SEO ni HTML generado en el servidor. Una SPA estática es la opción más simple y barata de servir. Next.js o Remix habrían sumado un servidor sin beneficio |
| Cloudflare Workers con Static Assets en lugar de Pages | Un único Worker sirve la app y agrega una política de seguridad de contenido (CSP) con la URL de Supabase de cada entorno. También limita los pedidos a `/api/*` y expone un chequeo de salud. Pages no ofrece el límite de pedidos ni la CSP por entorno sin Functions |
| Toda la lógica crítica en PostgreSQL | El navegador no es una frontera de seguridad: cualquiera puede llamar a la API sin pasar por la interfaz. Las reglas viven donde están los datos, y la app y cualquier integración cumplen las mismas |
| Sin servidor de API propio: PostgREST de Supabase más funciones RPC | Una sola fuente de reglas (RLS y funciones) en lugar de duplicarlas en otro servicio |
| La clave de servicio solo en la Edge Function y en scripts locales | Esa clave ignora RLS. El navegador solo conoce la URL de Supabase y la clave pública |
| Invitaciones por enlace; el email es opcional | El sistema funciona sin proveedor de correo: el enlace se copia y se comparte. El envío por email (Edge Function con Resend) queda listo para activar |

## Datos y seguridad

| Decisión | Por qué |
|---|---|
| RLS en todas las tablas desde la primera migración | Era una regla del pedido. Una prueba verifica que ninguna tabla de `public` quede sin RLS |
| Claves foráneas compuestas `(organization_id, id)` | RLS filtra lo que cada usuario ve, pero una clave foránea simple aceptaría el identificador de un registro de otra empresa. La compuesta lo impide en la base misma |
| Funciones auxiliares en un esquema `private` que la API no expone | No se pueden invocar desde afuera. Las que corren con privilegios elevados (`SECURITY DEFINER`) fijan `search_path` vacío y nombres calificados, para que nadie las desvíe con objetos propios |
| Funciones nuevas cerradas por defecto | PostgreSQL deja ejecutable para cualquiera (`PUBLIC`) toda función nueva. Se detectó en la verificación y se cerró con una migración y una prueba |
| Permisos por columna en las tablas que se editan directo | Costos, aprobaciones y plazos legales no se pueden cambiar con una escritura directa a la API |
| Movimientos de stock inmutables; saldos solo por funciones | Cada cambio de existencia deja un movimiento con el saldo resultante. Un trigger rechaza cualquier cambio de saldo hecho por fuera, incluso con la clave de servicio |
| Bloqueo de fila (`select … for update`) y clave de idempotencia en cada operación de stock | Evitan vender dos veces la última unidad y duplicar un movimiento por un reintento o un doble clic |
| Tokens de invitación de 256 bits guardados solo como hash SHA-256, de un solo uso y con vencimiento | Si alguien leyera la tabla, los tokens no le servirían |
| Nadie otorga un permiso que no tiene ni asigna un rol superior al suyo | Evita la escalada de privilegios a través de la gestión de roles. El rol Administrador es fijo |
| Superadministrador de plataforma sin acceso a los datos de negocio | Puede suspender empresas, pero no leer su información (mínimo privilegio) |
| Buckets de archivos privados, rutas por empresa, sin SVG y con URLs firmadas de corta duración | Los archivos no tienen dirección pública. SVG se excluye porque puede contener scripts |
| La auditoría registra que cambió un dato personal, no su valor | Trazabilidad sin copiar datos personales a otra tabla |
| Datos de demostración marcados con `is_demo` | Se cargan y se borran completos. Las funciones de borrado rechazan las empresas reales |
| La app se niega a arrancar si detecta una clave de servicio en su configuración | Corta el error más grave posible antes de que llegue al navegador |
| Errores de negocio con un código estable y un mensaje claro en español | La interfaz explica qué pasó sin mostrar detalles internos de la base |

## Interfaz

| Decisión | Por qué |
|---|---|
| TanStack Query para los datos del servidor | Caché, reintentos, invalidación y estados de carga y error iguales en toda la app, en lugar de manejarlos a mano en cada pantalla |
| React Hook Form con Zod | Validación inmediata en el navegador para la experiencia. La base vuelve a validar todo con restricciones y funciones |
| Gráficos SVG propios | Evitan una librería de más de 100 KB. Siguen reglas de visualización: color por función, tooltip con teclado, tabla alternativa y paleta comprobada para daltonismo |
| Tipografía servida desde el propio dominio | Sin pedidos a Google Fonts: la IP de cada usuario no viaja a terceros y la CSP puede ser más estricta |
| Exportación CSV con BOM UTF-8 e impresión a PDF | Excel abre el CSV directo. Una librería de Excel habría sumado peso y otra licencia que revisar |
| Lectura de códigos de barras con la API del navegador, con alternativa | Safari en iOS no la ofrece: la app lo detecta y deja el ingreso manual o con lector USB, que funciona como teclado |
| Exportaciones por páginas con orden estable | La API corta cada respuesta en 1000 filas sin avisar. Las exportaciones piden por páginas hasta 20 000 filas; si hay más, la interfaz lo dice |
| Reglas de tipos y tamaños de archivo en un solo módulo | Se encontró en staging que la app y el almacenamiento aceptaban tipos distintos. Ahora una prueba compara ambas reglas |
| Períodos en curso marcados en los gráficos | El día, la semana o el mes que todavía no terminó se veía como una caída. Ahora se dibuja punteado y con una nota |
| Cierre de sesión por inactividad, configurable por empresa | Protege los equipos compartidos, y se sincroniza entre pestañas |

## Pruebas

| Decisión | Por qué |
|---|---|
| PGlite para probar la base | Al empezar no había Docker ni credenciales. PostgreSQL en WebAssembly prueba RLS, triggers y funciones con el mismo SQL que va a producción, sin servidor |
| Una capa que imita lo mínimo de Supabase (`auth`, roles, Storage) | Permite aplicar las migraciones reales sin cambios |
| Las pruebas actúan como un usuario autenticado contra tablas y funciones | Lo que se verifica es el control del servidor, no un filtro de la pantalla |
| Datos de prueba creados con las mismas funciones que usa la app | Los miembros de cada rol entran por invitaciones reales, no por inserciones directas |
| Concurrencia en una suite aparte, contra PostgreSQL real | PGlite usa una sola conexión y no puede reproducir dos transacciones simultáneas |
| Cada error encontrado deja una prueba que lo reproduce | La prueba falla con el código anterior: el error no puede volver sin que se note |
| Revisión visual con un backend simulado | Se pudo revisar cada pantalla en el navegador antes de tener credenciales de Supabase |

## Infraestructura y operación

| Decisión | Por qué |
|---|---|
| Supabase en la región São Paulo | Es la más cercana a la Argentina. La Ley 25.326 restringe transferir datos a países sin protección adecuada, así que conviene una región cercana y declararlo en la política de privacidad |
| Unir dos proyectos personales anteriores para liberar un lugar | El plan gratuito de Supabase admite dos proyectos activos. Se hizo con copia de seguridad previa |
| Migraciones aplicadas una por una con el conector de Supabase | No había CLI configurada. El historial de staging quedó con otra numeración, y está documentado cómo alinearlo antes de usar la CLI |
| Comparar una "firma" del esquema de staging con la de las pruebas | Confirma que lo probado es lo publicado. Las únicas diferencias venían de las versiones de PostgreSQL (19 en PGlite, 17 en staging) y desaparecieron al normalizarlas |
| La URL de Supabase de staging, fija en la configuración del Worker | Es pública por diseño (la conoce el navegador). Fijarla evita publicar sin ella |
| *Pooler* de conexiones y 10 conexiones simultáneas para la prueba de concurrencia | La conexión directa a la base solo funciona por IPv6, y el pooler gratuito admite pocas conexiones. Con 10, las 20 operaciones igual compiten entre sí |
| Versiones mayores estables de las dependencias | Vite 7, React Router 7, TypeScript 5.9 y Vitest 3, en lugar de las recién publicadas. Actualizar es una tarea aparte, con todas las pruebas como red |
| Configuración de Auth estricta | Contraseña de 10 caracteres o más con letras y números, doble confirmación al cambiar el email, sesión reciente para cambiar la contraseña y detección de reutilización de tokens |

## Alcance

| Decisión | Por qué |
|---|---|
| Sin facturación fiscal ni contabilidad | Quedaron fuera del alcance. Los pedidos, presupuestos y movimientos de caja son comprobantes internos |
| Páginas legales como plantillas | Tenerlas no vuelve conforme a la aplicación: requieren datos del titular y revisión profesional |
| Siete roles por defecto en lugar de nueve | Como cada empresa puede crear y editar roles, alcanza con un conjunto base más chico |
| Textos solo en español | El idioma de cada empresa ajusta los formatos de números, fechas y moneda; traducir la interfaz queda como mejora |

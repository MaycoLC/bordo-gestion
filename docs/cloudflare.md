# Cloudflare: hosting y despliegue

La app se publica como **un Worker de Cloudflare con Static Assets**, configurado en `wrangler.jsonc`. El Worker cumple tres funciones:

- sirve la SPA ya construida;
- agrega las cabeceras de seguridad, con la URL de Supabase de cada entorno;
- atiende `/api/*` con límite de pedidos.

## Por qué un Worker

Un hosting estático alcanzaba para servir los archivos, pero no permitía armar la política de seguridad de contenido (CSP) según el entorno. El Worker resuelve eso con muy poco código:

- arma la CSP en cada respuesta, permitiendo solo el proyecto de Supabase que corresponde;
- agrega el resto de las cabeceras;
- expone un endpoint de salud y otro para recibir reportes de violaciones de la CSP.

El Worker no tiene secretos y no toca datos: el navegador habla directamente con Supabase, y ahí es donde se aplican los permisos.

## Entornos

`wrangler.jsonc` define dos Workers: producción y `bordo-gestion-staging`. Cada uno tiene sus propias variables públicas y su propio espacio de límite de pedidos. Hoy solo staging está publicado (ver el [README](../README.md#estado)).

| Variable | Secreta | Uso |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_APP_NAME`, `VITE_OWNER_NAME`, `VITE_INVITE_EMAILS` | No: Vite las incrusta en el bundle al construir | Configuración del frontend |
| `SUPABASE_URL` | No | Origen permitido en la CSP (`connect-src`, `img-src`) |
| `APP_ENV` | No | Se informa en `/api/health` |

La CSP **falla cerrada**: si `SUPABASE_URL` queda vacía o no es HTTPS, el navegador no puede conectarse a ningún Supabase y `/api/health` responde `supabaseConfigured: false`. Además, la app se niega a arrancar si detecta una clave de servicio en lugar de la pública.

## Rutas del Worker

| Ruta | Método | Respuesta |
|---|---|---|
| `/api/health` | GET, HEAD | `{ status, environment, supabaseConfigured, time }` |
| `/api/csp-report` | POST (≤ 16 KB) | 204. Registra la violación sin query strings ni tokens |
| `/api/*` (otra) | — | 404 JSON |
| `/assets/*` | GET, HEAD | Archivo con hash, `Cache-Control: public, max-age=31536000, immutable` |
| Cualquier otra | GET, HEAD | `index.html` (fallback de la SPA) con `Cache-Control: no-cache` |
| Cualquier otra | POST, PUT, DELETE… | 405 |

`/invitacion/*`, `/restablecer` y `/recuperar` se sirven con `Cache-Control: no-store` y `Referrer-Policy: no-referrer`, porque llevan tokens de un solo uso.

## Límite de pedidos

Workers Rate Limiting limita `/api/*` a 60 pedidos por minuto por IP y ruta. Al exceder, responde 429 con `Retry-After`. Producción y staging usan espacios de conteo distintos.

El tráfico hacia Supabase (Auth, REST, Storage) va directo del navegador a Supabase, y lo limitan los límites propios de ese servicio.

## Cabeceras de seguridad

El Worker las agrega a cada respuesta (`worker/app.ts`) y una suite de pruebas las verifica:

| Cabecera | Valor |
|---|---|
| `Content-Security-Policy` | `default-src 'self'`; `script-src 'self'`; `style-src 'self'`; `img-src 'self' data: blob: <supabase>`; `connect-src 'self' <supabase> wss://<supabase>`; `font-src 'self'`; `frame-ancestors 'none'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; reporte a `/api/csp-report` |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` (solo sobre HTTPS) |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `DENY` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` |
| `Permissions-Policy` | Cámara solo para el propio sitio (lector de códigos); micrófono, geolocalización y pagos desactivados |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` |

No hay scripts ni estilos en línea, así que la CSP no necesita `unsafe-inline`. Las fuentes se sirven desde el propio dominio. HSTS no incluye `preload` a propósito: es difícil de revertir y conviene sumarlo solo con un dominio propio cuyos subdominios sirvan HTTPS.

## Observabilidad

- Los logs del Worker quedan en Cloudflare. Solo se registran violaciones de CSP, sin datos sensibles.
- Los errores inesperados del navegador se envían a la base con una función RPC y llegan como notificación a quienes administran la organización.
  - Se deduplican por hora.
  - El mensaje se recorta y la ruta se sanea, sin query string ni tokens.

## Lo que se verificó en staging

- `/api/health` responde con `supabaseConfigured: true`.
- La CSP solo permite la URL del proyecto de Supabase de staging.
- Están presentes HSTS y `X-Frame-Options: DENY`.
- Las rutas de la SPA responden 200 y una ruta desconocida de `/api/*` responde 404.
- Los assets llevan caché inmutable.
- En el navegador:
  - no hay errores de consola;
  - Supabase es alcanzable;
  - la CSP bloquea cualquier otro origen.

## Despliegues y compatibilidad con la base

Cloudflare guarda cada versión del Worker y permite volver a una anterior. Pero ese rollback revierte el Worker y los archivos estáticos, **no la base de datos**. Por eso las migraciones siguen un principio de compatibilidad hacia atrás:

1. primero se agregan columnas o funciones;
2. después el frontend empieza a usarlas;
3. recién en un despliegue posterior se quita lo viejo.

## Para producción

Lo que queda planificado para el entorno de producción, y que no aplica a staging en `workers.dev`:

- un dominio propio, con DNS y certificado administrados por Cloudflare;
- TLS en modo estricto, con versión mínima 1.2;
- reglas administradas del WAF y protección contra bots en el borde;
- un SMTP propio en Supabase, con SPF, DKIM y DMARC del dominio;
- revisión profesional de las páginas legales y los datos reales del titular.

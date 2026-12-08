# Registro de dependencias

Criterio: pocas dependencias, mantenidas, con licencias permisivas compatibles con un producto comercial cerrado. Cada una tiene un motivo; si no lo tiene, no entra.

Versiones instaladas en diciembre de 2026; las exactas están en `package-lock.json`. Un script propio genera el inventario de licencias de todo lo que viaja en el bundle: lo escribe en `THIRD_PARTY_NOTICES.md` y la app lo muestra en `/legal/licencias`.

## Producción (viajan en el bundle)

| Paquete | Versión | Licencia | Para qué | Alternativa descartada |
|---|---|---|---|---|
| react, react-dom | 19.3.1 | MIT | Interfaz | — |
| react-router | 7.18.7 | MIT | Rutas anidadas, carga diferida, breadcrumbs | — |
| @tanstack/react-query | 5.108.4 | MIT | Caché, reintentos e invalidación de datos del servidor | Estado manual con efectos |
| @supabase/supabase-js | 2.120.0 | MIT | Auth, PostgREST, Storage, Realtime, Functions | Cliente HTTP propio |
| react-hook-form | 7.92.0 | MIT | Formularios sin re-render por tecla | Formik (más pesado) |
| @hookform/resolvers | 5.9.2 | MIT | Conecta Zod con los formularios | — |
| zod | 4.6.7 | MIT | Validación de formularios y de respuestas | Validación a mano |
| lucide-react | 1.87.0 | ISC | Iconos (un solo set, importados por ícono) | Varios sets mezclados |
| @fontsource-variable/instrument-sans | 5.3.0 | OFL-1.1 | Tipografía servida desde el propio dominio | Google Fonts (pedido a terceros, CSP más amplia) |

Dependencias transitivas de producción (cookie, set-cookie-parser, scheduler, tslib, iceberg-js, módulos de @supabase y @tanstack, @standard-schema/utils): MIT o 0BSD. Detalle y textos completos en `THIRD_PARTY_NOTICES.md`.

**Sin librería de gráficos**: los gráficos son componentes SVG propios (`src/components/charts`). **Sin librería XLSX**: la exportación es CSV con BOM UTF-8, que Excel abre directo; PDF por la vista de impresión del navegador.

## Desarrollo (no viajan en el bundle)

| Paquete | Versión | Licencia | Para qué |
|---|---|---|---|
| vite | 7.3.8 | MIT | Servidor de desarrollo y build |
| @vitejs/plugin-react | 5.2.0 | MIT | JSX y Fast Refresh |
| typescript | 5.9.3 | Apache-2.0 | Tipado estricto |
| tailwindcss, @tailwindcss/vite | 4.3.5 | MIT | Estilos con tokens propios |
| eslint, @eslint/js | 9.39.5 | MIT | Lint, incluidas reglas anti-XSS |
| typescript-eslint | 8.74.0 | MIT | Lint de TypeScript |
| eslint-plugin-react-hooks | 5.2.0 | MIT | Reglas de hooks |
| globals | 16.5.0 | MIT | Globales por entorno para ESLint |
| vitest | 3.2.7 | MIT | Pruebas unitarias, de componentes, de base y del Worker |
| @testing-library/react, jest-dom, user-event | 16.3.3 / 6.9.1 / 14.6.14 | MIT | Pruebas de componentes como las usa una persona |
| jsdom | 26.1.0 | MIT | DOM para pruebas de componentes |
| @electric-sql/pglite | 0.6.1 | Apache-2.0 | PostgreSQL real en WASM para probar migraciones y RLS sin servidor |
| postgres | 3.4.10 | Unlicense | Cliente para la prueba de concurrencia contra una base real |
| wrangler | 4.171.0 | MIT OR Apache-2.0 | Desarrollo y despliegue del Worker |
| @cloudflare/workers-types | 5.20261202.1 | MIT OR Apache-2.0 | Tipos del runtime de Workers |
| @types/node, @types/react, @types/react-dom | 22 / 19 / 19 | MIT | Tipos |

## Servicios externos

| Servicio | Uso | Obligatorio |
|---|---|---|
| Supabase | Base, Auth, Storage, Realtime, Edge Functions | Sí |
| Cloudflare Workers | Hosting, CDN, cabeceras, rate limiting | Sí (o cualquier hosting estático que permita las mismas cabeceras) |
| Resend | Envío de invitaciones por email | No |

## Recursos gráficos

- Logotipo y favicon (`public/favicon.svg`): diseño original del proyecto.
- Iconos: Lucide (ISC). Tipografía: Instrument Sans (SIL Open Font License 1.1).
- No se usan imágenes, logotipos ni marcas de terceros. Las imágenes de productos las sube cada organización y son su responsabilidad.

## Política de actualización

- Antes de cada despliegue se revisa `npm audit` sobre las dependencias de producción.
- Las versiones mayores nuevas (Vite 8, React Router 8, TypeScript 7, Vitest 5) se adoptan en un cambio aparte, con la suite completa en verde.
- Una dependencia nueva necesita cuatro cosas:
  - un motivo;
  - una licencia compatible: MIT, ISC, BSD, Apache-2.0, u OFL para fuentes;
  - mantenimiento activo;
  - el inventario de licencias regenerado.
- Las licencias copyleft fuertes (GPL, AGPL) no entran al bundle.

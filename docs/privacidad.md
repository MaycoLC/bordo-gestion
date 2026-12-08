# Privacidad y protección de datos personales

Marco de referencia: **Ley 25.326** de Protección de Datos Personales, su **Decreto reglamentario 1558/2001** y las disposiciones de la **Agencia de Acceso a la Información Pública (AAIP)**, autoridad de control.

> Este documento describe qué herramientas ofrece el sistema. **Tenerlas no vuelve conforme a quien lo usa.** El cumplimiento depende de cómo cada organización trate los datos, de sus contratos y de su registro ante la AAIP cuando corresponda. Las páginas legales incluidas son plantillas que requieren la revisión de un profesional antes de publicarse.

## 1. Roles

| Rol | Quién |
|---|---|
| Responsable de la base de datos de clientes, proveedores y empleados | Cada organización que usa el sistema. Se identifica en Configuración → Empresa (`data_controller_name`, `data_controller_contact`) |
| Encargado del tratamiento (presta el servicio) | Quien opere una instalación del sistema (`VITE_OWNER_NAME`). Le correspondería firmar un acuerdo de tratamiento con cada organización cliente |
| Subencargados | Supabase (base, autenticación y archivos), Cloudflare (CDN y hosting) y, si se activa, Resend (envío de invitaciones) |

## 2. Qué datos personales trata el sistema

| Dato | Titular | Dónde | Finalidad |
|---|---|---|---|
| Email, nombre, teléfono | Usuarios | Supabase Auth, `user_profiles` | Cuenta, acceso y trazabilidad de operaciones |
| Fecha de último acceso, autoría de cambios | Usuarios | `organization_members`, `audit_logs` | Seguridad y auditoría |
| Nombre, documento, email, teléfono, dirección | Clientes y contactos | `customers`, `customer_contacts` | Gestión comercial |
| Notas de interacción | Clientes | `customer_interactions` | Seguimiento comercial |
| Datos de contacto | Proveedores (personas humanas) | `suppliers` | Compras |
| Archivos adjuntos | Variable | Storage `documents` | Respaldo de operaciones |

El sistema no está pensado para datos sensibles (art. 2 de la Ley 25.326): no tiene campos para ellos, y las políticas incluidas piden no cargarlos en notas ni adjuntos.

## 3. Herramientas del sistema

### Información y consentimiento
- Política de privacidad y términos en `/legal/privacidad` y `/legal/terminos`, versionados (`src/app/legal.ts`).
- Cada usuario debe aceptar la versión vigente para usar la app. La aceptación queda registrada con usuario, documento, versión y fecha (`policy_acceptances`). Cambiar la versión obliga a aceptar de nuevo.
- El sitio no usa cookies de seguimiento ni analítica de terceros. Solo guarda en el navegador la sesión de Supabase y preferencias de la interfaz (organización elegida, menú colapsado, último uso para el cierre por inactividad). Se detalla en `/legal/privacidad`.

### Derechos de los titulares (arts. 14 a 16)

Configuración → Datos personales (`privacy.manage`), y cada usuario en Mi cuenta → Privacidad:

| Derecho | Plazo que calcula el sistema | Herramienta |
|---|---|---|
| Acceso | 10 días corridos | El usuario descarga sus datos en JSON (`export_my_data`). Para clientes, se consulta la ficha y se responde |
| Rectificación y actualización | 5 días hábiles | Edición de la ficha o del perfil |
| Supresión | 5 días hábiles | `anonymize_customer`: anonimiza la ficha del cliente, borra sus contactos y el texto de sus interacciones (el asunto se conserva) y mantiene los documentos comerciales sin datos identificatorios. La app borra además sus adjuntos del CRM si quien resuelve tiene `customers.write`; si no, quedan para borrarlos a mano |
| Confidencialidad | 5 días hábiles | Registro y seguimiento de la solicitud |

- El vencimiento se calcula en la base al registrar la solicitud y **no se puede modificar**. La fecha de recepción no puede ser futura ni cambiarse después.
- Los días hábiles excluyen sábados y domingos, **no los feriados**: el vencimiento puede quedar antes que el legal, nunca después.
- Las solicitudes vencidas se resaltan en la lista.

### Seguridad (art. 9)
Aislamiento por organización, permisos por rol, cifrado en tránsito (TLS) y en reposo (Supabase), auditoría y cierre de sesión por inactividad. El detalle está en [seguridad.md](seguridad.md).

### Auditoría sin exponer datos
El registro de auditoría guarda qué cambió y quién lo hizo. En campos con datos personales o secretos registra que el campo cambió, no su valor (`private.audit_redact`).

### Conservación
Cada organización declara su plazo de conservación en Configuración (`data_retention_months`, entre 12 y 600 meses; por defecto 120). **El sistema no borra datos automáticamente al cumplirse el plazo**: la depuración la decide y ejecuta cada organización, por ejemplo anonimizando clientes inactivos. Un proceso programado de depuración quedó como mejora pendiente (ver el [README](../README.md#estado)).

### Datos de demostración
Las organizaciones demo (`is_demo`) contienen solo datos ficticios con dominios `example.com`, y la interfaz las identifica como demostración.

## 4. Transferencia internacional

Supabase y Cloudflare procesan datos fuera de Argentina según la región elegida. El art. 12 de la Ley 25.326 restringe la transferencia a países sin protección adecuada, y la Disposición 60-E/2016 de la entonces DNPDP (hoy AAIP) aprobó cláusulas contractuales modelo para esos casos. Por eso la base de staging está en la región de São Paulo, la más cercana. La normativa vigente, los acuerdos de tratamiento de cada proveedor y la mención en la política de privacidad se tendrían que revisar al publicar una instalación real.

## 5. Lo que el sistema no resuelve por sí solo

Hay obligaciones que dependen de quien opere el sistema y no del software:

- completar los datos reales del titular, el contacto y las finalidades en las páginas legales (`src/features/legal/documents.tsx`), con revisión de un abogado;
- que cada organización indique su responsable de datos y su contacto;
- evaluar la inscripción de las bases en el Registro Nacional de Bases de Datos de la AAIP;
- firmar acuerdos de tratamiento con Supabase, Cloudflare y, si se usa, el proveedor de correo;
- definir un procedimiento interno para responder las solicitudes dentro del plazo;
- definir el plazo de conservación y cómo se depuran los datos vencidos.

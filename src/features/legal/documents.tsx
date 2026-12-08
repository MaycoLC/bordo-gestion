import type { ReactNode } from 'react';
import { LEGAL_VERSIONS } from '@/app/legal';
import { env } from '@/lib/env';

/**
 * MODELOS de documentos legales. Son un punto de partida redactado con
 * criterios de la Ley 25.326, el Decreto 1558/2001 y la Ley 11.723, pero NO
 * constituyen asesoramiento legal ni garantizan cumplimiento: deben ser
 * revisados y completados por un profesional antes de usarse en producción.
 * Los datos entre corchetes los completa el titular del servicio.
 */

export interface LegalSection {
  title: string;
  body: ReactNode;
}

export interface LegalDocument {
  title: string;
  version?: string;
  summary: string;
  sections: LegalSection[];
}

const owner = () => env.ownerName || '[Nombre o razón social del titular]';
const app = () => env.appName;

export const AAIP_NOTICE =
  'El titular de los datos personales tiene la facultad de ejercer el derecho de acceso a los mismos en forma gratuita a intervalos no inferiores a seis meses, salvo que se acredite un interés legítimo al efecto conforme lo establecido en el artículo 14, inciso 3 de la Ley Nº 25.326. La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley Nº 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de protección de datos personales.';

export function getDocuments(): Record<string, LegalDocument> {
  return {
    privacidad: {
      title: 'Política de privacidad',
      version: LEGAL_VERSIONS.privacy_policy,
      summary: `Qué datos personales trata ${app()}, para qué, con quién se comparten y cómo ejercer tus derechos.`,
      sections: [
        {
          title: '1. Quién es responsable',
          body: (
            <>
              <p>
                Responsable de los datos de las cuentas de usuario: {owner()}, CUIT [completar], con domicilio en [completar], contacto [email de
                privacidad].
              </p>
              <p>
                Cada organización que usa el sistema es responsable de los datos personales que carga (por ejemplo, de sus clientes, proveedores o
                empleados). Respecto de esos datos, {owner()} actúa como prestador de servicios de tratamiento por cuenta de la organización (art. 25 de
                la Ley 25.326) y solo los trata para operar el sistema según sus instrucciones.
              </p>
            </>
          ),
        },
        {
          title: '2. Qué datos tratamos',
          body: (
            <ul>
              <li>De tu cuenta: nombre, email, teléfono (opcional) y contraseña (guardada solo como hash por el proveedor de autenticación).</li>
              <li>De uso y seguridad: fecha de último acceso, registro de auditoría de las acciones realizadas, errores técnicos sin datos personales.</li>
              <li>Cargados por las organizaciones: datos de contacto de clientes, proveedores y contactos comerciales, e historial de operaciones.</li>
            </ul>
          ),
        },
        {
          title: '3. Para qué los usamos',
          body: (
            <p>
              Para darte acceso, operar las funciones que usa tu organización, mantener la seguridad y la trazabilidad de las operaciones, y cumplir
              obligaciones legales. No vendemos datos ni los usamos para publicidad. El tratamiento se basa en tu consentimiento y en la relación
              contractual con tu organización (art. 5 de la Ley 25.326).
            </p>
          ),
        },
        {
          title: '4. Con quién se comparten',
          body: (
            <>
              <p>Con proveedores de infraestructura que actúan por nuestra cuenta, bajo obligaciones de confidencialidad y seguridad:</p>
              <ul>
                <li>Supabase (base de datos, autenticación y almacenamiento de archivos), en la región [completar].</li>
                <li>Cloudflare (alojamiento de la aplicación, red de distribución y protección).</li>
              </ul>
              <p>
                Estos servicios pueden implicar transferencias internacionales de datos. El responsable debe verificar que se realicen con las garantías
                del art. 12 de la Ley 25.326 y la normativa de la AAIP (por ejemplo, cláusulas contractuales modelo). No se ceden datos a otros
                terceros salvo obligación legal u orden judicial.
              </p>
            </>
          ),
        },
        {
          title: '5. Tus derechos',
          body: (
            <>
              <p>
                Podés pedir acceso a tus datos, su rectificación, actualización o supresión, y su confidencialidad. Desde <strong>Mi cuenta</strong>{' '}
                podés descargar tus datos y registrar una solicitud; también podés escribir a [email de privacidad].
              </p>
              <p>
                Plazos legales: el acceso se responde dentro de los 10 días corridos y la rectificación, actualización o supresión dentro de los 5 días
                hábiles desde que se recibe el pedido (arts. 14 y 16 de la Ley 25.326). La supresión puede no proceder cuando existan obligaciones
                legales de conservación; en ese caso se informa el motivo.
              </p>
              <p className="rounded-[var(--radius-control)] border border-line bg-mist p-3 text-[13px]">{AAIP_NOTICE}</p>
            </>
          ),
        },
        {
          title: '6. Seguridad',
          body: (
            <p>
              Aplicamos controles técnicos y organizativos: conexiones cifradas, aislamiento de datos por organización en la base de datos, permisos por
              rol con mínimo privilegio, archivos privados con acceso autorizado, registro de auditoría y copias de seguridad del proveedor. Ningún
              sistema es infalible; si detectamos un incidente que afecte tus datos te lo vamos a informar.
            </p>
          ),
        },
        {
          title: '7. Conservación',
          body: (
            <p>
              Los datos de la cuenta se conservan mientras esté activa. Los datos de operación se conservan según el plazo que configura cada
              organización y las obligaciones legales aplicables; vencido ese plazo se eliminan o anonimizan.
            </p>
          ),
        },
        {
          title: '8. Almacenamiento local y cookies',
          body: (
            <p>
              La aplicación guarda en tu navegador solo lo necesario para funcionar: la sesión, la organización activa y preferencias de la interfaz.
              No usamos cookies de publicidad ni de seguimiento de terceros.
            </p>
          ),
        },
        {
          title: '9. Cambios',
          body: (
            <p>
              Si cambiamos esta política publicaremos la nueva versión con su fecha y te pediremos que la aceptes antes de seguir usando el sistema.
            </p>
          ),
        },
      ],
    },
    terminos: {
      title: 'Términos y condiciones de uso',
      version: LEGAL_VERSIONS.terms,
      summary: `Reglas para usar ${app()}: cuentas, uso aceptable, datos y responsabilidades.`,
      sections: [
        {
          title: '1. Objeto',
          body: (
            <p>
              {app()} es un sistema de gestión de inventario, compras, ventas, clientes y finanzas internas provisto por {owner()}. Al crear una cuenta o
              usar el sistema aceptás estos términos.
            </p>
          ),
        },
        {
          title: '2. Cuentas y acceso',
          body: (
            <p>
              Cada cuenta es personal. Sos responsable de mantener la confidencialidad de tu contraseña y de las acciones realizadas con tu cuenta. Los
              administradores de cada organización deciden quién accede y con qué permisos, y pueden suspender accesos.
            </p>
          ),
        },
        {
          title: '3. Uso aceptable',
          body: (
            <ul>
              <li>No intentar acceder a datos de otras organizaciones ni eludir controles de seguridad.</li>
              <li>No cargar contenido ilícito, malicioso o que infrinja derechos de terceros.</li>
              <li>No usar el sistema para enviar comunicaciones no solicitadas.</li>
            </ul>
          ),
        },
        {
          title: '4. Datos de la organización',
          body: (
            <p>
              La organización conserva la titularidad de los datos que carga y es responsable de contar con base legal para tratarlos, en particular los
              datos personales de sus clientes, proveedores y empleados. Puede exportarlos en cualquier momento desde los reportes.
            </p>
          ),
        },
        {
          title: '5. Documentos internos',
          body: (
            <p>
              Los pedidos, remitos, presupuestos y comprobantes que genera el sistema son documentos internos de gestión. <strong>No son facturas</strong>{' '}
              ni comprobantes fiscales y no reemplazan la facturación electrónica exigida por la autoridad tributaria.
            </p>
          ),
        },
        {
          title: '6. Disponibilidad',
          body: (
            <p>
              Trabajamos para que el servicio esté disponible y respaldado, pero puede haber interrupciones por mantenimiento o causas ajenas. [Completar
              nivel de servicio comprometido, si lo hubiera.]
            </p>
          ),
        },
        {
          title: '7. Propiedad intelectual',
          body: (
            <p>
              El software, su diseño y su documentación son obras protegidas por la Ley 11.723 y pertenecen a {owner()}, salvo los componentes de
              terceros, que se rigen por sus propias licencias (ver “Licencias de terceros”). Se otorga un derecho de uso no exclusivo e intransferible
              mientras dure la relación; no se permite copiar, descompilar ni redistribuir el software.
            </p>
          ),
        },
        {
          title: '8. Responsabilidad',
          body: (
            <p>
              [Completar con asesoramiento profesional: alcance y límites de responsabilidad, compatibles con la Ley 24.240 de Defensa del Consumidor
              cuando corresponda.]
            </p>
          ),
        },
        {
          title: '9. Ley aplicable',
          body: <p>Estos términos se rigen por las leyes de la República Argentina. [Completar jurisdicción.]</p>,
        },
      ],
    },
    titularidad: {
      title: 'Titularidad y derechos de autor',
      summary: 'Quién es titular del software y cómo se protege.',
      sections: [
        {
          title: 'Aviso de derechos',
          body: (
            <p>
              © {new Date().getFullYear()} {owner()}. Todos los derechos reservados. {app()} —su código fuente, su diseño de interfaz y su
              documentación— es una obra protegida por la Ley 11.723 de Propiedad Intelectual (con la incorporación expresa del software dispuesta por
              la Ley 25.036).
            </p>
          ),
        },
        {
          title: 'Registro',
          body: (
            <p>
              Se recomienda registrar la obra en la Dirección Nacional del Derecho de Autor y verificar en el INPI la disponibilidad del nombre comercial
              antes de su explotación. [Completar número de registro cuando exista.]
            </p>
          ),
        },
        {
          title: 'Componentes de terceros',
          body: (
            <p>
              El sistema usa bibliotecas de código abierto bajo licencias permisivas (MIT, ISC, 0BSD) y la tipografía Instrument Sans bajo SIL Open Font
              License 1.1. Su titularidad corresponde a sus autores; el detalle está en “Licencias de terceros”. No se usan imágenes, logotipos ni marcas
              de terceros.
            </p>
          ),
        },
      ],
    },
  };
}

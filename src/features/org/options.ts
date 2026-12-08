/** Opciones de configuración regional compartidas por el alta y la configuración. */
export const CURRENCIES = ['ARS', 'USD', 'UYU', 'CLP', 'PYG', 'BRL', 'EUR'] as const;

export const TIMEZONES = [
  'America/Argentina/Buenos_Aires',
  'America/Argentina/Cordoba',
  'America/Argentina/Mendoza',
  'America/Montevideo',
  'America/Santiago',
  'America/Asuncion',
  'America/Sao_Paulo',
  'America/Bogota',
  'America/Mexico_City',
  'Europe/Madrid',
] as const;

export const LOCALES = [
  { value: 'es-AR', label: 'Español (Argentina)' },
  { value: 'es-UY', label: 'Español (Uruguay)' },
  { value: 'es-CL', label: 'Español (Chile)' },
  { value: 'es-PY', label: 'Español (Paraguay)' },
  { value: 'es-CO', label: 'Español (Colombia)' },
  { value: 'es-MX', label: 'Español (México)' },
  { value: 'es-ES', label: 'Español (España)' },
  { value: 'pt-BR', label: 'Portugués (Brasil)' },
] as const;

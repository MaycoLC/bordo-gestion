/**
 * Punto de entrada del Worker (ver wrangler.jsonc). La lógica está en app.ts.
 */
import { handleRequest, type Env } from './app';

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
} satisfies ExportedHandler<Env>;

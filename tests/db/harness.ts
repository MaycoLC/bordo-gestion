/**
 * Arnés de pruebas de base de datos.
 *
 * Levanta un PostgreSQL real (PGlite, compilado a WASM) con el shim de
 * Supabase y TODAS las migraciones de supabase/migrations, en orden.
 * `as(user)` ejecuta consultas con el rol `authenticated` y los claims JWT
 * de ese usuario, exactamente como lo hace PostgREST: así se prueba el RLS
 * real, no una imitación.
 */
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const migrationsDir = join(root, 'supabase', 'migrations');

export interface TestUser {
  id: string;
  email: string;
}

export type Row = Record<string, unknown>;

export interface Session {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = Row>(sql: string, params?: unknown[]): Promise<T>;
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
}

export interface TestDb {
  db: PGlite;
  admin: Session;
  anon: Session;
  as(user: TestUser): Session;
  createUser(email: string, fullName?: string): Promise<TestUser>;
  close(): Promise<void>;
}

export function migrationFiles(): string[] {
  return readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
}

export async function applyMigrations(db: PGlite): Promise<void> {
  await db.exec(readFileSync(join(import.meta.dirname, 'supabase-shim.sql'), 'utf8'));
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
    } catch (error) {
      throw new Error(`Falló la migración ${file}: ${(error as Error).message}`);
    }
  }
}

/** Convierte args nombrados en una llamada `fn(p_x => $1, ...)`. */
function rpcSql(fn: string, args: Record<string, unknown>): { sql: string; params: unknown[] } {
  const keys = Object.keys(args);
  const params = keys.map((k) => {
    const value = args[k];
    // Arreglos de escalares van como arreglo SQL (text[], uuid[]), igual que PostgREST.
    if (Array.isArray(value) && value.every((v) => v === null || typeof v !== 'object')) return value;
    if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
      return JSON.stringify(value);
    }
    return value;
  });
  const named = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
  if (!/^[a-z_][a-z0-9_]*$/.test(fn)) throw new Error(`Nombre de función inválido: ${fn}`);
  // to_jsonb(r) devuelve objetos para tipos compuestos y el valor para escalares,
  // igual que la respuesta JSON de PostgREST.
  return { sql: `select to_jsonb(r) as result from public.${fn}(${named}) r`, params };
}

function makeSession(db: PGlite, prepare: string | null): Session {
  async function run<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    if (prepare) await db.exec(prepare);
    try {
      const result = await db.query<T>(sql, params);
      return result.rows;
    } finally {
      if (prepare) await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
    }
  }
  return {
    query: run,
    async one<T>(sql: string, params: unknown[] = []) {
      const rows = await run<T>(sql, params);
      if (rows.length !== 1) throw new Error(`Se esperaba 1 fila y llegaron ${rows.length}`);
      return rows[0];
    },
    async rpc<T>(fn: string, args: Record<string, unknown> = {}) {
      const { sql, params } = rpcSql(fn, args);
      const rows = await run<{ result: T }>(sql, params);
      return rows[0]?.result as T;
    },
  };
}

export async function createTestDb(): Promise<TestDb> {
  const db = new PGlite({ extensions: { pg_trgm } });
  await applyMigrations(db);

  return {
    db,
    admin: makeSession(db, null),
    anon: makeSession(
      db,
      `select set_config('request.jwt.claims', '{"role":"anon"}', false); set role anon;`,
    ),
    as(user: TestUser) {
      const claims = JSON.stringify({ sub: user.id, email: user.email, role: 'authenticated' }).replace(/'/g, "''");
      return makeSession(
        db,
        `select set_config('request.jwt.claims', '${claims}', false); set role authenticated;`,
      );
    },
    async createUser(email: string, fullName = email.split('@')[0]) {
      const res = await db.query<{ id: string }>(
        `insert into auth.users (email, raw_user_meta_data) values ($1, jsonb_build_object('full_name', $2::text)) returning id`,
        [email, fullName],
      );
      return { id: res.rows[0].id, email };
    },
    close: () => db.close(),
  };
}

/** Atrapa el error de una promesa y devuelve su mensaje (o falla si no hubo error). */
export async function errorOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('Se esperaba un error y la operación se completó.');
}

export function key(prefix = 'test'): string {
  return `${prefix}:${crypto.randomUUID()}`;
}

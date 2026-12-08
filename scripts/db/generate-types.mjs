#!/usr/bin/env node
/**
 * Genera src/types/database.ts con el mismo formato que `supabase gen types
 * typescript`, a partir de las migraciones aplicadas en PGlite.
 * Útil sin CLI ni proyecto. Con un proyecto real, preferí:
 *   npx supabase gen types typescript --project-id <ref> > src/types/database.ts
 */
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', '..');
const db = new PGlite({ extensions: { pg_trgm } });
await db.exec(readFileSync(join(root, 'tests', 'db', 'supabase-shim.sql'), 'utf8'));
for (const f of readdirSync(join(root, 'supabase', 'migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  await db.exec(readFileSync(join(root, 'supabase', 'migrations', f), 'utf8'));
}

const q = async (sql, params) => (await db.query(sql, params)).rows;

const enums = await q(`
  select t.typname as name, array_agg(e.enumlabel order by e.enumsortorder) as values
  from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public' group by t.typname order by t.typname`);
const enumNames = new Set(enums.map((e) => e.name));

const relations = await q(`
  select c.oid, c.relname as name, c.relkind as kind
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v') order by c.relname`);

const columns = await q(`
  select c.relname as rel, a.attname as name, a.attnum as num, t.typname as type, t.typcategory as cat,
         et.typname as elem, a.attnotnull as notnull, a.atthasdef as hasdef,
         a.attidentity <> '' as identity, a.attgenerated <> '' as generated
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_type t on t.oid = a.atttypid
  left join pg_type et on et.oid = t.typelem and t.typcategory = 'A'
  where n.nspname = 'public' and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped
  order by c.relname, a.attnum`);

const fks = await q(`
  select con.conname as name, src.relname as rel, dst.relname as ref,
         array(select a.attname from unnest(con.conkey) with ordinality k(n, i)
               join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n order by k.i) as cols,
         array(select a.attname from unnest(con.confkey) with ordinality k(n, i)
               join pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.n order by k.i) as refcols,
         exists (select 1 from pg_constraint u where u.conrelid = con.conrelid and u.contype in ('p', 'u')
                 and u.conkey::int[] @> con.conkey::int[] and u.conkey::int[] <@ con.conkey::int[]) as one_to_one
  from pg_constraint con
  join pg_class src on src.oid = con.conrelid join pg_namespace n on n.oid = src.relnamespace
  join pg_class dst on dst.oid = con.confrelid join pg_namespace dn on dn.oid = dst.relnamespace
  where con.contype = 'f' and n.nspname = 'public' and dn.nspname = 'public'
  order by src.relname, con.conname`);

const functions = await q(`
  select p.proname as name, p.proretset as retset, rt.typname as rettype, rt.typtype as rettypkind,
         rt.typrelid <> 0 as retcomposite,
         coalesce(p.proargnames, '{}') as argnames, coalesce(p.proargmodes::text[], '{}') as argmodes,
         array(select t.typname from unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) with ordinality a(oid, i)
               join pg_type t on t.oid = a.oid order by a.i) as argtypes,
         p.pronargs as nargs, p.pronargdefaults as ndefaults
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_type rt on rt.oid = p.prorettype
  where n.nspname = 'public' and p.prokind = 'f' and rt.typname <> 'trigger'
  order by p.proname`);

function tsType(type, elem) {
  if (elem) return `${tsType(elem)}[]`;
  if (type.startsWith('_')) return `${tsType(type.slice(1))}[]`;
  if (enumNames.has(type)) return `Database["public"]["Enums"]["${type}"]`;
  switch (type) {
    case 'int2': case 'int4': case 'int8': case 'float4': case 'float8': case 'numeric': case 'oid':
      return 'number';
    case 'bool': return 'boolean';
    case 'json': case 'jsonb': return 'Json';
    case 'void': return 'undefined';
    case 'record': return 'Record<string, unknown>';
    default: return 'string';
  }
}

const out = [];
out.push('// Generado por scripts/db/generate-types.mjs a partir de supabase/migrations. No editar a mano.');
out.push('export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];');
out.push('');
out.push('export type Database = {');
out.push('  __InternalSupabase: { PostgrestVersion: "12" };');
out.push('  public: {');

for (const section of ['Tables', 'Views']) {
  out.push(`    ${section}: {`);
  for (const rel of relations.filter((r) => (section === 'Tables' ? r.kind === 'r' : r.kind === 'v'))) {
    const cols = columns.filter((c) => c.rel === rel.name);
    out.push(`      ${rel.name}: {`);
    out.push('        Row: {');
    for (const c of cols) {
      const nullable = section === 'Views' || !c.notnull;
      out.push(`          ${c.name}: ${tsType(c.type, c.elem)}${nullable ? ' | null' : ''};`);
    }
    out.push('        };');
    if (section === 'Tables') {
      for (const mode of ['Insert', 'Update']) {
        out.push(`        ${mode}: {`);
        for (const c of cols) {
          if (c.generated || c.identity) {
            out.push(`          ${c.name}?: never;`);
            continue;
          }
          const optional = mode === 'Update' || c.hasdef || !c.notnull;
          out.push(`          ${c.name}${optional ? '?' : ''}: ${tsType(c.type, c.elem)}${c.notnull ? '' : ' | null'};`);
        }
        out.push('        };');
      }
    }
    const rels = fks.filter((f) => f.rel === rel.name);
    out.push('        Relationships: [');
    for (const f of rels) {
      out.push(
        `          { foreignKeyName: "${f.name}"; columns: [${f.cols.map((c) => `"${c}"`).join(', ')}]; isOneToOne: ${f.one_to_one}; referencedRelation: "${f.ref}"; referencedColumns: [${f.refcols.map((c) => `"${c}"`).join(', ')}] },`,
      );
    }
    out.push('        ];');
    out.push('      };');
  }
  out.push('    };');
}

out.push('    Functions: {');
const byName = new Map();
for (const fn of functions) byName.set(fn.name, fn);
for (const fn of byName.values()) {
  const inArgs = [];
  const outCols = [];
  fn.argtypes.forEach((type, i) => {
    const mode = fn.argmodes[i] ?? 'i';
    const name = fn.argnames[i];
    if (mode === 'i' || mode === 'b') inArgs.push({ name, type });
    if (mode === 'o' || mode === 't' || mode === 'b') outCols.push({ name, type });
  });
  const firstDefault = inArgs.length - fn.ndefaults;
  const args = inArgs.map((a, i) => `${a.name}${i >= firstDefault ? '?' : ''}: ${tsType(a.type)}`).join('; ');
  let ret;
  if (outCols.length) {
    ret = `{ ${outCols.map((c) => `${c.name}: ${tsType(c.type)}`).join('; ')} }[]`;
  } else if (fn.retcomposite) {
    ret = `Database["public"]["Tables"]["${fn.rettype}"]["Row"]${fn.retset ? '[]' : ''}`;
  } else {
    ret = `${tsType(fn.rettype)}${fn.retset ? '[]' : ''}`;
  }
  out.push(`      ${fn.name}: { Args: ${args ? `{ ${args} }` : 'Record<PropertyKey, never>'}; Returns: ${ret} };`);
}
out.push('    };');

out.push('    Enums: {');
for (const e of enums) out.push(`      ${e.name}: ${e.values.map((v) => `"${v}"`).join(' | ')};`);
out.push('    };');
out.push('    CompositeTypes: { [_ in never]: never };');
out.push('  };');
out.push('};');
out.push('');
out.push('type PublicSchema = Database["public"];');
out.push('export type Tables<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Row"];');
out.push('export type TablesInsert<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Insert"];');
out.push('export type TablesUpdate<T extends keyof PublicSchema["Tables"]> = PublicSchema["Tables"][T]["Update"];');
out.push('export type Views<T extends keyof PublicSchema["Views"]> = PublicSchema["Views"][T]["Row"];');
out.push('export type Enums<T extends keyof PublicSchema["Enums"]> = PublicSchema["Enums"][T];');
out.push('export type FunctionReturns<T extends keyof PublicSchema["Functions"]> = PublicSchema["Functions"][T]["Returns"];');
out.push('');

writeFileSync(join(root, 'src', 'types', 'database.ts'), out.join('\n'));
await db.close();
console.log(`Tipos generados: ${relations.length} tablas/vistas, ${byName.size} funciones, ${enums.length} enums.`);

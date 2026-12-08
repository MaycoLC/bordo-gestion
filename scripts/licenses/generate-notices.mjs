// Genera el inventario de licencias de terceros que viajan en el bundle:
//   - THIRD_PARTY_NOTICES.md (con el texto completo de cada licencia)
//   - src/features/legal/third-party.json (lo muestra /legal/licencias)
// Recorre solo "dependencies" (producción) de forma transitiva.
// Uso: npm run licenses
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

function resolvePkgDir(name, fromDir) {
  let dir = fromDir;
  while (true) {
    const candidate = join(dir, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const seen = new Map();
function walk(name, fromDir) {
  const dir = resolvePkgDir(name, fromDir);
  if (!dir) return;
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const key = `${pkg.name}@${pkg.version}`;
  if (seen.has(key)) return;
  const licenseFile = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '';
  seen.set(key, {
    name: pkg.name,
    version: pkg.version,
    license: typeof pkg.license === 'string' ? pkg.license : pkg.license?.type ?? 'Desconocida',
    repository: repo.replace(/^git\+/, '').replace(/\.git$/, ''),
    text: licenseFile ? readFileSync(join(dir, licenseFile), 'utf8').trim() : '',
  });
  for (const dep of Object.keys(pkg.dependencies ?? {})) walk(dep, dir);
}

for (const dep of Object.keys(rootPkg.dependencies)) walk(dep, root);
const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));

writeFileSync(
  join(root, 'src/features/legal/third-party.json'),
  JSON.stringify(list.map(({ text: _t, ...rest }) => rest), null, 2) + '\n',
);

const md = [
  '# Avisos de terceros',
  '',
  'Este producto incluye software de terceros distribuido bajo sus propias licencias.',
  'Archivo generado con `npm run licenses` a partir de las dependencias de producción; no editar a mano.',
  '',
  '| Paquete | Versión | Licencia | Repositorio |',
  '|---|---|---|---|',
  ...list.map((p) => `| ${p.name} | ${p.version} | ${p.license} | ${p.repository} |`),
  '',
  '## Textos de licencia',
  '',
  ...list.flatMap((p) => [`### ${p.name}@${p.version} (${p.license})`, '', p.text ? '```text\n' + p.text + '\n```' : '_El paquete no incluye archivo de licencia; ver el repositorio._', '']),
].join('\n');
writeFileSync(join(root, 'THIRD_PARTY_NOTICES.md'), md);
console.log(`${list.length} paquetes de producción inventariados.`);
const licenses = {};
for (const p of list) licenses[p.license] = (licenses[p.license] ?? 0) + 1;
console.log(licenses);

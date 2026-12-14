import { readFileSync, writeFileSync } from 'node:fs';
import { isPublicVersion } from '../versions.ts';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const config = read('../app.json');
const version = config.expo.version;
if (!isPublicVersion(version)) throw new Error('mobile/app.json doit définir une version MAJOR.MINOR.PATCH valide');

const write = process.argv.includes('--write');
for (const path of ['../package.json', '../package-lock.json']) {
  const file = read(path);
  const packages = path.endsWith('package-lock.json') ? [file, file.packages['']] : [file];
  if (packages.every(entry => entry.version === version)) continue;
  if (!write) throw new Error(`${path} désynchronisé. Lancez npm run version:sync.`);
  for (const entry of packages) entry.version = version;
  writeFileSync(new URL(path, import.meta.url), `${JSON.stringify(file, null, 2)}\n`);
}

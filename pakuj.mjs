// Pravi release/barelo-<verzija>.zip za cPanel: samo gotova aplikacija, bez razvojnih alata i bez tajni.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const p = JSON.parse(readFileSync('package.json', 'utf8')), d = 'release/popis';
rmSync('release', { recursive: true, force: true }); mkdirSync(d, { recursive: true });
for (const f of ['app.js', 'dist', 'server/data', 'server/migrations', 'package-lock.json']) cpSync(f, `${d}/${f}`, { recursive: true });
cpSync('docs/UPUTSTVO-CPANEL.md', d + '/UPUTSTVO.md');
// Bez "type": "module" u korenu, jer Passenger ulazni fajl učitava kao CommonJS.
writeFileSync(d + '/package.json', JSON.stringify({ name: p.name, version: p.version, private: true, engines: p.engines, scripts: { start: 'node app.js' }, dependencies: p.dependencies }, null, 2));
writeFileSync(d + '/dist/package.json', '{ "type": "module" }\n');
execFileSync('npm', ['install', '--package-lock-only', '--omit=dev', '--no-audit', '--no-fund'], { cwd: d, stdio: 'inherit' });
execFileSync('zip', ['-qr', `../barelo-${p.version}.zip`, '.'], { cwd: d });
console.log(`release/barelo-${p.version}.zip`);

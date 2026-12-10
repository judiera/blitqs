// Writes THIRD-PARTY-NOTICES.txt: the license of every npm package BlitQS ships, with the components bundled
// outside npm (Node.js, MariaDB, .NET packages). Called by package.ps1:
//
//   node third-party-notices.js <output file> <project dir> [<project dir>...]
//
// For each project dir, follows the "dependencies" of its package.json (not devDependencies) through its
// node_modules, the way Node resolves them. Build tools that are listed as dependencies but do not ship
// (react-scripts, test libraries) are skipped with what they pull in.

const fs = require('fs');
const path = require('path');

const SKIP = [/^react-scripts$/, /^@testing-library\//];

const [output, ...projects] = process.argv.slice(2);
if (!output || projects.length === 0) {
  console.error('usage: node third-party-notices.js <output file> <project dir>...');
  process.exit(2);
}

const found = new Map(); // "name@version" -> { name, version, license, text }

// Directory of package `name` as Node would find it from `fromDir`, or null.
function locate(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function licenseText(dir) {
  const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|-|$)/i.test(f));
  return file ? fs.readFileSync(path.join(dir, file), 'utf8').trim() : null;
}

function licenseName(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;
  if (pkg.license && pkg.license.type) return pkg.license.type;
  if (Array.isArray(pkg.licenses)) return pkg.licenses.map((l) => l.type || l).join(' OR ');
  return 'UNKNOWN';
}

function visit(dir, seen) {
  const real = fs.realpathSync(dir);
  if (seen.has(real)) return;
  seen.add(real);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const deps = { ...pkg.dependencies, ...pkg.optionalDependencies };
  for (const name of Object.keys(deps)) {
    if (SKIP.some((re) => re.test(name))) continue;
    const depDir = locate(name, dir);
    if (!depDir) {
      if (!(pkg.optionalDependencies && name in pkg.optionalDependencies)) {
        console.warn(`warning: ${name} (needed by ${pkg.name || dir}) is not installed`);
      }
      continue;
    }
    const dep = JSON.parse(fs.readFileSync(path.join(depDir, 'package.json'), 'utf8'));
    const key = `${dep.name}@${dep.version}`;
    if (!found.has(key)) {
      const text = licenseText(depDir);
      let license = licenseName(dep);
      if (license === 'UNKNOWN' && text) license = 'not declared, see the license text';
      found.set(key, { name: dep.name, version: dep.version, license, text });
    }
    visit(depDir, seen);
  }
}

for (const project of projects) {
  if (!fs.existsSync(path.join(project, 'package.json'))) {
    console.error(`no package.json in ${project}`);
    process.exit(1);
  }
  visit(path.resolve(project), new Set());
}

const packages = [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
const rule = '-'.repeat(78);
const out = [
  'BlitQS - third-party notices',
  '',
  'BlitQS Community is licensed under the GNU Affero General Public License v3.0 (see LICENSE.txt).',
  'The BlitQS Pro components are proprietary (see EULA-PRO.txt in the Pro edition). See NOTICE.txt.',
  'It ships with the third-party components below, each under its own license.',
  '',
  rule,
  'Components bundled outside npm',
  rule,
  '',
  'Node.js (node\\node.exe) - MIT and others. Full text: node\\LICENSE.',
  '',
  'MariaDB Server (mariadb\\) - GNU General Public License version 2. Full text: mariadb\\COPYING.',
  '  BlitQS runs the unmodified MariaDB programs as a separate server and talks to it over the network.',
  '  The source code of the shipped version (see VERSION.txt) is available from https://mariadb.org/download/',
  '  and https://github.com/MariaDB/server.',
  '',
  'Microsoft .NET packages compiled into the BlitQS programs (Microsoft.Extensions.Hosting.WindowsServices,',
  '  System.ServiceProcess.ServiceController, Microsoft.AspNetCore.OpenApi, System.Drawing.Common) - MIT.',
  '  Copyright (c) .NET Foundation and Contributors. https://github.com/dotnet/runtime/blob/main/LICENSE.TXT',
  '',
  rule,
  `npm packages (${packages.length})`,
  rule,
];
for (const p of packages) {
  out.push('', `${p.name} ${p.version} - ${p.license}`, '');
  out.push(p.text || `(no license file in the package; declared license: ${p.license})`);
  out.push('', rule);
}

fs.writeFileSync(output, out.join('\r\n') + '\r\n', 'utf8');
const unknown = packages.filter((p) => p.license === 'UNKNOWN').map((p) => `${p.name}@${p.version}`);
console.log(`${packages.length} packages -> ${output}`);
if (unknown.length) console.warn(`warning: no declared license for ${unknown.join(', ')}`);

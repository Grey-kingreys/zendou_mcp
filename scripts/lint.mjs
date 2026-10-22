// Lint minimal sans dépendance : interdit les tirets cadratins et demi-cadratins,
// console.log et stdout dans src/ (stdout est réservé au protocole MCP).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dashes = new RegExp(String.fromCharCode(91, 0x2013, 0x2014, 93));
let failed = false;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(ts|mjs|json|md)$/.test(name)) check(p);
  }
}

function check(file) {
  const isSrc = file.replace(/\\/g, '/').startsWith('src/');
  readFileSync(file, 'utf8')
    .split('\n')
    .forEach((line, i) => {
      const problems = [];
      if (dashes.test(line)) problems.push('tiret cadratin ou demi-cadratin');
      if (isSrc && /console\.log\(/.test(line)) problems.push('console.log interdit (stdout = protocole)');
      if (isSrc && /process\.stdout/.test(line)) problems.push('stdout interdit');
      for (const p of problems) {
        console.error(`${file}:${i + 1}: ${p}`);
        failed = true;
      }
    });
}

for (const d of ['src', 'test', 'scripts']) walk(d);
for (const f of ['README.md', 'package.json']) {
  try {
    check(f);
  } catch {
    /* README absent : ignoré */
  }
}
if (failed) process.exit(1);
console.error('lint : ok');

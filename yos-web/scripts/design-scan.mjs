import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.env.SRC || 'src');
const tokenFile = path.resolve('src/app/design-tokens.css');
const files = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.(css|tsx|ts|jsx|js)$/.test(file) && file !== tokenFile) files.push(file);
  }
}
walk(root);
const checks = [
  ['raw colors', /(?<!href=["'])#(?:[0-9a-f]{3,8})\b|\b(?:rgba?|hsla?)\(/i],
  ['default palette', /\b(?:bg|text|border|ring|from|to|via)-(?:slate|gray|red|orange|amber|yellow|lime|green|emerald|blue|indigo|white|black)-(?:50|100|200|300|400|500|600|700|800|900|950)\b/],
  ['legacy brand utilities', /\b(?:bg|text|border|ring)-yafra-/],
  ['heavy all-caps style', /\buppercase\b|tracking-\[/],
  ['viewport height classes', /\b(?:h-screen|min-h-screen)\b/],
  ['fake placeholder icons', /Icon placeholder/],
];
let failures = 0;
for (const [name, pattern] of checks) {
  const hits = [];
  for (const file of files) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, index) => { if (pattern.test(line)) hits.push(`${path.relative(process.cwd(), file)}:${index + 1} ${line.trim().slice(0, 100)}`); });
  }
  console.log(`${name}: ${hits.length}`);
  hits.forEach((hit) => console.log(`  ${hit}`));
  failures += hits.length;
}
console.log(`PROOF 1: scanned ${files.length} UI files; ${failures} findings`);
process.exitCode = failures ? 1 : 0;

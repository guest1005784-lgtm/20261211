// Keep GitHub Pages asset URLs tied to their actual file content.
// Usage: node scripts/update-asset-versions.cjs [--check]
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const htmlPath = path.join(root, 'index.html');
const source = fs.readFileSync(htmlPath, 'utf8');
const extensions = new Set(['.css', '.js', '.png', '.jpg']);
let assets = 0;
const updated = source.replace(/\b(src|href)="([^"]+)"/g, (match, attribute, url) => {
  if (/^(?:[a-z]+:|\/|#)/i.test(url)) return match;
  const relativePath = url.split('?')[0];
  if (!extensions.has(path.extname(relativePath))) return match;
  const filePath = path.resolve(root, relativePath);
  if (!filePath.startsWith(root + path.sep)) throw new Error('Asset path leaves the project');
  const hash = createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').slice(0, 12);
  assets += 1;
  return `${attribute}="${relativePath}?v=${hash}"`;
});

if (process.argv.includes('--check')) {
  if (updated !== source) {
    console.error('Asset versions are stale. Run: node scripts/update-asset-versions.cjs');
    process.exitCode = 1;
  } else console.log(`Verified ${assets} local asset versions.`);
} else {
  if (updated !== source) fs.writeFileSync(htmlPath, updated);
  console.log(`Updated ${assets} local asset versions.`);
}

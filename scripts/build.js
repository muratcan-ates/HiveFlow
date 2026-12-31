'use strict';

// Single-file build for this repository's static index.html. Keep ordinary
// source links and internal SVG fragment references intact.
const fs = require('node:fs');
const path = require('node:path');
const { Script } = require('node:vm');
const root = path.resolve(__dirname, '..');

function read(name) {
  const file = path.resolve(root, name);
  if (!file.startsWith(root + path.sep)) throw new Error('Invalid resource: ' + name);
  const bytes = fs.readFileSync(file); // A missing input fails the build before writing.
  if (!bytes.length) throw new Error('Empty resource: ' + name);
  return bytes;
}

const mime = { '.svg': 'image/svg+xml', '.webp': 'image/webp', '.css': 'text/css;charset=utf-8' };
function dataURL(name) {
  const type = mime[path.extname(name)];
  if (!type) throw new Error('Unsupported asset: ' + name);
  const bytes = read(name);
  if (name.endsWith('.css') && /@import\b|url\s*\(/i.test(bytes.toString())) {
    throw new Error('The offline stylesheet must be self-contained: ' + name);
  }
  return 'data:' + type + ';base64,' + bytes.toString('base64');
}

// Inlining a deferred script disables defer. Move all four scripts to the
// end of the body, preserving order and separate classic script scopes.
const scripts = [];
let html = read('index.html').toString()
  .replace(/<script\s+defer\s+src="([^"]+)"><\/script>/g, (_, name) => {
    const source = read(name).toString();
    new Script(source, { filename: name });
    if (/<\/script/i.test(source)) throw new Error('Unsafe inline script terminator in ' + name);
    scripts.push('<script>\n' + source + '\n</script>');
    return '';
  })
  .replace(/(<(?:img|link)\b[^>]*?\s(?:src|href)=")([^"]+)"/g,
    (_, prefix, name) => prefix + dataURL(name) + '"');

if (!scripts.length || !html.includes('</body>') ||
    /<script\b|\b(?:src|href)="(?!#|https:\/\/|data:)|\bsrcset=/i.test(html)) {
  throw new Error('Unexpected template or unresolved resources in index.html');
}
html = html.replace('</body>', () => scripts.join('\n') + '\n</body>');
const out = path.join(root, 'dist', 'HiveFlow.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log('dist/HiveFlow.html (' + Buffer.byteLength(html) + ' bytes)');

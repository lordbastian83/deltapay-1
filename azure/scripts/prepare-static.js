// Copies the static site (pages, css, js, favicon, assets) from the repo root into azure/public,
// which is what the Function App serves at /. No content is changed.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const out = path.resolve(__dirname, '..', 'public');
const FILES = /^[A-Za-z0-9_-]+\.(html|css|js|svg)$/;

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let n = 0;
for (const f of fs.readdirSync(root)) {
  if (FILES.test(f) && fs.statSync(path.join(root, f)).isFile()) { fs.copyFileSync(path.join(root, f), path.join(out, f)); n++; }
}
fs.cpSync(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });
console.log('static files copied: ' + n + ' root files + assets');

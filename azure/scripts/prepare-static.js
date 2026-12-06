// Copies the static site (pages, css, js, favicons, og-image, sitemap.xml, robots.txt, assets) from the repo root into azure/public,
// which is what the Function App serves at /. No content is changed (admin.html is copied as is and
// served at /registrations by src/lib/static.js, because the Functions host reserves /admin).
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const out = path.resolve(__dirname, '..', 'public');
const FILES = /^[A-Za-z0-9_-]+\.(html|css|js|svg|ico|png|xml|txt)$/; // pages, css/js, favicons, og-image, sitemap.xml, robots.txt

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
let n = 0;
for (const f of fs.readdirSync(root)) {
  if (FILES.test(f) && fs.statSync(path.join(root, f)).isFile()) { fs.copyFileSync(path.join(root, f), path.join(out, f)); n++; }
}
fs.cpSync(path.join(root, 'assets'), path.join(out, 'assets'), { recursive: true });
// Every clean URL in src/lib/static.js needs its page. /register also needs its script, styles and the phone rules
// (register-phone.js is required by the API too, through src/lib/phone.js).
const REQUIRED = ['index.html', 'platform.html', 'team.html', 'contact.html', 'register.html', 'terms.html', 'privacy.html', 'admin.html',
  'site.js', 'styles.css', 'register.js', 'register.css', 'register-phone.js', 'sitemap.xml', 'robots.txt'];
const missing = REQUIRED.filter((f) => !fs.existsSync(path.join(out, f)));
if (missing.length) { console.error('missing from azure/public: ' + missing.join(', ')); process.exit(1); }
console.log('static files copied: ' + n + ' root files + assets');

// Serves the static site from the same Function App so the preview is one hostname.
// Clean URLs like vercel.json ("cleanUrls": true, "trailingSlash": false): /platform serves platform.html,
// /platform.html and /platform/ redirect (308) to /platform. /api/* is reserved for the functions.
const fs = require('fs');
const path = require('path');

const PAGES = new Set(['index', 'platform', 'team', 'contact', 'terms', 'privacy', 'registrations']);
// The Functions host reserves /admin, so the team page (admin.html) is served at /registrations; /admin and /admin.html redirect there.
const FILE_FOR = { registrations: 'admin.html' };
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};

// www.delta-bridge.io is not canonical: 301 to the same path and query on the bare domain (https). Any other host
// (delta-bridge.io, app-deltabridge-www-uk.azurewebsites.net, localhost) is served normally. The port is ignored.
const APEX = 'delta-bridge.io';
function canonicalRedirect(host, url, fallbackPath) {
  const h = String(host || '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  if (h !== 'www.' + APEX) return null;
  let target = '/' + String(fallbackPath || '').replace(/^\/+/, '');
  try { const u = new URL(url); target = '/' + u.pathname.replace(/^\/+/, '') + (u.search.length > 1 ? u.search : ''); } catch (e) { /* no request URL: use the route path */ }
  return { status: 301, buffer: Buffer.alloc(0), headers: { Location: 'https://' + APEX + target, 'Cache-Control': 'public, max-age=3600' } };
}

// azure/public (made by npm run prepare-static) when deployed; the repo root when running from a checkout.
function staticRoot(env = process.env) {
  if (env.STATIC_ROOT) return path.resolve(env.STATIC_ROOT);
  const pub = path.resolve(__dirname, '..', '..', 'public');
  return fs.existsSync(pub) ? pub : path.resolve(__dirname, '..', '..', '..');
}

// The onboarding start page. The one place it is set is START_URL in site.js (the browser points every data-start link
// at it); it is read from there, not copied, so the /register redirect can never drift from the links.
const startUrls = new Map();
function startUrl(root = staticRoot()) {
  if (!startUrls.get(root)) { // misses are not cached: azure/public may be mid-copy
    let url = null;
    try {
      const m = fs.readFileSync(path.join(root, 'site.js'), 'utf8').match(/\bvar START_URL = '(https:\/\/[^'\s]+)';/);
      if (m) url = m[1];
    } catch (e) { /* no site.js under this root */ }
    startUrls.set(root, url);
  }
  return startUrls.get(root);
}

const text = (status, msg) => ({ status, buffer: Buffer.from(msg), headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });

function serve(rawPath, method, root = staticRoot(), opts = {}) {
  const canon = canonicalRedirect(opts.host, opts.url, rawPath);
  if (canon) return canon;
  let p;
  try { p = decodeURIComponent(String(rawPath || '')); } catch (e) { return text(400, 'Bad request'); }
  p = p.replace(/^\/+/, '');
  if (p.includes('\0') || p.includes('\\') || p.split('/').includes('..')) return text(400, 'Bad request');
  if (p === 'api' || p.startsWith('api/')) return { status: 404, json: { error: 'not_found' }, headers: {} };

  const redirect = (to) => ({ status: 308, buffer: Buffer.alloc(0), headers: { Location: to } });
  if (p.endsWith('/')) return redirect('/' + p.replace(/\/+$/, ''));
  if (p === 'index' || p === 'index.html') return redirect('/');
  if (p === 'admin' || p === 'admin.html' || p === 'registrations.html') return redirect('/registrations');
  // /register is retired: one onboarding entrance, the start page. 302 (not 301) because that URL will move to a
  // delta-bridge.io host and browsers must not cache the old target.
  if (p === 'register' || p === 'register.html') {
    const to = startUrl(root) || startUrl(staticRoot());
    if (!to) return text(404, 'Not found');
    return { status: 302, buffer: Buffer.alloc(0), headers: { Location: to, 'Cache-Control': 'no-cache' } };
  }
  if (p.endsWith('.html') && PAGES.has(p.slice(0, -5))) return redirect('/' + p.slice(0, -5));

  let file;
  if (p === '') file = 'index.html';
  else if (PAGES.has(p)) file = FILE_FOR[p] || p + '.html';
  else if (/^[A-Za-z0-9_-]+\.(css|js|svg|ico|png|xml|txt)$/.test(p)) file = p; // site.js, styles.css, favicon.*, og-image.png, sitemap.xml, robots.txt
  else if (/^assets\/[A-Za-z0-9_.-]+\.(png|jpg|jpeg|svg|webp|ico)$/.test(p)) file = p;
  else return text(404, 'Not found');

  const full = path.resolve(root, file);
  if (!full.startsWith(root + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return text(404, 'Not found');
  const ext = path.extname(full).toLowerCase();
  const html = ext === '.html';
  return {
    status: 200,
    buffer: method === 'HEAD' ? Buffer.alloc(0) : fs.readFileSync(full),
    headers: { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': html ? 'public, max-age=0, must-revalidate' : 'public, max-age=3600' },
  };
}

module.exports = { serve, staticRoot, canonicalRedirect, startUrl, PAGES };

// Serves the static site from the same Function App so the preview is one hostname.
// Clean URLs like vercel.json ("cleanUrls": true, "trailingSlash": false): /platform serves platform.html,
// /platform.html and /platform/ redirect (308) to /platform. /api/* is reserved for the functions.
const fs = require('fs');
const path = require('path');
const programme = require('./card-programme');

const PAGES = new Set(['index', 'platform', 'contact', 'register', 'terms', 'privacy', 'registrations']);
// The Functions host reserves /admin, so the team page (admin.html) is served at /registrations; /admin and /admin.html redirect there.
const FILE_FOR = { registrations: 'admin.html' };
// The cards pages live under /cards. They are flat files in the repo root (cards.html, cards-faq.html ...) so prepare-static copies
// them with the rest, and the nested clean URLs map onto them here (and in vercel.json rewrites for the Vercel fallback).
const CARDS = {
  'cards': 'cards.html', 'cards/how-it-works': 'cards-how-it-works.html', 'cards/faq': 'cards-faq.html',
  'cards/apply': 'cards-apply.html', 'cards/portal': 'cards-portal.html',
};
const CARDS_FILE = Object.fromEntries(Object.entries(CARDS).map(([url, file]) => [file, '/' + url]));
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
  if (p === 'team' || p === 'team.html') return redirect('/');                       // the team page is retired (same 308 in vercel.json)
  if (/^cards(\/|-)fees(\.html)?$/.test(p)) return redirect('/cards');                 // the pricing page is retired (same 308 in vercel.json)
  if (p.endsWith('.html') && PAGES.has(p.slice(0, -5))) return redirect('/' + p.slice(0, -5));
  if (CARDS_FILE[p]) return redirect(CARDS_FILE[p]);                               // /cards-faq.html -> /cards/faq
  if (p.startsWith('cards/') && p.endsWith('.html') && CARDS[p.slice(0, -5)]) return redirect('/' + p.slice(0, -5));

  let file;
  if (p === '') file = 'index.html';
  else if (PAGES.has(p)) file = FILE_FOR[p] || p + '.html';
  else if (CARDS[p]) file = CARDS[p];
  else if (/^[A-Za-z0-9_-]+\.(css|js|svg|ico|png|xml|txt)$/.test(p)) file = p; // site.js, styles.css, favicon.*, og-image.png, sitemap.xml, robots.txt
  else if (/^assets\/[A-Za-z0-9_.-]+\.(png|jpg|jpeg|svg|webp|ico)$/.test(p)) file = p;
  else return text(404, 'Not found');

  const full = path.resolve(root, file);
  if (!full.startsWith(root + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return text(404, 'Not found');
  const ext = path.extname(full).toLowerCase();
  const html = ext === '.html';
  let body = method === 'HEAD' ? Buffer.alloc(0) : fs.readFileSync(full);
  // Cards pages are committed with the card CTAs as "Order a card". Only when CARD_PROGRAMME_ENABLED__DELTAPAY is set to
  // false/0/off/no do they become "Book a call" here, per request, so an app-setting change needs no rebuild (see card-programme.js).
  if (body.length && CARDS_FILE[file] && !programme.enabled(opts.env || process.env)) body = Buffer.from(programme.render(body.toString('utf8'), false));
  return {
    status: 200,
    buffer: body,
    headers: { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': html ? 'public, max-age=0, must-revalidate' : 'public, max-age=3600' },
  };
}

module.exports = { serve, staticRoot, canonicalRedirect, PAGES, CARDS };

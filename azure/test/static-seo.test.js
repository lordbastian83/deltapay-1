// Favicons, share image, sitemap/robots, SEO head tags and the www -> apex 301.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const S = require('../src/lib/static');

const repo = path.resolve(__dirname, '..', '..');
const g = (p, opts) => S.serve(p, 'GET', repo, opts);
const PUBLIC = { '': 'index', platform: 'platform', team: 'team', contact: 'contact', register: 'register', terms: 'terms', privacy: 'privacy' };

test('new root files are served with the right content types', () => {
  const want = {
    'favicon.ico': 'image/x-icon', 'favicon-32x32.png': 'image/png', 'apple-touch-icon.png': 'image/png',
    'og-image.png': 'image/png', 'favicon.svg': 'image/svg+xml',
    'sitemap.xml': 'application/xml; charset=utf-8', 'robots.txt': 'text/plain; charset=utf-8',
  };
  for (const [f, type] of Object.entries(want)) {
    const r = g(f);
    assert.equal(r.status, 200, f);
    assert.equal(r.headers['Content-Type'], type, f);
    assert.ok(r.buffer.equals(fs.readFileSync(path.join(repo, f))), f);
  }
  assert.equal(S.serve('og-image.png', 'HEAD', repo).buffer.length, 0);
});

test('icon and share image files have the expected sizes', () => {
  const png = (f) => { const b = fs.readFileSync(path.join(repo, f)); assert.equal(b.toString('latin1', 1, 4), 'PNG', f); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  assert.deepEqual(png('favicon-32x32.png'), [32, 32]);
  assert.deepEqual(png('apple-touch-icon.png'), [180, 180]);
  assert.deepEqual(png('og-image.png'), [1200, 630]);
  const ico = fs.readFileSync(path.join(repo, 'favicon.ico'));
  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2)], [0, 1]);
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico.readUInt8(6 + 16 * i));
  assert.ok(sizes.includes(16) && sizes.includes(32), String(sizes));
});

test('other root file types and paths stay blocked', () => {
  assert.equal(g('package.json').status, 404);
  assert.equal(g('azure/package.json').status, 404);
  assert.equal(g('..%2fsecret.txt').status, 400);
  assert.equal(g('nope.png').status, 404);
});

test('sitemap lists the seven public pages, /register included; robots points at it and blocks /registrations and /api', () => {
  const sm = g('sitemap.xml').buffer.toString();
  const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, ['https://delta-bridge.io/', 'https://delta-bridge.io/platform', 'https://delta-bridge.io/team', 'https://delta-bridge.io/contact', 'https://delta-bridge.io/register', 'https://delta-bridge.io/terms', 'https://delta-bridge.io/privacy']);
  for (const loc of locs) assert.equal(g(loc.replace('https://delta-bridge.io/', '')).status, 200, loc);
  assert.doesNotMatch(sm, /registrations|admin|\/api/);
  const rb = g('robots.txt').buffer.toString();
  assert.match(rb, /^Disallow: \/registrations$/m);
  assert.match(rb, /^Disallow: \/api$/m);
  assert.match(rb, /^Sitemap: https:\/\/delta-bridge\.io\/sitemap\.xml$/m);
  assert.doesNotMatch(rb, /^Disallow: \/$/m);
});

test('public pages are indexable with canonical, OG, Twitter and JSON-LD; /registrations stays noindex', () => {
  for (const [route, name] of Object.entries(PUBLIC)) {
    const r = g(route);
    assert.equal(r.status, 200, route);
    assert.equal(r.headers['X-Robots-Tag'], undefined, route);
    const html = r.buffer.toString();
    const head = html.slice(0, html.indexOf('</head>'));
    const canon = 'https://delta-bridge.io/' + route;
    assert.doesNotMatch(head, /noindex/, name);
    assert.match(head, /<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">/, name);
    assert.ok(head.includes(`<link rel="canonical" href="${canon}">`), name);
    assert.ok(head.includes(`<meta property="og:url" content="${canon}">`), name);
    for (const t of ['og:type" content="website', 'og:site_name" content="Delta Bridge', 'og:locale" content="en_GB',
      'og:image" content="https://delta-bridge.io/og-image.png', 'og:image:width" content="1200', 'og:image:height" content="630',
      'twitter:card" content="summary_large_image', 'twitter:image" content="https://delta-bridge.io/og-image.png']) assert.ok(head.includes(t), `${name}: ${t}`);
    for (const l of ['href="/favicon.ico"', 'href="/favicon-32x32.png"', 'rel="apple-touch-icon" href="/apple-touch-icon.png"']) assert.ok(head.includes(l), `${name}: ${l}`);
    const ld = JSON.parse(head.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
    assert.equal(ld['@type'], 'Organization'); assert.equal(ld.name, 'Delta Bridge'); assert.equal(ld.url, 'https://delta-bridge.io');
    assert.match(ld.logo, /^https:\/\/delta-bridge\.io\//);
    assert.equal(ld.description, "Delta Bridge moves money between stablecoins and bank accounts, both ways. USDT and USDC become local currency in your account or your supplier's, and local currency becomes stablecoins.");
    assert.doesNotMatch(head, /Vault Money|Delta Pay|crypto|instant|guaranteed|regulated/i, name);
    assert.match(html, /<html lang="en-GB"/, name);
  }
  const titles = Object.keys(PUBLIC).map((r) => g(r).buffer.toString().match(/<title>([^<]+)<\/title>/)[1]);
  assert.equal(new Set(titles).size, titles.length);

  const admin = g('registrations').buffer.toString();
  assert.match(admin, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(admin, /<title>Registrations — Delta Bridge<\/title>/);
  assert.ok(admin.includes('href="/favicon.ico"') && admin.includes('href="/apple-touch-icon.png"'));
  assert.doesNotMatch(admin, /rel="canonical"|og:image/);
});

test('www.delta-bridge.io 301s to the same path and query on the bare domain', () => {
  const cases = [
    [{ host: 'www.delta-bridge.io', url: 'https://www.delta-bridge.io/' }, ''],
    [{ host: 'WWW.Delta-Bridge.IO', url: 'https://www.delta-bridge.io/platform' }, 'platform'],
    [{ host: 'www.delta-bridge.io:443', url: 'https://www.delta-bridge.io/contact?utm_source=x&a=1' }, 'contact'],
    [{ host: 'www.delta-bridge.io', url: 'https://www.delta-bridge.io/platform.html' }, 'platform.html'],
    [{ host: 'www.delta-bridge.io', url: 'https://www.delta-bridge.io/registrations' }, 'registrations'],
    [{ host: 'www.delta-bridge.io', url: 'https://www.delta-bridge.io/assets/hero.jpg?v=2' }, 'assets/hero.jpg'],
  ];
  const want = ['https://delta-bridge.io/', 'https://delta-bridge.io/platform', 'https://delta-bridge.io/contact?utm_source=x&a=1',
    'https://delta-bridge.io/platform.html', 'https://delta-bridge.io/registrations', 'https://delta-bridge.io/assets/hero.jpg?v=2'];
  cases.forEach(([opts, rest], i) => {
    const r = g(rest, opts);
    assert.equal(r.status, 301, opts.url);
    assert.equal(r.headers.Location, want[i]);
    assert.equal(r.buffer.length, 0);
  });
  // No request URL available: falls back to the route path.
  assert.equal(g('team', { host: 'www.delta-bridge.io' }).headers.Location, 'https://delta-bridge.io/team');
  assert.equal(S.serve('team', 'HEAD', repo, { host: 'www.delta-bridge.io' }).status, 301);
});

test('other hosts are not redirected and clean URLs behave as before', () => {
  for (const host of ['delta-bridge.io', 'app-deltabridge-www-uk.azurewebsites.net', 'localhost:7071', 'www.delta-bridge.io.evil.com', 'wwwdelta-bridge.io', undefined]) {
    const o = { host, url: `https://${host || 'x'}/platform` };
    assert.equal(g('platform', o).status, 200, String(host));
    assert.equal(g('', o).status, 200, String(host));
    assert.deepEqual([g('platform.html', o).status, g('platform.html', o).headers.Location], [308, '/platform']);
    assert.deepEqual([g('team/', o).status, g('team/', o).headers.Location], [308, '/team']);
    assert.deepEqual([g('admin', o).status, g('admin', o).headers.Location], [308, '/registrations']);
    assert.equal(g('registrations', o).status, 200);
  }
});

test('prepare-static copies the new files into azure/public', () => {
  const out = path.join(repo, 'azure', 'public');
  const existed = fs.existsSync(out);
  execFileSync(process.execPath, [path.join(repo, 'azure', 'scripts', 'prepare-static.js')], { stdio: 'pipe' });
  try {
    for (const f of ['index.html', 'register.html', 'register.js', 'register.css', 'register-phone.js', 'terms.html', 'privacy.html', 'admin.html', 'site.js', 'favicon.svg', 'favicon.ico', 'favicon-32x32.png', 'apple-touch-icon.png', 'og-image.png', 'sitemap.xml', 'robots.txt', 'assets/hero.jpg']) {
      assert.ok(fs.existsSync(path.join(out, f)), f);
    }
    assert.ok(!fs.existsSync(path.join(out, 'package.json')));
    const r = S.serve('robots.txt', 'GET', out);
    assert.equal(r.status, 200);
    for (const p of ['register', 'terms', 'privacy']) assert.equal(S.serve(p, 'GET', out).status, 200, p);
    assert.ok(fs.readFileSync(path.join(out, 'register-phone.js')).equals(fs.readFileSync(path.join(repo, 'register-phone.js'))), 'the API loads the same phone rules');
  } finally {
    if (!existed) fs.rmSync(out, { recursive: true, force: true });
  }
});

test('adapter passes the request URL and Host header through to the static handler', async () => {
  const { wrap } = require('../src/lib/adapter');
  const h = wrap(async (req) => S.serve(req.params.rest, req.method, repo, { host: req.headers.host, url: req.url }));
  const call = (host, url, rest) => h({ method: 'GET', url, params: { rest }, headers: new Headers({ Host: host }) });
  const r = await call('www.delta-bridge.io', 'https://www.delta-bridge.io/team?x=1', 'team');
  assert.deepEqual([r.status, r.headers.Location], [301, 'https://delta-bridge.io/team?x=1']);
  assert.equal((await call('app-deltabridge-www-uk.azurewebsites.net', 'https://app-deltabridge-www-uk.azurewebsites.net/team', 'team')).status, 200);
});

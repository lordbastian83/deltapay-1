const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const S = require('../src/lib/static');
const B = require('../scripts/build-cards');

const root = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const get = (p, method = 'GET') => S.serve(p, method, root);

const ROUTES = [
  { url: 'cards', file: 'cards.html', h1: /A card that spends from your stablecoins/ },
  { url: 'cards/fees', file: 'cards-fees.html', h1: /What the card costs/ },
  { url: 'cards/apply', file: 'cards-apply.html', h1: /Apply for your card/ },
  { url: 'cards/portal', file: 'cards-portal.html', h1: /Your card portal/ },
];

test('the four cards routes serve 200 with the right page', () => {
  for (const r of ROUTES) {
    const res = get(r.url);
    assert.equal(res.status, 200, r.url);
    assert.match(res.headers['Content-Type'], /^text\/html/);
    assert.ok(res.buffer.equals(fs.readFileSync(path.join(root, r.file))), r.url + ' serves ' + r.file);
    assert.match(res.buffer.toString().replace(/<[^>]+>/g, ''), r.h1, r.url);
    assert.equal(get(r.url, 'HEAD').buffer.length, 0);
  }
});

test('cards redirects and unknown paths', () => {
  assert.deepEqual([get('cards/').status, get('cards/').headers.Location], [308, '/cards']);
  assert.deepEqual([get('cards/fees/').status, get('cards/fees/').headers.Location], [308, '/cards/fees']);
  assert.deepEqual([get('cards.html').status, get('cards.html').headers.Location], [308, '/cards']);
  assert.deepEqual([get('cards-fees.html').status, get('cards-fees.html').headers.Location], [308, '/cards/fees']);
  assert.deepEqual([get('cards/portal.html').status, get('cards/portal.html').headers.Location], [308, '/cards/portal']);
  assert.equal(get('cards/nope').status, 404);
  assert.equal(get('cards/fees/x').status, 404);
  // the flat files are not reachable under their own names without redirecting, and assets the pages use are served
  for (const a of ['cards.css', 'cards-config.js', 'cards-fees-data.js', 'assets/scheme-mark.svg']) assert.equal(get(a).status, 200, a);
});

test('the cards pages are noindex like the rest of the site and link to the right places', () => {
  const cfg = require(path.join(root, 'cards-config.js'));
  for (const r of ROUTES) assert.match(read(r.file), /<meta name="robots" content="noindex, nofollow">/, r.file);
  assert.match(read('cards-apply.html'), new RegExp('data-crm="apply" href="' + cfg.APPLY_URL.replace(/[.*+?^${}()|[\]\/]/g, '\$&') + '"'));
  assert.match(read('cards-portal.html'), new RegExp('data-crm="portal" href="' + cfg.PORTAL_URL.replace(/[.*+?^${}()|[\]\/]/g, '\$&') + '"'));
  assert.match(cfg.APPLY_URL, /^https:\/\/crm\.delta-bridge\.io\//);
  assert.match(cfg.PORTAL_URL, /^https:\/\/crm\.delta-bridge\.io\//);
  assert.equal(cfg.SUPPORT_EMAIL, 'support@delta-bridge.io');
});

test('vercel.json rewrites the nested cards URLs to files that exist', () => {
  const v = JSON.parse(read('vercel.json'));
  assert.equal(v.cleanUrls, true);
  const map = Object.fromEntries((v.rewrites || []).map((x) => [x.source, x.destination]));
  assert.deepEqual(map, { '/cards/fees': '/cards-fees.html', '/cards/apply': '/cards-apply.html', '/cards/portal': '/cards-portal.html' });
  for (const d of Object.values(map)) assert.ok(fs.existsSync(path.join(root, d)), d);
  assert.ok(fs.existsSync(path.join(root, 'cards.html'))); // /cards is served by cleanUrls
});

test('generated parts of the cards pages match the config and fee data files', () => {
  for (const f of B.PAGES) assert.equal(B.render(f, read(f)), read(f), f + ' is out of step: run `npm run build-cards` in azure/');
});

test('fees page lists every row of the data file', () => {
  const data = require(path.join(root, 'cards-fees-data.js'));
  const html = read('cards-fees.html');
  for (const g of data.groups) for (const r of g.rows) {
    assert.ok(html.includes('<dt>' + r.label + '</dt><dd>' + r.value + '</dd>'), r.label);
  }
});

// Copy rules for everything a client can read on the new pages (markup, text, alt text, data files).
const BANNED = [
  /mastercard/i, /maestro/i, /amex/i,
  /crypto/i, /instant/i, /guarantee/i, /regulated/i, /vault/i, /delta\s*pay/i, /deltapay/i, /account manager/i,
  /wasabi/i, /didit/i, /blockriver/i, /kanzum/i, /finlego/i, /transfermate/i, /openpayd/i, /bloxfi/i, /\bequals\b/i, /\byty\b/i, /sumsub/i,
];
test('copy check: no banned words or partner names on the cards pages or their data', () => {
  const files = [...ROUTES.map((r) => r.file), 'cards.css', 'cards-config.js', 'cards-fees-data.js', 'assets/scheme-mark.svg'];
  for (const f of files) {
    const t = read(f);
    for (const re of BANNED) { const m = re.exec(t); assert.equal(m, null, f + ' contains "' + (m && m[0]) + '" near: ' + (m && t.slice(Math.max(0, m.index - 40), m.index + 40))); }
  }
});

test('copy check: contact address, one scheme logo, no decorative rule before labels', () => {
  for (const r of ROUTES) {
    const t = read(r.file);
    assert.ok(!/support@(?!delta-bridge\.io)/.test(t), r.file);
    assert.ok((t.match(/scheme-mark\.svg/g) || []).length <= 1, r.file + ' shows more than one scheme logo');
    assert.ok(!/(mastercard|visa)/i.test(t.replace(/<svg[\s\S]*?<\/svg>/g, '')) , r.file + ' names a card scheme in text');
  }
  assert.equal((read('cards.html').match(/scheme-mark\.svg/g) || []).length, 1);
  assert.match(read('cards.html'), /support@delta-bridge\.io/);
  const css = read('cards.css');
  assert.ok(!/eyebrow[^{]*::(before|after)/.test(css), 'cards.css must not add a rule before eyebrow labels');
});

test('card scheme: Visa only, one mark per card, no other scheme anywhere on the cards pages', () => {
  const files = [...ROUTES.map((r) => r.file), 'cards.css', 'cards-config.js', 'cards-fees-data.js', 'assets/scheme-mark.svg'];
  for (const f of files) assert.ok(!/mastercard|maestro|amex|american express|unionpay|discover|#EB001B|#F79E1B|#FF5F00/i.test(read(f)), f + ' carries a non-Visa scheme mark or name');
  const mark = read('assets/scheme-mark.svg');
  assert.match(mark, /aria-label="Visa"/);
  assert.equal((mark.match(/<svg\b/g) || []).length, 1);
  assert.equal((read('cards.html').match(/class="scheme"/g) || []).length, 1, 'one scheme mark on the one card');
});

test('style rules: one upright gold phrase in each hero headline, no italic, no label rule', () => {
  const css = read('cards.css');
  assert.match(css, /\.gold\{color:#E6B84A;font-style:normal\}/);
  assert.ok(!/font-style:\s*italic/.test(css), 'no italic in cards.css');
  for (const r of ROUTES) {
    const t = read(r.file);
    assert.ok(!/class="[^"]*\brule\b/.test(t), r.file + ' has a rule element');
    assert.ok(!/<(h1|h2)[^>]*>[^<]*<(em|i)\b/.test(t), r.file + ' italic in a headline');
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(t)[1];
    assert.equal((h1.match(/class="gold"/g) || []).length, 1, r.file + ' h1 needs exactly one gold phrase');
    for (const m of t.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)) assert.ok((m[1].match(/class="gold"/g) || []).length <= 1, r.file + ' h2 with more than one gold phrase');
  }
});

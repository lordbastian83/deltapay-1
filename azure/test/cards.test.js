const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const S = require('../src/lib/static');
const B = require('../scripts/build-cards');

const root = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const get = (p, method = 'GET', env = {}) => S.serve(p, method, root, { env });
const P = require('../src/lib/card-programme');
const ON = { CARD_PROGRAMME_ENABLED__DELTAPAY: 'true' };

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
  // committed (programme off): the CRM URL waits in data-href; with the flag on it is the button's href
  assert.ok(read('cards-apply.html').includes('data-crm="apply" data-href="' + cfg.APPLY_URL + '"'));
  assert.ok(read('cards-portal.html').includes('data-crm="portal" data-href="' + cfg.PORTAL_URL + '"'));
  assert.ok(get('cards/apply', 'GET', ON).buffer.toString().includes('data-crm="apply" href="' + cfg.APPLY_URL + '"'));
  assert.ok(get('cards/portal', 'GET', ON).buffer.toString().includes('data-crm="portal" href="' + cfg.PORTAL_URL + '"'));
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
  /cross[\s-]*border/i, /white[\s-]*label/i,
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

test('style rules: one upright Delta accent phrase in each hero headline, no italic, no label rule', () => {
  const css = read('cards.css');
  // class name kept as .gold to keep the HTML small; the colour is Delta Blue on light, --tint on Ink bands
  assert.match(css, /\.gold\{color:var\(--blue\);font-style:normal\}/);
  assert.match(css, /\.dark \.gold\{color:var\(--tint\)\}/);
  assert.ok(!/font-style:\s*italic/.test(css), 'no italic in cards.css');
  for (const r of ROUTES) {
    const t = read(r.file);
    assert.ok(!/class="[^"]*\brule\b/.test(t), r.file + ' has a rule element');
    assert.ok(!/<(h1|h2)[^>]*>[^<]*<(em|i)\b/.test(t), r.file + ' italic in a headline');
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(t)[1];
    assert.equal((h1.match(/class="gold"/g) || []).length, 1, r.file + ' h1 needs exactly one accent phrase');
    for (const m of t.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)) assert.ok((m[1].match(/class="gold"/g) || []).length <= 1, r.file + ' h2 with more than one accent phrase');
  }
});

// No Vault Gold (or any gold) on the cards pages or the files only they use. Scoped to the cards files on purpose.
const CARDS_FILES = [...ROUTES.map((r) => r.file), 'cards.css', 'cards-config.js', 'cards-fees-data.js', 'assets/scheme-mark.svg'];
test('brand: no gold colour on the cards pages or their assets', () => {
  const GOLD = [/#e6b84a\b/i, /#d4af37\b/i, /#c9a227\b/i, /#ffd700\b/i, /#b8860b\b/i, /:\s*gold\b/i, /rgba?\(\s*230\s*,\s*184\s*,\s*74\b/i];
  for (const f of CARDS_FILES) {
    const t = read(f);
    for (const re of GOLD) { const m = re.exec(t); assert.equal(m, null, f + ' contains gold "' + (m && m[0]) + '"'); }
  }
  // heroes sit on paper like the rest of the site; Ink is only the closing band and the footer
  for (const r of ROUTES) assert.match(read(r.file), /<section class="hero paper chero">/, r.file);
});

test('brand: scroll reveal never leaves cards-page sections invisible', () => {
  assert.match(read('cards.css'), /\.rvl\.pre\{opacity:1;transform:none\}/);
  assert.match(read('styles.css'), /\.rvl\.pre\{opacity:0;/, 'the rest of the site keeps its reveal');
});

// The card CTAs while CARD_PROGRAMME_ENABLED__DELTAPAY is off (the default) and on.
const visible = (html) => html.replace(/<p [^>]*data-when="on" hidden>[\s\S]*?<\/p>/g, '');
const CTA_HREF = /\shref="(\/cards\/apply|\/cards\/portal|https:\/\/crm\.delta-bridge\.io[^"]*)"/;

test('card programme flag: only true/1/on/yes (any case) turn it on; unset is off', () => {
  for (const v of ['true', 'TRUE', 'True', '1', 'on', 'ON', 'yes', 'Yes', ' yes ']) assert.equal(P.enabled({ CARD_PROGRAMME_ENABLED__DELTAPAY: v }), true, JSON.stringify(v));
  for (const v of [undefined, null, '', ' ', 'false', '0', 'off', 'no', 'enabled', '2', 'y']) assert.equal(P.enabled({ CARD_PROGRAMME_ENABLED__DELTAPAY: v }), false, JSON.stringify(v));
  assert.equal(P.enabled({}), false);
});

test('programme off (env unset): every Order / portal CTA is a muted Coming soon, with no link', () => {
  for (const env of [{}, { CARD_PROGRAMME_ENABLED__DELTAPAY: '' }, { CARD_PROGRAMME_ENABLED__DELTAPAY: 'false' }]) {
    for (const r of ROUTES) {
      const html = get(r.url, 'GET', env).buffer.toString();
      assert.ok(html === read(r.file), r.url + ' is served as committed when off');
      const m = CTA_HREF.exec(visible(html));
      assert.equal(m, null, r.url + ' links to ' + (m && m[1]) + ' while the programme is off');
      const spans = html.match(/<span [^>]*\bdata-cta="[^"]*"[^>]*>[^<]*<\/span>/g) || [];
      assert.ok(spans.length >= 1, r.url + ' has a Coming soon CTA');
      for (const s of spans) {
        assert.match(s, /class="[^"]*\bsoon\b/); assert.match(s, /aria-disabled="true"/); assert.match(s, />[^<]*Coming soon<\/span>$/);
        assert.ok(!/\shref=/.test(s), s);
      }
    }
  }
  const cards = get('cards').buffer.toString(), fees = get('cards/fees').buffer.toString();
  assert.equal((cards.match(/data-cta="Order your card"/g) || []).length, 2, '/cards hero and closing Order CTAs');
  assert.equal((cards.match(/data-cta="Already have a card\? Open the card portal"/g) || []).length, 1, '/cards portal link');
  assert.equal((fees.match(/data-cta="Order your card"/g) || []).length, 1, '/cards/fees closing Order CTA');
  // the fee links stay real links
  assert.ok(cards.includes('<a class="btn line" href="/cards/fees">See the fees</a>'));
  assert.ok(cards.includes('<a class="btn line-w" href="/cards/fees">See the fees</a>'));
  assert.match(cards, /<a class="tlink" href="\/cards\/fees">All fees on one page /);
  assert.match(read('cards.css'), /\.btn\.soon,\.btn\.soon:hover\{[^}]*color:var\(--graphite\)/);
});

test('programme on: the original links come back on every cards page', () => {
  const cfg = require(path.join(root, 'cards-config.js'));
  const ARROW = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const want = {
    'cards': ['<a class="btn accent" href="/cards/apply">Order your card</a>', '<a class="tlink" href="/cards/portal">Already have a card? Open the card portal ' + ARROW + '</a>', '<a class="btn white" href="/cards/apply">Order your card</a>', 'The <a href="/cards/apply">apply page</a> and the <a href="/cards/portal">portal page</a>'],
    'cards/fees': ['<a class="btn white" href="/cards/apply">Order your card</a>'],
    'cards/apply': ['<a class="btn accent" data-crm="apply" href="' + cfg.APPLY_URL + '">Continue to your application</a>', '<a class="tlink" href="/cards/portal">Already applied? Open the card portal ' + ARROW + '</a>', '<p class="exit" data-when="on">You will leave delta-bridge.io'],
    'cards/portal': ['<a class="btn accent" data-crm="portal" href="' + cfg.PORTAL_URL + '">Open the card portal</a>', '<a class="tlink" href="/cards/apply">No card yet? Order your card ' + ARROW + '</a>', '<p class="exit" data-when="on">You will leave delta-bridge.io'],
  };
  for (const v of ['true', '1', 'ON', 'yes']) for (const [url, parts] of Object.entries(want)) {
    const res = get(url, 'GET', { CARD_PROGRAMME_ENABLED__DELTAPAY: v });
    assert.equal(res.status, 200);
    const html = res.buffer.toString();
    for (const p of parts) assert.ok(html.includes(p), url + ' missing ' + p.slice(0, 70));
    assert.ok(!/Coming soon|\bsoon\b"|data-cta=|data-when="off"| hidden>/.test(html), url + ' still shows the off state');
    assert.match(html.replace(/<[^>]+>/g, ''), ROUTES.find((r) => r.url === url).h1);
  }
  assert.equal(get('cards', 'HEAD', ON).buffer.length, 0);
  // other pages are never rewritten
  assert.ok(get('', 'GET', ON).buffer.equals(fs.readFileSync(path.join(root, 'index.html'))));
});

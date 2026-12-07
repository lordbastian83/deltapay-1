const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const S = require('../src/lib/static');
const B = require('../scripts/build-cards');

const root = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const lf = (s) => s.split(String.fromCharCode(13)).join('');
const get = (p, method = 'GET', env = {}) => S.serve(p, method, root, { env });
const P = require('../src/lib/card-programme');
const OFF = { CARD_PROGRAMME_ENABLED__DELTAPAY: 'false' };

const ROUTES = [
  { url: 'cards', file: 'cards.html', h1: /A card that spends from your stablecoins/ },
  { url: 'cards/how-it-works', file: 'cards-how-it-works.html', h1: /How the card works/ },
  { url: 'cards/faq', file: 'cards-faq.html', h1: /The card, answered plainly/ },
  { url: 'cards/apply', file: 'cards-apply.html', h1: /Order your card/ },
  { url: 'cards/portal', file: 'cards-portal.html', h1: /Your card portal/ },
];
// Cards pages and the files only they use. Brand and copy checks are scoped to these on purpose (not the whole site).
// The official Visa Brand Mark files, byte-for-byte as supplied by Visa (sha256 of the originals). Never edit them.
const VISA_MARKS = {
  'assets/visa-brand-mark-white.svg': 'e55eb945e3ef13a94cc4e0e5902b8e12743f8c8198ec7b974007acf7083eb0cf',
  'assets/visa-brand-mark-blue.svg': 'eff70aaab94e01d4b1ae2271d2056078686667eb834e3efcdd7b10cc20350523',
};
const VISA_IMG = '<img class="scheme" src="/assets/visa-brand-mark-white.svg" alt="Visa">';
const CARDS_FILES = [...ROUTES.map((r) => r.file), 'cards.css', 'cards-config.js', ...Object.keys(VISA_MARKS)];
const textOf = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]+>/g, ' ');

test('the cards routes serve 200 with the right page', () => {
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
  assert.deepEqual([get('cards.html').status, get('cards.html').headers.Location], [308, '/cards']);
  assert.deepEqual([get('cards-how-it-works.html').status, get('cards-how-it-works.html').headers.Location], [308, '/cards/how-it-works']);
  assert.deepEqual([get('cards-faq.html').status, get('cards-faq.html').headers.Location], [308, '/cards/faq']);
  assert.deepEqual([get('cards/faq/').status, get('cards/faq/').headers.Location], [308, '/cards/faq']);
  assert.deepEqual([get('cards/how-it-works.html').status, get('cards/how-it-works.html').headers.Location], [308, '/cards/how-it-works']);
  assert.deepEqual([get('cards/portal.html').status, get('cards/portal.html').headers.Location], [308, '/cards/portal']);
  assert.equal(get('cards/nope').status, 404);
  assert.equal(get('cards/fees/x').status, 404);
  // the pricing page is retired: every old address 308s to /cards
  for (const p of ['cards/fees', 'cards/fees.html', 'cards-fees', 'cards-fees.html']) assert.deepEqual([get(p).status, get(p).headers.Location], [308, '/cards'], p);
  assert.deepEqual([get('cards/fees/').status, get('cards/fees/').headers.Location], [308, '/cards/fees']);
  for (const a of ['cards.css', 'cards-config.js', ...Object.keys(VISA_MARKS)]) assert.equal(get(a).status, 200, a);
  assert.equal(get('assets/scheme-mark.svg').status, 404, 'the typeset stand-in is retired');
  assert.equal(get('cards-fees-data.js').status, 404, 'the fee figures file is retired: no prices on the site');
});

test('the cards pages are noindex like the rest of the site, and the cards sub-navigation links the three public pages', () => {
  const cfg = require(path.join(root, 'cards-config.js'));
  for (const r of ROUTES) {
    const t = read(r.file);
    assert.match(t, /<meta name="robots" content="noindex, nofollow">/, r.file);
    const nav = /<nav class="cnav" aria-label="Cards">[\s\S]*?<\/nav>/.exec(t);
    assert.ok(nav, r.file + ' has the cards sub-navigation');
    for (const h of ['/cards', '/cards/how-it-works', '/cards/faq']) assert.ok(nav[0].includes('href="' + h + '"'), r.file + ' sub-nav links ' + h);
    assert.ok(!nav[0].includes('/cards/fees') && !/>Pricing</.test(nav[0]), r.file + ' has no Pricing tab');
  }
  // the how-it-works and FAQ pages are not in the site-wide header
  const header = /<header class="nav">[\s\S]*?<\/header>/.exec(read('cards.html'))[0];
  assert.ok(!/cards\/(how-it-works|faq)/.test(header));
  // committed (ordering open): the CRM URL is the button's href, same tab
  assert.ok(read('cards-apply.html').includes('<a class="btn accent" href="' + cfg.APPLY_URL + '" data-crm="apply" data-off="call">Order a card</a>'));
  assert.ok(read('cards-portal.html').includes('<a class="btn accent" href="' + cfg.PORTAL_URL + '" data-crm="portal" data-off="call">Open the card portal</a>'));
  assert.equal(cfg.APPLY_URL, 'https://crm.delta-bridge.io/apply/start', 'the Delta card sign-up (CRM: apply/dp/begin)');
  assert.match(cfg.APPLY_URL, /^https:\/\/crm\.delta-bridge\.io\//);
  assert.match(cfg.PORTAL_URL, /^https:\/\/crm\.delta-bridge\.io\//);
  assert.equal(cfg.SUPPORT_EMAIL, 'support@delta-bridge.io');
});

test('header and footer on every cards page are the site ones, with the payments tagline omitted', () => {
  const home = read('index.html');
  const footer = (s) => /<footer>[\s\S]*<\/footer>/.exec(s)[0];
  const ctas = (s) => /<div class="nav-cta">[\s\S]*?<\/div>/.exec(s)[0];
  const TAGLINE = '<p>Stablecoins and local currency.<br>Both ways, with a person on the line.</p>';
  assert.ok(footer(home).includes(TAGLINE), 'the rest of the site keeps the tagline');
  for (const r of ROUTES) {
    const page = read(r.file);
    assert.equal(lf(footer(page)), lf(footer(home).replace(TAGLINE, '')), r.file + ' footer (payments tagline omitted)');
    assert.ok(!footer(page).includes('Both ways, with a person on the line'), r.file);
    assert.ok(footer(page).includes('Delta Bridge arranges payments between stablecoins and bank accounts'), r.file + ' legal line stays');
    assert.equal(lf(ctas(page)), lf(ctas(home)), r.file + ' header actions (Book a call, Get started -> /register)');
    assert.match(page, /<a href="\/cards" aria-current="page">Cards<\/a>/, r.file);
  }
});

test('cards pages are about cards only: no payments cross-sell in the page body', () => {
  // body = between the site header and the site footer; the shared nav and the legal footer line are checked above
  const body = (s) => /<\/header>([\s\S]*)<footer>/.exec(s)[1];
  for (const r of ROUTES) {
    const b = body(read(r.file)), t = textOf(b);
    assert.ok(!/Payments,\s*both ways/i.test(t), r.file + ' has no "Payments, both ways" section');
    assert.ok(!/how payments work/i.test(t), r.file + ' has no "How payments work" link');
    assert.ok(!/also arranges payments/i.test(t), r.file + ' does not sell payments');
    assert.ok(!/price a payment/i.test(t), r.file);
    assert.ok(!/href="\/#(how|try)"/.test(b), r.file + ' body does not link to the payments sections of the home page');
  }
  // the feature blocks left behind sit in a full row: three rows on /cards, three columns on how-it-works
  assert.equal((/<div class="frows">([\s\S]*?)<\/div><\/div><\/section>/.exec(read('cards.html'))[1].match(/<div><h2>/g) || []).length, 3);
  const feats = /<div class="feats trio">([\s\S]*?)<\/div>\s*<p class="cnote/.exec(read('cards-how-it-works.html'));
  assert.ok(feats, 'how-it-works uses the three-column feature grid');
  assert.equal(feats[1].match(/class="feat strong"/g).length, 3);
  assert.ok(!read('cards.css').includes('.feats.two'), 'the retired two-column modifier is gone');
});

test('vercel.json rewrites the nested cards URLs to files that exist, matching the Azure routes', () => {
  const v = JSON.parse(read('vercel.json'));
  assert.equal(v.cleanUrls, true);
  const map = Object.fromEntries((v.rewrites || []).map((x) => [x.source, x.destination]));
  assert.deepEqual(map, {
    '/cards/how-it-works': '/cards-how-it-works.html', '/cards/faq': '/cards-faq.html',
    '/cards/apply': '/cards-apply.html', '/cards/portal': '/cards-portal.html',
  });
  for (const d of Object.values(map)) assert.ok(fs.existsSync(path.join(root, d)), d);
  assert.ok(fs.existsSync(path.join(root, 'cards.html'))); // /cards is served by cleanUrls
  for (const [src, dest] of Object.entries(map)) assert.equal(S.CARDS[src.slice(1)], dest.slice(1), src);
  assert.deepEqual(B.PAGES.slice().sort(), ROUTES.map((r) => r.file).sort());
});

test('generated parts of the cards pages match the config and fee data files', () => {
  for (const f of B.PAGES) assert.equal(B.render(f, read(f)), read(f), f + ' is out of step: run `npm run build-cards` in azure/');
});

// No prices on the marketing site (Seb, 7 Dec 2026): the fee schedule lives in the CRM and the card portal.
test('no prices: no money figures, percentages or fee tables on any cards page, in their meta or in their data', () => {
  assert.ok(!fs.existsSync(path.join(root, 'cards-fees-data.js')), 'the fee figures file is retired');
  for (const f of CARDS_FILES.filter((x) => /\.(html|js)$/.test(x))) {
    const t = read(f).replace(/<svg[\s\S]*?<\/svg>/g, '');
    for (const re of [/[$£€]\s?\d/, /\d+(\.\d+)?\s?%/, /\bfrom \$/i, /\bUSD\s?\d/, /<table\b/, /cards:(figures|fees|floor|updated|minload|blocked)/, /minimum load is/i]) {
      const m = re.exec(t);
      assert.equal(m, null, f + ' has "' + (m && m[0]) + '" near: ' + (m && t.slice(Math.max(0, m.index - 40), m.index + 40)));
    }
  }
});

test('/cards/fees is retired: no page, no Pricing tab, no See pricing button, no link to it, no fee hints', () => {
  assert.ok(!fs.existsSync(path.join(root, 'cards-fees.html')));
  const HINTS = [/one fee when/i, /monthly (card )?fee/i, /lower on larger/i, /minimum load/i, /small (fees|payments)/i, /a little more/i, /every fee/i, /how the card is priced/i, /see pricing/i, /\bpricing\b/i, /for the figures/i];
  for (const f of [...ROUTES.map((r) => r.file), 'index.html', 'platform.html', 'contact.html', 'terms.html', 'privacy.html', 'register.html', 'sitemap.xml', 'site.js']) {
    const t = read(f);
    assert.doesNotMatch(t, /\/cards\/fees|cards-fees/, f + ' links to the retired pricing page');
    // site.js keeps a code comment about the payments price estimator; the hints are checked on the pages and the sitemap
    if (f !== 'site.js') for (const re of HINTS) { const m = re.exec(t); assert.equal(m, null, f + ' says "' + (m && m[0]) + '"'); }
  }
  // where the card cannot be used stays, in the FAQ (the how-it-works page links to it)
  assert.match(read('cards-faq.html'), /<details open id="blocked"><summary>Where can’t the card be used\?<\/summary><p>Food ordering and takeaway apps, money transfer and digital-currency sites, gift cards, petrol stations, dating and adult sites, and gambling\.<\/p>/);
  assert.ok(read('cards-how-it-works.html').includes('<a href="/cards/faq#blocked">where the card cannot be used</a>'));
});

// Delta Bridge offers virtual cards only (Seb, 6 Dec 2026): no physical card, plastic, ATM cash or card delivery anywhere.
test('virtual only: no physical, plastic, ATM or card-delivery copy on the cards pages or their data', () => {
  for (const f of CARDS_FILES) {
    const t = read(f);
    for (const re of [/physical/i, /plastic/i, /\bATMs?\b/i, /\bPIN\b/, /cash from/i, /deliver(y|ed|s)?\b/i, /in the UK/i, /order a (physical|new) one/i]) {
      const m = re.exec(t);
      assert.equal(m, null, f + ' says "' + (m && m[0]) + '" near: ' + (m && t.slice(Math.max(0, m.index - 40), m.index + 40)));
    }
  }
  for (const r of ROUTES) assert.doesNotMatch(read(r.file), /Virtual and physical|virtual or physical/i, r.file);
});

test('virtual only: the /cards hero shows the virtual card on a phone screen (card portal), with no chip', () => {
  const cards = read('cards.html');
  const stage = /<div class="cardstage">[\s\S]*?<p class="sample">Sample card and activity<\/p><\/div>/.exec(cards);
  assert.ok(stage, 'the hero has the phone stage');
  assert.match(stage[0], /^<div class="cardstage"><div class="handset"><div class="screen">/);
  assert.ok(stage[0].includes(VISA_IMG), 'the card on the screen carries the one official Visa mark');
  assert.match(stage[0], /<span class="kind">Virtual<\/span>/);
  assert.match(stage[0], /<div class="sbar"><span>Card portal<\/span>/);
  assert.doesNotMatch(cards + read('cards.css'), /class="chip"|\.chip\b/, 'no card chip: the card is virtual');
  // the sample balance is the sum of the sample activity
  assert.match(stage[0], /<b>1,501\.40<\/b>/);
  assert.ok(stage[0].includes('−412.60') && stage[0].includes('−86.00') && stage[0].includes('+2,000.00'));
  const css = read('cards.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/\.(figpanel|cfig|ftable)\b/.test(css), 'the retired figure panel and fee table styles are gone');
  assert.match(css, /\.handset\{/);
});

test('virtual only: meta descriptions and closing bands describe virtual cards', () => {
  assert.match(read('cards.html'), /<meta name="description" content="[^"]*Virtual cards[^"]*">/);
  assert.match(read('cards-faq.html'), /<meta name="description" content="[^"]*virtual cards[^"]*">/);
  for (const f of ['cards.html', 'cards-how-it-works.html', 'cards-faq.html']) {
    const band = /<section class="cta bluebg">[\s\S]*?<\/section>/.exec(read(f))[0];
    assert.match(band, /<p class="lead">Virtual cards, funded with stablecoins\./, f);
  }
  assert.ok(!/Are the cards virtual or physical/.test(read('cards-faq.html')));
});

// Copy rules for everything a client can read on the cards pages (markup, text, alt text, data files).
const BANNED = [
  /mastercard/i, /maestro/i, /amex/i,
  /crypto/i, /instant/i, /guarantee/i, /regulated/i, /vault/i, /delta\s*pay/i, /deltapay/i, /account manager/i,
  /cross[\s-]*border/i, /white[\s-]*label/i, /a few minutes/i, /not a bank/i, /licensed/i,
  /wasabi/i, /didit/i, /blockriver/i, /kanzum/i, /finlego/i, /transfermate/i, /openpayd/i, /bloxfi/i, /\bequals\b/i, /\byty\b/i, /sumsub/i,
];
test('copy check: no banned words or partner names on the cards pages or their data', () => {
  for (const f of CARDS_FILES) {
    const t = read(f);
    for (const re of BANNED) { const m = re.exec(t); assert.equal(m, null, f + ' contains "' + (m && m[0]) + '" near: ' + (m && t.slice(Math.max(0, m.index - 40), m.index + 40))); }
  }
});

test('copy check: cards are ordered, not applied for', () => {
  for (const r of ROUTES) {
    // "your fees, as they apply to you" on the portal is ordinary English, not an Apply action
    const t = textOf(read(r.file)).replace(/as they apply to you/g, '');
    const m = /\bappl(y|ied|ies|ication|ications|ying)\b/i.exec(t);
    assert.equal(m, null, r.file + ' says "' + (m && m[0]) + '"');
  }
});

test('copy check: contact address, one scheme logo, no decorative rule before labels', () => {
  for (const r of ROUTES) {
    const t = read(r.file);
    assert.ok(!/support@(?!delta-bridge\.io)/.test(t), r.file);
    assert.ok((t.match(/visa-brand-mark-[a-z]+\.svg/g) || []).length <= 1, r.file + ' shows more than one scheme logo');
    // the only place a scheme is named is the alt text of the one mark
    assert.ok(!/(mastercard|visa)/i.test(t.replace(/<svg[\s\S]*?<\/svg>/g, '').split(VISA_IMG).join('')), r.file + ' names a card scheme in text');
  }
  assert.equal(read('cards.html').split(VISA_IMG).length - 1, 1);
  assert.match(read('cards-faq.html'), /support@delta-bridge\.io/);
  const css = read('cards.css');
  assert.ok(!/eyebrow[^{]*::(before|after)/.test(css), 'cards.css must not add a rule before eyebrow labels');
});

test('card scheme: Visa only, one mark per card, no other scheme anywhere on the cards pages', () => {
  for (const f of CARDS_FILES) assert.ok(!/mastercard|maestro|amex|american express|unionpay|\bdiscover\b|#EB001B|#F79E1B|#FF5F00/i.test(read(f)), f + ' carries a non-Visa scheme mark or name');
  for (const f of Object.keys(VISA_MARKS)) assert.equal((read(f).match(/<svg\b/g) || []).length, 1, f);
  assert.equal((read('cards.html').match(/class="scheme"/g) || []).length, 1, 'one scheme mark on the one card');
});

// Every file in the repo a visitor can be served, or that documents the site (no node_modules, build output or tests).
const SITE_FILES = (() => {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) {
      const rel = d ? d + '/' + e.name : e.name;
      if (e.isDirectory()) { if (!/^(\.git|node_modules|public|test)$/.test(e.name)) walk(rel); }
      else if (/\.(html|css|js|svg|md|json)$/.test(e.name) && e.name !== 'package-lock.json') out.push(rel);
    }
  };
  walk('');
  return out;
})();

test('Visa: the official Brand Mark files are served unaltered (byte-identical to the Visa originals)', () => {
  const crypto = require('crypto');
  for (const [f, sha] of Object.entries(VISA_MARKS)) {
    const bytes = fs.readFileSync(path.join(root, f));
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), sha, f + ' must be the official file, byte for byte');
    const res = get(f);
    assert.equal(res.status, 200, f);
    assert.match(res.headers['Content-Type'], /^image\/svg\+xml/, f);
    assert.ok(res.buffer.equals(bytes), f + ' is served as stored');
  }
  // White on the ink card mock; Blue is kept for paper surfaces
  assert.ok(read('cards.html').includes(VISA_IMG));
  assert.match(read('assets/visa-brand-mark-white.svg'), /fill: #fff;/);
  assert.match(read('assets/visa-brand-mark-blue.svg'), /fill: #1434cb;/);
});

test('Visa: every mark has alt="Visa", no typeset stand-in or old asset remains, no lockup, no effects on the mark', () => {
  let marks = 0;
  for (const f of SITE_FILES) {
    const t = read(f);
    for (const m of t.matchAll(/<img\b[^>]*visa-brand-mark[^>]*>/gi)) { marks++; assert.match(m[0], /\balt="Visa"/, f + ': ' + m[0]); }
    assert.ok(!/scheme-mark/.test(t), f + ' still references the retired scheme-mark.svg');
    assert.ok(!/<text\b[^>]*>\s*VISA\s*<\/text>/i.test(t), f + ' has a typeset VISA stand-in');
    assert.ok(!/\bVISA\b/.test(t), f + ' has an upper-case VISA stand-in');
    assert.ok(!/enabled by visa/i.test(t), f + ' uses the Enabled by Visa lockup');
    assert.ok(!/mastercard|maestro/i.test(t), f + ' names another card scheme');
  }
  assert.equal(marks, 1, 'one Visa mark on the site: the card mock on /cards');
  for (const f of fs.readdirSync(path.join(root, 'assets'))) {
    if (/\.svg$/i.test(f)) assert.ok(VISA_MARKS['assets/' + f], 'assets/' + f + ' is not an official Visa file');
  }
  const css = read('cards.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = /\.cardart \.scheme\{([^}]*)\}/.exec(css);
  assert.ok(rule, 'cards.css styles the mark');
  assert.match(rule[1], /height:48px/, '48px artboard so the visible wordmark is at least 23px');
  assert.match(rule[1], /width:auto/, 'width follows the viewBox, no distortion');
  assert.match(rule[1], /max-width:none/, 'never squeezed by img{max-width:100%}');
  assert.doesNotMatch(rule[1], /margin:/, 'clear space is the official uncropped artboard padding (~0.5x of the visible wordmark); no extra CSS margin');
  assert.ok(!/\.scheme[^{]*\{[^}]*(filter|shadow|outline|opacity|mix-blend|transform|object-fit)/.test(css), 'no effects on the mark');
});

test('style rules: one upright .hl phrase per heading, none on the blue band, no italic, no label rule', () => {
  const css = read('cards.css');
  assert.match(css, /\.hl\{color:var\(--blue\);font-style:normal\}/);
  assert.match(css, /\.dark \.hl\{color:var\(--tint\)\}/);
  assert.ok(!/\.bluebg \.hl/.test(css), 'no highlight colour on the blue band');
  assert.ok(!/font-style:\s*italic/.test(css), 'no italic in cards.css');
  assert.ok(!/one gold phrase/i.test(css), 'cards.css top comment no longer describes the gold rule');
  for (const r of ROUTES) {
    const t = read(r.file);
    assert.ok(!/class="[^"]*\brule\b/.test(t), r.file + ' has a rule element');
    assert.ok(!/<(h1|h2|h3)[^>]*>[^<]*<(em|i)\b/.test(t), r.file + ' italic in a headline');
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(t)[1];
    assert.equal((h1.match(/class="hl"/g) || []).length, 1, r.file + ' h1 needs exactly one highlight phrase');
    for (const m of t.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)) assert.ok((m[1].match(/class="hl"/g) || []).length <= 1, r.file + ' h2 with more than one highlight phrase');
    for (const band of t.matchAll(/<section class="cta bluebg">[\s\S]*?<\/section>/g)) {
      assert.ok(!/class="hl"/.test(band[0]), r.file + ' highlight on the blue band');
      assert.ok(!/class="btn (accent|line)[ "]/.test(band[0]), r.file + ' blue band uses .btn.white and .btn.line-w only');
    }
  }
  // closing bands are blue, not Ink
  for (const f of ['cards.html', 'cards-how-it-works.html', 'cards-faq.html']) {
    assert.equal((read(f).match(/<section class="cta bluebg">/g) || []).length, 1, f);
    assert.ok(!/ctadark|cta dark/.test(read(f)), f);
  }
});

test('brand: no gold colour and no .gold class on the cards pages or their assets', () => {
  const GOLD = [/#e6b84a\b/i, /#d4af37\b/i, /#c9a227\b/i, /#ffd700\b/i, /#b8860b\b/i, /:\s*gold\b/i, /rgba?\(\s*230\s*,\s*184\s*,\s*74\b/i,
    /class="[^"]*\bgold\b/, /\.gold\b/];
  for (const f of CARDS_FILES) {
    const t = read(f);
    for (const re of GOLD) { const m = re.exec(t); assert.equal(m, null, f + ' contains gold "' + (m && m[0]) + '"'); }
  }
  // no second typeface on the cards pages
  for (const f of CARDS_FILES) assert.ok(!/\bInter\b/.test(read(f)), f + ' loads or names Inter');
  // heroes sit on paper like the rest of the site; Ink is only the footer
  for (const r of ROUTES) assert.match(read(r.file), /<section class="hero paper chero">/, r.file);
});

test('brand: scroll reveal never leaves cards-page sections invisible', () => {
  assert.match(read('cards.css'), /\.rvl\.pre\{opacity:1;transform:none\}/);
  assert.match(read('styles.css'), /\.rvl\.pre\{opacity:0;/, 'the rest of the site keeps its reveal');
  for (const r of ROUTES) assert.match(read(r.file), /<link rel="stylesheet" href="\/cards\.css">/, r.file);
});

// The card CTAs: ordering is open by default (committed HTML); CARD_PROGRAMME_ENABLED__DELTAPAY=false on the site app closes it.
const CAL = 'https://calendly.com/delta-bridge/15-min-discovery-call';
const APPLY = 'https://crm.delta-bridge.io/apply/start';
const ORDER_HREF = /\shref="(\/cards\/apply[^"]*|\/cards\/portal[^"]*|https:\/\/crm\.delta-bridge\.io[^"]*)"/;

test('card programme flag: unset, empty or true is open; only false/0/off/no (any case) close ordering', () => {
  for (const v of [undefined, null, '', ' ', 'true', 'TRUE', '1', 'on', 'yes', 'enabled']) assert.equal(P.enabled({ CARD_PROGRAMME_ENABLED__DELTAPAY: v }), true, JSON.stringify(v));
  for (const v of ['false', 'FALSE', 'False', '0', 'off', 'OFF', 'no', 'No', ' no ']) assert.equal(P.enabled({ CARD_PROGRAMME_ENABLED__DELTAPAY: v }), false, JSON.stringify(v));
  assert.equal(P.enabled({}), true);
});

test('ordering open (default): every card CTA is "Order a card" to the Delta card sign-up, same tab', () => {
  const n = (f, re) => (read(f).match(re) || []).length;
  for (const env of [{}, { CARD_PROGRAMME_ENABLED__DELTAPAY: '' }, { CARD_PROGRAMME_ENABLED__DELTAPAY: 'true' }]) {
    for (const r of ROUTES) {
      const html = get(r.url, 'GET', env).buffer.toString();
      assert.ok(html === read(r.file), r.url + ' is served as committed while open');
      assert.doesNotMatch(html, /coming soon|\bsoon\b|aria-disabled|data-cta=|data-href=/i, r.url + ' carries an old state');
      for (const a of html.match(/<a [^>]*data-crm="apply"[^>]*>[^<]*<\/a>/g) || []) {
        assert.ok(a.includes(' href="' + APPLY + '"'), a);
        assert.doesNotMatch(a, /target=/, 'a sign-up flow opens in the same tab: ' + a);
        assert.match(a, />Order a card<\/a>$/, a);
      }
      // the closed-state blocks are committed hidden
      for (const m of html.matchAll(/<(p|h2) [^>]*data-when="off"[^>]*>/g)) assert.match(m[0], /\shidden>$/, r.url + ' ' + m[0]);
      for (const m of html.matchAll(/<(p|h2) [^>]*data-when="on"[^>]*>/g)) assert.doesNotMatch(m[0], /\bhidden\b/, r.url + ' ' + m[0]);
      // the nav Book a call stays exactly as it was
      assert.ok(html.includes('<a class="btn sm line" href="' + CAL + '" target="_blank" rel="noopener">Book a call</a>'), r.url);
    }
  }
  assert.equal(n('cards.html', /data-crm="apply"[^>]*>Order a card</g), 3, '/cards hero, identity-check block and closing band');
  assert.equal(n('cards-how-it-works.html', /data-crm="apply"[^>]*>Order a card</g), 2, 'hero and closing band');
  assert.equal(n('cards-faq.html', /data-crm="apply"[^>]*>Order a card</g), 2, 'hero and closing band');
  assert.equal(n('cards-apply.html', /data-crm="apply"[^>]*>Order a card</g), 1, 'hero');
  assert.equal(n('cards-portal.html', /data-crm="apply"[^>]*>Order a card</g), 1, 'hero, next to Open the card portal');
  assert.equal(n('cards.html', /<a class="tlink" href="\/cards\/portal" data-off="hide">Already have a card\? Open the card portal /g), 1);
  assert.equal(n('cards-apply.html', /<a class="tlink" href="\/cards\/portal" data-off="hide">Already have a card\? Open the card portal /g), 1);
  // the closing bands invite the order
  for (const f of ['cards.html', 'cards-how-it-works.html', 'cards-faq.html']) assert.match(read(f), /<h2 data-when="on">Order your card\.<\/h2>/, f);
  // the portal sign-in line matches the CRM portal: the email on the order and a 6-digit code sent to it
  assert.match(read('cards-portal.html'), /You sign in with the email on your card order and a 6-digit code we send to it\./);
  assert.match(read('cards-faq.html'), /sign in to the card portal with their email and a 6-digit code we send to it\./);
  // button classes: .btn.accent on paper, .btn.white on the blue band
  for (const r of ROUTES) {
    const html = read(r.file);
    const band = (/<section class="cta bluebg">[\s\S]*?<\/section>/.exec(html) || [''])[0];
    for (const s of band.match(/<a class="btn [^"]*"[^>]*data-off="call"/g) || []) assert.match(s, /^<a class="btn white"/, r.file);
    for (const s of html.replace(band, '').match(/<a class="btn [^"]*"[^>]*data-off="call"/g) || []) assert.match(s, /^<a class="btn accent"/, r.file);
  }
  assert.doesNotMatch(read('cards.css'), /\.soon\b/, 'the Coming soon styles are retired');
});

test('ordering closed (site app CARD_PROGRAMME_ENABLED__DELTAPAY=false): every card CTA is a working Book a call link and nothing links to ordering', () => {
  for (const v of ['false', '0', 'off', 'NO']) for (const r of ROUTES) {
    const res = get(r.url, 'GET', { CARD_PROGRAMME_ENABLED__DELTAPAY: v });
    assert.equal(res.status, 200);
    const html = res.buffer.toString();
    const m = ORDER_HREF.exec(html);
    assert.equal(m, null, r.url + ' links to ' + (m && m[1]) + ' while ordering is closed');
    assert.ok(!/<form\b|\baction=|fetch\(|XMLHttpRequest|\/api\/contact|vaultmoney\.io/i.test(html), r.url + ' has a form or an endpoint');
    assert.doesNotMatch(html, /coming soon|\bsoon\b|aria-disabled|data-off=|data-when="on"|Order a card| hidden>/i, r.url + ' still shows the open state');
    const calls = html.match(/<a class="btn (accent|white)" href="[^"]*" target="_blank" rel="noopener">Book a call<\/a>/g) || [];
    assert.ok(calls.length >= 1, r.url + ' has a Book a call CTA in place of ordering');
    for (const a of calls) assert.ok(a.includes('href="' + CAL + '"'), a);
    assert.match(html.replace(/<[^>]+>/g, ''), r.h1, r.url);
  }
  for (const f of ['cards', 'cards/how-it-works', 'cards/faq']) assert.match(get(f, 'GET', OFF).buffer.toString(), /<h2 data-when="off">Talk to us about cards\.<\/h2>/, f);
  assert.equal(get('cards', 'HEAD', OFF).buffer.length, 0);
  // other pages are never rewritten
  assert.ok(get('', 'GET', OFF).buffer.equals(fs.readFileSync(path.join(root, 'index.html'))));
});

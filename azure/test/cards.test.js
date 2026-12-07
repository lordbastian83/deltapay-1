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
const ON = { CARD_PROGRAMME_ENABLED__DELTAPAY: 'true' };

const ROUTES = [
  { url: 'cards', file: 'cards.html', h1: /A card that spends from your stablecoins/ },
  { url: 'cards/fees', file: 'cards-fees.html', h1: /How the card is priced/ },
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
  assert.deepEqual([get('cards/fees/').status, get('cards/fees/').headers.Location], [308, '/cards/fees']);
  assert.deepEqual([get('cards.html').status, get('cards.html').headers.Location], [308, '/cards']);
  assert.deepEqual([get('cards-fees.html').status, get('cards-fees.html').headers.Location], [308, '/cards/fees']);
  assert.deepEqual([get('cards-how-it-works.html').status, get('cards-how-it-works.html').headers.Location], [308, '/cards/how-it-works']);
  assert.deepEqual([get('cards-faq.html').status, get('cards-faq.html').headers.Location], [308, '/cards/faq']);
  assert.deepEqual([get('cards/faq/').status, get('cards/faq/').headers.Location], [308, '/cards/faq']);
  assert.deepEqual([get('cards/how-it-works.html').status, get('cards/how-it-works.html').headers.Location], [308, '/cards/how-it-works']);
  assert.deepEqual([get('cards/portal.html').status, get('cards/portal.html').headers.Location], [308, '/cards/portal']);
  assert.equal(get('cards/nope').status, 404);
  assert.equal(get('cards/fees/x').status, 404);
  for (const a of ['cards.css', 'cards-config.js', ...Object.keys(VISA_MARKS)]) assert.equal(get(a).status, 200, a);
  assert.equal(get('assets/scheme-mark.svg').status, 404, 'the typeset stand-in is retired');
  assert.equal(get('cards-fees-data.js').status, 404, 'the fee figures file is retired: no prices on the site');
});

test('the cards pages are noindex like the rest of the site, and the cards sub-navigation links all four public pages', () => {
  const cfg = require(path.join(root, 'cards-config.js'));
  for (const r of ROUTES) {
    const t = read(r.file);
    assert.match(t, /<meta name="robots" content="noindex, nofollow">/, r.file);
    const nav = /<nav class="cnav" aria-label="Cards">[\s\S]*?<\/nav>/.exec(t);
    assert.ok(nav, r.file + ' has the cards sub-navigation');
    for (const h of ['/cards', '/cards/how-it-works', '/cards/fees', '/cards/faq']) assert.ok(nav[0].includes('href="' + h + '"'), r.file + ' sub-nav links ' + h);
  }
  // the how-it-works and FAQ pages are not in the site-wide header
  const header = /<header class="nav">[\s\S]*?<\/header>/.exec(read('cards.html'))[0];
  assert.ok(!/cards\/(how-it-works|faq)/.test(header));
  // committed (programme off): the CRM URL waits in data-href; with the flag on it is the button's href
  assert.ok(read('cards-apply.html').includes('data-crm="apply" data-href="' + cfg.APPLY_URL + '"'));
  assert.ok(read('cards-portal.html').includes('data-crm="portal" data-href="' + cfg.PORTAL_URL + '"'));
  assert.ok(get('cards/apply', 'GET', ON).buffer.toString().includes('data-crm="apply" href="' + cfg.APPLY_URL + '"'));
  assert.ok(get('cards/portal', 'GET', ON).buffer.toString().includes('data-crm="portal" href="' + cfg.PORTAL_URL + '"'));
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
    '/cards/fees': '/cards-fees.html', '/cards/how-it-works': '/cards-how-it-works.html', '/cards/faq': '/cards-faq.html',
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

test('/cards/fees stays (the CRM and the portal link to it) and explains how the card is priced, without figures', () => {
  const html = read('cards-fees.html');
  assert.match(html, /<title>Card pricing — Delta Bridge<\/title>/);
  assert.deepEqual([...html.matchAll(/<div class="fgroup"><h3>([^<]+)<\/h3><p>/g)].map((m) => m[1]), ['Getting a card', 'Adding funds', 'Spending', 'Other']);
  assert.ok(html.includes('There is no monthly or yearly card fee.'));
  assert.ok(html.includes('<a href="https://calendly.com/delta-bridge/15-min-discovery-call" target="_blank" rel="noopener">Book a call</a> or write to'));
  // where the card cannot be used stays, as a plain list
  const blocked = /<ul class="blocked">([\s\S]*?)<\/ul>/.exec(html)[1];
  assert.deepEqual([...blocked.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]),
    ['Food ordering and takeaway apps', 'Money transfer and digital-currency sites', 'Gift cards', 'Petrol stations', 'Dating and adult sites', 'Gambling']);
  // the cards sub-navigation calls it Pricing everywhere
  for (const r of ROUTES) assert.match(read(r.file), /<a href="\/cards\/fees"( aria-current="page")?>Pricing<\/a>/, r.file);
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
  for (const f of ['cards.html', 'cards-fees.html', 'cards-how-it-works.html', 'cards-faq.html']) {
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
  for (const f of ['cards.html', 'cards-fees.html', 'cards-how-it-works.html', 'cards-faq.html']) {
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

// The card CTAs while CARD_PROGRAMME_ENABLED__DELTAPAY is off (the default) and on.
const ORDER_HREF = /\shref="(\/cards\/apply[^"]*|\/cards\/portal[^"]*|https:\/\/crm\.delta-bridge\.io[^"]*)"/;

test('card programme flag: only true/1/on/yes (any case) turn it on; unset is off', () => {
  for (const v of ['true', 'TRUE', 'True', '1', 'on', 'ON', 'yes', 'Yes', ' yes ']) assert.equal(P.enabled({ CARD_PROGRAMME_ENABLED__DELTAPAY: v }), true, JSON.stringify(v));
  for (const v of [undefined, null, '', ' ', 'false', '0', 'off', 'no', 'enabled', '2', 'y']) assert.equal(P.enabled({ CARD_PROGRAMME_ENABLED__DELTAPAY: v }), false, JSON.stringify(v));
  assert.equal(P.enabled({}), false);
});

const CAL = 'https://calendly.com/delta-bridge/15-min-discovery-call';
test('programme off (env unset): every Order / portal CTA is a working Book a call link, never Coming soon, and nothing can be submitted', () => {
  for (const env of [{}, { CARD_PROGRAMME_ENABLED__DELTAPAY: '' }, { CARD_PROGRAMME_ENABLED__DELTAPAY: 'false' }]) {
    for (const r of ROUTES) {
      const html = get(r.url, 'GET', env).buffer.toString();
      assert.ok(html === read(r.file), r.url + ' is served as committed when off');
      // no live link to ordering or the CRM anywhere in the page, hidden or not
      const m = ORDER_HREF.exec(html);
      assert.equal(m, null, r.url + ' links to ' + (m && m[1]) + ' while the programme is off');
      // nothing posts anywhere
      assert.ok(!/<form\b|\baction=|fetch\(|XMLHttpRequest|\/api\/contact|vaultmoney\.io/i.test(html), r.url + ' has a form or an endpoint');
      assert.doesNotMatch(html, /coming soon|\bsoon\b|aria-disabled/i, r.url + ' reads as unfinished');
      const ctas = html.match(/<a [^>]*\bdata-cta="[^"]*"[^>]*>[^<]*<\/a>/g) || [];
      assert.ok(ctas.length >= 1, r.url + ' has a Book a call CTA in place of ordering');
      for (const a of ctas) {
        assert.match(a, new RegExp('^<a class="btn (accent|white)" href="' + CAL + '" target="_blank" rel="noopener" '), a);
        assert.match(a, />Book a call<\/a>$/, a);
      }
      const door = html.match(/<span [^>]*\bdata-cta="[^"]*"[^>]*>[^<]*<\/span>/g) || [];
      for (const s of door) {
        assert.match(s, /\bhidden\b/);
        assert.match(s, /data-when="on"/);
        assert.match(s, /data-href="\/cards\/portal"/);
        assert.match(s, /><\/span>$/, 'the hidden side door is empty');
      }
    }
  }
  // Book a call uses the real button classes: .btn.accent on heroes and page blocks, .btn.white on the blue band
  for (const r of ROUTES) {
    const html = read(r.file);
    const band = (/<section class="cta bluebg">[\s\S]*?<\/section>/.exec(html) || [''])[0];
    for (const s of band.match(/<a class="btn [^"]*"[^>]*data-cta=/g) || []) assert.match(s, /^<a class="btn white"/, r.file);
    for (const s of html.replace(band, '').match(/<a class="btn [^"]*"[^>]*data-cta=/g) || []) assert.match(s, /^<a class="btn accent"/, r.file);
    if (band) assert.match(band, /<h2 data-when="off">Talk to us about cards\.<\/h2>/, r.file);
  }
  const n = (f, re) => (read(f).match(re) || []).length;
  assert.equal(n('cards.html', /data-cta="Order your card"/g), 3, '/cards hero, order block and closing band');
  assert.equal(n('cards.html', /data-cta="Already have a card\? Open the card portal"/g), 1, '/cards portal side door');
  assert.equal(n('cards-apply.html', /data-cta="Already have a card\? Open the card portal"/g), 1, '/cards/apply portal side door');
  for (const f of ['cards-fees.html', 'cards-how-it-works.html', 'cards-faq.html']) assert.equal(n(f, /data-cta="Order your card"/g), 2, f + ' hero and closing band');
  // the pricing and about links stay real links
  const cards = read('cards.html');
  assert.ok(cards.includes('<a class="btn line" href="/cards/fees">See pricing</a>'));
  assert.ok(cards.includes('<a class="btn line-w" href="/cards/fees">See pricing</a>'));
  assert.ok(read('cards-fees.html').includes('<a class="btn line-w" href="/cards">About the card</a>'));
  assert.doesNotMatch(read('cards.css'), /\.soon\b/, 'the Coming soon styles are retired');
});

test('programme on: the original links come back on every cards page, and no off-state headline is left', () => {
  const cfg = require(path.join(root, 'cards-config.js'));
  const ARROW = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const band = ['<a class="btn white" href="/cards/apply">Order your card</a>', '<h2 data-when="on">Order your card.</h2>'];
  const want = {
    'cards': ['<a class="btn accent" href="/cards/apply">Order your card</a>', '<a class="tlink" href="/cards/portal">Already have a card? Open the card portal ' + ARROW + '</a>', ...band],
    'cards/fees': ['<a class="btn accent" href="/cards/apply">Order your card</a>', ...band],
    'cards/how-it-works': ['<a class="btn accent" href="/cards/apply">Order your card</a>', ...band],
    'cards/faq': ['<a class="btn accent" href="/cards/apply">Order your card</a>', '<p data-when="on">Use Order your card on any cards page.', ...band],
    'cards/apply': ['<a class="btn accent" data-crm="apply" href="' + cfg.APPLY_URL + '">Continue to your order</a>', '<a class="tlink" href="/cards/portal">Already have a card? Open the card portal ' + ARROW + '</a>', '<p class="exit" data-when="on">You will leave delta-bridge.io'],
    'cards/portal': ['<a class="btn accent" data-crm="portal" href="' + cfg.PORTAL_URL + '">Open the card portal</a>', '<p class="exit" data-when="on">You will leave delta-bridge.io'],
  };
  assert.deepEqual(Object.keys(want).sort(), ROUTES.map((r) => r.url).sort());
  for (const v of ['true', '1', 'ON', 'yes']) for (const [url, parts] of Object.entries(want)) {
    const res = get(url, 'GET', { CARD_PROGRAMME_ENABLED__DELTAPAY: v });
    assert.equal(res.status, 200);
    const html = res.buffer.toString();
    for (const p of parts) assert.ok(html.includes(p), url + ' missing ' + p.slice(0, 70));
    assert.ok(!/coming soon|\bsoon\b"|data-cta=|data-when="off"| hidden>/i.test(html), url + ' still shows the off state');
    assert.match(html.replace(/<[^>]+>/g, ''), ROUTES.find((r) => r.url === url).h1);
  }
  assert.equal(get('cards', 'HEAD', ON).buffer.length, 0);
  // other pages are never rewritten
  assert.ok(get('', 'GET', ON).buffer.equals(fs.readFileSync(path.join(root, 'index.html'))));
});

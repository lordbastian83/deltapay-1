// One onboarding entrance (START_URL in site.js), /register retired, no forms that send nothing,
// one "Speak to us" contact route, legal stubs linked, and the client copy rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const S = require('../src/lib/static');

const repo = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
const START = 'https://delta.vaultmoney.io/brand/deltabridge/portal/start.html';
const PAGES = ['index.html', 'platform.html', 'team.html', 'contact.html', 'terms.html', 'privacy.html'];
const WA = 'https://wa.me/447851304190', MAIL = 'mailto:support@delta-bridge.io', TEL = 'tel:+447851304190';
const anchors = (html) => [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({ attrs: m[1], text: m[2].replace(/<[^>]+>/g, '').trim() }));

test('START_URL is set once, in site.js, and nowhere else in the site', () => {
  const js = read('site.js');
  assert.equal((js.match(/var START_URL = /g) || []).length, 1);
  assert.equal(S.startUrl(repo), START);
  assert.match(js, /querySelectorAll\('a\[data-start\]'\)\.forEach\(function \(a\) \{ a\.href = START_URL; \}\)/);
  for (const f of [...PAGES, 'admin.html', 'admin.js', 'styles.css', 'vercel.json', 'azure/src/lib/static.js']) {
    assert.ok(!read(f).includes(START), f + ' must not hard-code the start URL');
  }
});

test('/register and /register.html redirect to the start page, on any root', () => {
  for (const p of ['register', 'register.html']) {
    const r = S.serve(p, 'GET', repo);
    assert.ok([301, 302, 308].includes(r.status), p);
    assert.equal(r.headers.Location, START, p);
    assert.equal(r.buffer.length, 0);
  }
  // A root without site.js (e.g. a test fixture) falls back to the default static root's site.js.
  // STATIC_ROOT is pinned because another test file rebuilds azure/public in parallel.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
  const prev = process.env.STATIC_ROOT;
  process.env.STATIC_ROOT = repo;
  try { assert.equal(S.serve('register', 'GET', tmp).headers.Location, START); } finally {
    if (prev === undefined) delete process.env.STATIC_ROOT; else process.env.STATIC_ROOT = prev;
  }
  assert.ok(!fs.existsSync(path.join(repo, 'register.html')) && !fs.existsSync(path.join(repo, 'register.js')));
  // www still goes to the bare domain first.
  assert.equal(S.serve('register', 'GET', repo, { host: 'www.delta-bridge.io', url: 'https://www.delta-bridge.io/register' }).headers.Location, 'https://delta-bridge.io/register');
});

test('every onboarding CTA uses the constant; nothing links to the old quote form or waitlist', () => {
  const CTA = /^(Get started|Open an account|Apply|Register|Register your business|Request a quote|Get a quote|Get this in writing|Get this quote in writing|Ask for a rate)$/i;
  let n = 0;
  for (const f of PAGES) {
    const html = read(f);
    for (const a of anchors(html)) {
      if (/href="\/register"/.test(a.attrs)) assert.match(a.attrs, /\bdata-start\b/, `${f}: ${a.text}`);
      if (/\bdata-start\b/.test(a.attrs)) { assert.match(a.attrs, /href="\/register"/, `${f}: ${a.text}`); n++; }
      if (CTA.test(a.text)) assert.match(a.attrs, /\bdata-start\b/, `${f}: CTA "${a.text}" must use the start URL`);
    }
    assert.doesNotMatch(html, /#quote|#waitlist|href="#"/, f);
  }
  assert.ok(n >= 6 * 3, 'header, mobile menu and footer CTAs on every page');
});

test('the quote, booking and waitlist forms are gone; no form on the public pages can submit', () => {
  for (const f of PAGES) {
    const html = read(f);
    assert.doesNotMatch(html, /data-demo|data-booking|data-selected-person|class="qform"|class="waitform"|class="booking"/, f);
    assert.doesNotMatch(html, /not switched on|nothing has been sent|Who would you like to speak to|Confirm call|Join the waitlist/i, f);
    assert.doesNotMatch(html, /type="submit"|<input[^>]+type="email"|<textarea/, f);
    for (const form of html.match(/<form\b[^>]*>/g) || []) {
      // Only the home page price calculator is a <form>, and it never submits.
      assert.match(form, /data-calc/, f); assert.match(form, /onsubmit="return false"/, f); assert.doesNotMatch(form, /action=/, f);
    }
  }
  const js = read('site.js');
  assert.doesNotMatch(js, /data-demo|data-booking|fetch\(|XMLHttpRequest|sendBeacon/);
});

test('Speak to us: WhatsApp, email and phone on the contact page and in every footer', () => {
  const contact = read('contact.html');
  const block = contact.slice(contact.indexOf('<div class="speak" id="speak">'));
  assert.ok(contact.includes('<div class="speak" id="speak"><h2>Speak to us</h2>'));
  const links = anchors(block.slice(0, block.indexOf('</div></div>') + 12));
  assert.deepEqual(links.map((a) => a.attrs.match(/href="([^"]+)"/)[1]), [WA, MAIL, TEL]);
  assert.deepEqual(links.map((a) => a.text), ['WhatsApp+44 7851 304190', 'Emailsupport@delta-bridge.io', 'Phone+44 7851 304 190']);
  for (const f of PAGES) {
    const html = read(f);
    const footer = html.slice(html.indexOf('<footer>'));
    assert.ok(footer.includes('<h4>Speak to us</h4>'), f);
    for (const [href, text] of [[WA, 'WhatsApp +44 7851 304190'], [MAIL, 'support@delta-bridge.io'], [TEL, '+44 7851 304 190']]) {
      assert.ok(footer.includes(`href="${href}"`) && footer.includes(`>${text}</a>`), `${f}: ${href}`);
    }
    assert.ok(html.includes('href="/contact#speak"'), f + ': header Speak to us');
  }
  for (const f of ['index.html', 'platform.html']) assert.ok(read(f).includes(`<a href="${WA}"`), f);
});

test('footer Terms and Privacy link to the stub pages, which are served and marked as placeholders', () => {
  for (const f of PAGES) assert.ok(read(f).includes('<a href="/terms">Terms</a><a href="/privacy">Privacy</a>'), f);
  for (const p of ['terms', 'privacy']) {
    const html = S.serve(p, 'GET', repo).buffer.toString();
    assert.match(html, /<!-- PLACEHOLDER: stub copy until the CMO supplies the final text\. -->/, p);
    assert.match(html, new RegExp(`<h1>${p === 'terms' ? 'Terms' : 'Privacy'}</h1>`));
    assert.deepEqual([S.serve(p + '.html', 'GET', repo).status, S.serve(p + '.html', 'GET', repo).headers.Location], [308, '/' + p]);
  }
});

test('client copy rules: no banned phrases on the public pages or in site.js', () => {
  const BANNED = /Delta Pay|crypto|not a bank|regulated partners|white[ -]label|cross-border|Vault ?Money|instant|guarantee|\bregulated\b|account manager/i;
  for (const f of PAGES) {
    const m = read(f).match(BANNED);
    assert.equal(m, null, `${f}: "${m && m[0]}"`);
    assert.match(read(f), /<html lang="en-GB">/, f);
  }
  const js = read('site.js').replace(/var START_URL = '[^']+';/, '');
  assert.equal(js.match(BANNED), null);
  assert.match(read('contact.html'), /stablecoin/i);
});

test('/registrations no longer mentions Vercel', () => {
  assert.doesNotMatch(read('admin.js') + read('admin.html'), /vercel/i);
  assert.match(read('admin.js'), /Enter the admin key\./);
});

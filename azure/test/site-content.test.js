// /register is the live enquiry form and every onboarding CTA goes there; no other forms that send nothing;
// one "Speak to us" contact route, legal stubs linked, and the client copy rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const S = require('../src/lib/static');

const repo = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
const START = 'https://delta.vaultmoney.io/brand/deltabridge/portal/start.html';
const PAGES = ['index.html', 'platform.html', 'team.html', 'contact.html', 'terms.html', 'privacy.html'];
const WA = 'https://wa.me/447851304190', MAIL = 'mailto:support@delta-bridge.io', TEL = 'tel:+447851304190';
const anchors = (html) => [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map((m) => ({ attrs: m[1], text: m[2].replace(/<[^>]+>/g, '').trim() }));
const BANNED = /Delta Pay|crypto|not a bank|regulated partners|white[ -]label|cross-border|Vault ?Money|instant|guarantee|\bregulated\b|account manager/i;

test('START_URL stays in site.js, unused: nothing rewrites the data-start links or hard-codes it elsewhere', () => {
  const js = read('site.js');
  assert.equal((js.match(/var START_URL = /g) || []).length, 1);
  assert.equal(js.match(/START_URL/g).length, 2, 'the comment and the constant only');
  assert.doesNotMatch(js, /a\[data-start\]|\.href\s*=/);
  for (const f of [...PAGES, 'register.html', 'register.js', 'register-phone.js', 'admin.html', 'admin.js', 'styles.css', 'vercel.json', 'azure/src/lib/static.js']) {
    assert.ok(!read(f).includes(START), f + ' must not hard-code the start URL');
  }
});

test('/register serves the form (200, no redirect); /register.html and /register/ 308 to it', () => {
  for (const opts of [undefined, { host: 'delta-bridge.io', url: 'https://delta-bridge.io/register' }]) {
    const r = S.serve('register', 'GET', repo, opts);
    assert.equal(r.status, 200);
    assert.equal(r.headers.Location, undefined);
    assert.match(r.headers['Content-Type'], /^text\/html/);
    assert.ok(r.buffer.equals(fs.readFileSync(path.join(repo, 'register.html'))));
  }
  const html = S.serve('register.html', 'GET', repo), slash = S.serve('register/', 'GET', repo);
  assert.deepEqual([html.status, html.headers.Location], [308, '/register']);
  assert.deepEqual([slash.status, slash.headers.Location], [308, '/register']);
  for (const f of ['register.js', 'register.css', 'register-phone.js']) assert.equal(S.serve(f, 'GET', repo).status, 200, f);
  // www still goes to the bare domain first.
  assert.equal(S.serve('register', 'GET', repo, { host: 'www.delta-bridge.io', url: 'https://www.delta-bridge.io/register' }).headers.Location, 'https://delta-bridge.io/register');
});

test('vercel.json serves /register as a clean URL and redirects nothing but www', () => {
  const v = JSON.parse(read('vercel.json'));
  assert.equal(v.cleanUrls, true);
  assert.equal(v.trailingSlash, false);
  for (const r of v.redirects || []) {
    assert.doesNotMatch(r.source + ' ' + r.destination, /register/);
    assert.ok(r.has && r.has.some((h) => h.type === 'host' && h.value === 'www.delta-bridge.io'), r.source);
  }
  assert.doesNotMatch(JSON.stringify(v.rewrites || []), /register/);
});

test('the register page: one short form with the agreed fields, honeypot, small print, no steps and no autosave to the server', () => {
  const html = read('register.html'), js = read('register.js');
  for (const n of ['ctype', 'name', 'email', 'cc', 'phone', 'company', 'regCountry', 'services', 'monthly', 'message', 'website2']) assert.match(html, new RegExp(`name="${n}"`), n);
  assert.match(html, /<input type="radio" name="ctype" value="company" checked>/);
  assert.match(html, /<input id="f-website2" name="website2" type="text" tabindex="-1" autocomplete="off">/);
  assert.match(html, /<textarea id="f-message" name="message"[^>]*maxlength="500"/);
  assert.match(html, /<button class="rg-btn" type="submit" id="send">Send my details<\/button>/);
  assert.ok(html.includes('By sending this you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.'));
  assert.match(html, /We will reply from support@delta-bridge\.io and send a secure link for the full onboarding pack\./);
  assert.match(html, /<div class="rg-banner" id="banner" role="alert"/);
  for (const f of ['name', 'email', 'phone', 'company']) assert.match(html, new RegExp(`aria-describedby="e-${f}[" ]`), f);
  assert.match(html, /<h1>[^<]+<span class="gold">[^<]+<\/span><\/h1>/);
  assert.match(html, /<script src="\/register-phone\.js" defer><\/script>\s*<script src="\/register\.js" defer><\/script>/);
  // one screen: no rail, steps, progress bar or saving as you go
  assert.doesNotMatch(html + js, /Saves as you go|Save and exit|class="rail"|id="prog"|Step \d of/i);
  assert.doesNotMatch(html + read('register.css'), /class="rule"|eyebrow[^{]*::before/);
  // the only request is the submit
  assert.equal(js.match(/fetch\(/g).length, 1);
  assert.match(js, /fetch\('\/api\/save'/);
  assert.match(js, /submit: true/);
  assert.doesNotMatch(js, /\/api\/(load|upload|intake)/);
  assert.match(js, /localStorage/);
});

test('client copy rules on the register page, its scripts and styles', () => {
  for (const f of ['register.html', 'register.js', 'register-phone.js', 'register.css']) {
    const m = read(f).match(BANNED);
    assert.equal(m, null, `${f}: "${m && m[0]}"`);
  }
  assert.match(read('register.html'), /<html lang="en-GB">/);
  assert.match(read('register.html'), /stablecoins/);
  // the headline phrase (class still .gold) is upright Delta Blue: no <em>/<i> in the headline, no italic, no gold token
  assert.doesNotMatch(read('register.html').match(/<h1>[\s\S]*?<\/h1>/)[0], /<em>|<i>/);
  assert.match(read('register.css'), /\.rg \.gold\{color:var\(--blue\);font-style:normal\}/);
  assert.doesNotMatch(read('register.css'), /--rg-gold/);
  // "Send my details" is the same primary as the header's Get started
  assert.match(read('register.css'), /\.rg-btn\{[^}]*background:var\(--blue\);color:var\(--white\)/);
  assert.match(read('register.css'), /\.rg-btn:hover\{background:var\(--blue-dark\)\}/);
});

test('no Vault Gold (#E6B84A, any casing) in any stylesheet shipped with the site', () => {
  const css = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.css$/i.test(e.name)) css.push(p);
    }
  };
  walk(repo);
  for (const f of ['styles.css', 'register.css', 'admin.css']) assert.ok(css.includes(path.join(repo, f)), `scanned ${f}`);
  for (const f of css) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /#e6b84a/i, path.relative(repo, f));
});

test('every onboarding CTA (data-start) links to /register; nothing links to the old quote form or waitlist', () => {
  const CTA = /^(Get started|Open an account|Apply|Register|Register your business|Request a quote|Get a quote|Get this in writing|Get this quote in writing|Ask for a rate)$/i;
  let n = 0;
  for (const f of [...PAGES, 'register.html']) {
    const html = read(f);
    for (const a of anchors(html)) {
      if (/href="\/register"/.test(a.attrs)) assert.match(a.attrs, /\bdata-start\b/, `${f}: ${a.text}`);
      if (/\bdata-start\b/.test(a.attrs)) { assert.match(a.attrs, /href="\/register"/, `${f}: ${a.text}`); n++; }
      if (CTA.test(a.text)) assert.match(a.attrs, /\bdata-start\b/, `${f}: CTA "${a.text}" must go to /register`);
    }
    assert.doesNotMatch(html, /#quote|#waitlist|href="#"/, f);
  }
  assert.ok(n >= 7 * 3, 'header, mobile menu and footer CTAs on every page');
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

test('team page description, og and twitter text say a named contact handles each payment; no "account manager" in any site file', () => {
  const team = read('team.html');
  for (const re of [/<meta name="description" content="([^"]*)"/, /<meta property="og:description" content="([^"]*)"/, /<meta name="twitter:description" content="([^"]*)"/]) {
    assert.match(team.match(re)[1], /a named contact handles each payment with you\.$/);
  }
  const files = [...PAGES, 'register.html', 'register.js', 'register-phone.js', 'admin.html', 'admin.js', 'sitemap.xml', 'README.md', 'AZURE.md'];
  for (const f of files) assert.doesNotMatch(read(f), /account[ -]manager/i, f);
});

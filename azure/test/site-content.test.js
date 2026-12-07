// /register is the live enquiry form and every onboarding CTA goes there; no other forms that send nothing;
// one "Speak to us" contact route, legal stubs linked, and the client copy rules.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const S = require('../src/lib/static');

const repo = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
const START = 'https://delta.vaultmoney.io/brand/deltabridge/portal/start.html';
const PAGES = ['index.html', 'platform.html', 'contact.html', 'terms.html', 'privacy.html'];
const WA = 'https://wa.me/447851304190', MAIL = 'mailto:support@delta-bridge.io', TEL = 'tel:+442045786203', CAL = 'https://calendly.com/delta-bridge/15-min-discovery-call';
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

test('vercel.json serves /register as a clean URL and redirects nothing but www and the retired /team and /cards/fees', () => {
  const v = JSON.parse(read('vercel.json'));
  assert.equal(v.cleanUrls, true);
  assert.equal(v.trailingSlash, false);
  const team = (v.redirects || []).filter((r) => r.source === '/team');
  assert.deepEqual(team, [{ source: '/team', destination: '/', permanent: true }]);
  const RETIRED = ['/team', '/cards/fees', '/cards-fees'];
  assert.deepEqual((v.redirects || []).filter((r) => /fees/.test(r.source)), [
    { source: '/cards/fees', destination: '/cards', permanent: true }, { source: '/cards-fees', destination: '/cards', permanent: true }]);
  for (const r of (v.redirects || []).filter((x) => !RETIRED.includes(x.source))) {
    assert.doesNotMatch(r.source + ' ' + r.destination, /register/);
    assert.ok(r.has && r.has.some((h) => h.type === 'host' && h.value === 'www.delta-bridge.io'), r.source);
  }
  assert.doesNotMatch(JSON.stringify(v.rewrites || []), /register/);
});

test('the register page: two short steps with the agreed fields, honeypot, small print; saves only at Continue and Send', () => {
  const html = read('register.html'), js = read('register.js');
  for (const n of ['ctype', 'name', 'email', 'cc', 'phone', 'company', 'regCountry', 'services', 'monthly', 'message', 'website2']) assert.match(html, new RegExp(`name="${n}"`), n);
  assert.match(html, /<input type="radio" name="ctype" value="company" checked>/);
  assert.match(html, /<input id="f-website2" name="website2" type="text" tabindex="-1" autocomplete="off">/);
  assert.match(html, /<textarea id="f-message" name="message"[^>]*maxlength="500"/);
  // step 1: Start with you, Continue with an arrow, the honest line about saving
  const s1 = html.slice(html.indexOf('<div class="rg-step" id="step1">'), html.indexOf('<div class="rg-step" id="step2"'));
  assert.match(s1, /<h2 id="h-step1" tabindex="-1">Start with you<\/h2>/);
  for (const n of ['ctype', 'name', 'email', 'cc', 'phone']) assert.match(s1, new RegExp(`name="${n}"`), 'step 1 has ' + n);
  for (const n of ['company', 'regCountry', 'services', 'monthly', 'message']) assert.doesNotMatch(s1, new RegExp(`name="${n}"`), 'step 1 has no ' + n);
  assert.match(s1, /<button class="rg-btn" type="submit" id="next">Continue<svg[^>]*aria-hidden="true">/);
  assert.ok(s1.includes('We save your contact details when you press Continue, so a person can follow up if you stop here.'));
  assert.ok(s1.includes('Your secure link goes here.') && s1.includes('For WhatsApp or a quick call.'));
  // step 2: Now the business, Back, cards with sub-lines, pills, the folded note, Send
  const s2 = html.slice(html.indexOf('<div class="rg-step" id="step2"'), html.indexOf('</form>'));
  assert.match(s2, /<button class="rg-back" type="button" id="back">/);
  assert.match(s2, /<h2 id="h-step2" tabindex="-1">Now the business<\/h2>/);
  for (const v of ['Stablecoins to local currency', 'Local currency to stablecoins', 'Pay suppliers directly', 'Not sure yet']) {
    assert.match(s2, new RegExp(`<input type="checkbox" name="services" value="${v}">.*?<span class="t">${v}</span><span class="s">[^<]+</span>`), v);
  }
  assert.deepEqual([...s2.matchAll(/name="monthly" value="([^"]+)"/g)].map((m) => m[1]), ['Under 50k', '50k to 250k', '250k to 1m', 'Over 1m']);
  assert.match(s2, /Roughly how much a month\? \(USD\) <span class="opt">Optional<\/span>/);
  assert.match(s2, /<button class="rg-more" type="button" id="note-btn" aria-expanded="false" aria-controls="w-note">/);
  assert.match(s2, /<div id="w-note" hidden>/);
  assert.match(s2, /<button class="rg-btn" type="submit" id="send">Send my details<\/button>/);
  assert.ok(s2.includes('We reply from support@delta-bridge.io with your secure link. By sending you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.'));
  // progress, errors, thank you
  assert.match(html, /<p class="rg-prog-l" id="prog" aria-live="polite"><span id="prog-step">Step 1 of 2<\/span><span id="prog-time">About 2 minutes<\/span><\/p>/);
  assert.match(html, /<div class="rg-banner" id="banner" role="alert"/);
  for (const f of ['name', 'email', 'phone', 'company']) assert.match(html, new RegExp(`aria-describedby="e-${f}[" ]`), f);
  assert.match(html, /<h1>Two minutes now\. <span class="gold">A person takes it from there\.<\/span><\/h1>/);
  assert.match(html, /<p class="rg-eyebrow">Open an account<\/p>/);
  assert.ok(html.includes('Four details to start. No documents, no account numbers, nothing to upload at this stage.'));
  for (const t of ['Read by a person, not a bot', 'Delta Bridge does not hold client funds', 'Your details are used for this application only']) {
    assert.match(html, new RegExp(`<li><svg[^>]*aria-hidden="true">.*?</svg>${t}</li>`), t);
  }
  assert.match(html, /<a class="rg-btn" href="https:\/\/wa\.me\/447851304190"[^>]*>Message us on WhatsApp<\/a>/);
  assert.match(html, /<a class="rg-btn line" href="\/">Back to the site<\/a>/);
  assert.ok(html.includes('Nothing in your inbox? Check junk, or message us and we will resend it.'));
  assert.match(html, /<script src="\/register-phone\.js" defer><\/script>\s*<script src="\/register\.js" defer><\/script>/);
  assert.doesNotMatch(html + read('register.css'), /class="rule"|eyebrow[^{]*::before/);
  // the visitor's name and company are written as text, never as HTML
  assert.match(js, /\$\('done-h'\)\.textContent = 'Thanks, ' \+ first/);
  assert.doesNotMatch(js, /done-h'\)\.innerHTML|done-for'\)\.innerHTML/);
  // one place talks to the server, only /api/save, only from Continue (partial) and Send (submit)
  assert.equal(js.match(/fetch\(/g).length, 1);
  assert.match(js, /fetch\('\/api\/save'/);
  assert.match(js, /step: 1, partial: true/);
  assert.match(js, /step: 2, submit: true/);
  assert.doesNotMatch(js, /\/api\/(load|upload|intake)|sendBeacon|XMLHttpRequest/);
  assert.match(js, /localStorage/);
});

test('/register has its own minimal header: wordmark home and WhatsApp, no site nav or menu; the other pages keep theirs', () => {
  const html = read('register.html');
  const head = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  assert.match(head, /^<header class="rg-top">/);
  assert.match(head, /<a class="logo" href="\/" aria-label="Delta Bridge home"><svg viewBox="0 0 1445 184"/);
  assert.match(head, /Rather talk first\?<\/span> <a href="https:\/\/wa\.me\/447851304190" target="_blank" rel="noopener">WhatsApp \+44 7851 304190<\/a>/);
  assert.doesNotMatch(html, /class="nav-links"|class="menu-btn"|class="nav-cta"|<header class="nav"|>Speak to us<\/a>|>Get started<|>Book a call<\/a>/);
  assert.ok(html.includes('<footer><div class="wrap">'), 'the ink footer stays');
  for (const f of [...PAGES, 'cards.html', 'cards-how-it-works.html', 'cards-faq.html', 'cards-apply.html', 'cards-portal.html']) {
    const p = read(f);
    assert.match(p, /<nav class="nav-links" id="menu" aria-label="Main">/, f);
    assert.match(p, /<a href="\/cards"[^>]*>Cards<\/a>/, f);
    assert.match(p, /class="menu-btn"/, f);
  }
  // the cards generator only renders the five cards pages, so it never puts the nav back into register.html
  const B = require('../scripts/build-cards');
  assert.deepEqual(B.PAGES, ['cards.html', 'cards-how-it-works.html', 'cards-faq.html', 'cards-apply.html', 'cards-portal.html']);
  assert.equal(B.render('register.html', html), html);
});

test('thank you: "Have these ready for the pack" follows the Delta Bridge pack (requiredDocs), by type and UAE', () => {
  const html = read('register.html');
  const list = (id) => {
    const from = html.indexOf(`<ul id="${id}"`);
    return [...html.slice(from, html.indexOf('</ul>', from)).matchAll(/<li([^>]*)>([\s\S]*?)<\/li>/g)].map((m) => ({ attrs: m[1], html: m[2], text: m[2].replace(/<[^>]+>/g, '') }));
  };
  const co = list('ready-company'), ind = list('ready-individual');
  const always = co.filter((x) => !/data-uae/.test(x.attrs));
  assert.deepEqual(always.map((x) => x.html.replace(/<span data-uae hidden>[^<]*<\/span>/, '').replace(/<[^>]+>/g, '')), [
    'Certificate of incorporation, or of formation or registration',
    'Articles of association, the current version',
    'Register of shareholders, showing each holding in percent',
    'Register of directors, or a registry extract listing them',
    'Proof of business address, dated within the last 3 months',
    'The last 3 months of company bank statements',
    'For each director and each owner of 25% or more: passport or ID, and proof of home address (a utility bill or bank statement dated within 3 months)',
    'Latest filed accounts, if you have them',
  ]);
  // UAE only: trade licence, good standing, and the memorandum wording; hidden until the country is the UAE
  const uae = co.filter((x) => /data-uae/.test(x.attrs));
  assert.deepEqual(uae.map((x) => x.text.split(',')[0]), ['Your trade licence', 'Certificate of good standing']);
  for (const x of uae) assert.match(x.attrs, /data-uae hidden/);
  assert.match(uae[1].text, /issued in the last 3 months/);
  assert.match(html, /<span data-not-uae>Articles of association<\/span><span data-uae hidden>Memorandum and articles of association<\/span>/);
  assert.deepEqual(ind.map((x) => x.text), ['Your passport or ID, front and back for a national ID card',
    'Proof of your home address, a utility bill or bank statement dated within 3 months',
    'If you have it: evidence of where your money comes from, such as a payslip or a statement showing it arriving']);
  assert.match(html, /<ul id="ready-individual" hidden>/);
  assert.ok(html.includes('Other items may be asked depending on your answers.'));
  // the page switches lists by type, and shows the UAE items only for a company registered in the UAE
  const js = read('register.js');
  assert.match(js, /uae = !ind && d\.regCountry === 'United Arab Emirates'/);
  assert.match(js, /\$\('ready-company'\)\.hidden = ind; \$\('ready-individual'\)\.hidden = !ind;/);
  // the shared ink footer keeps its Compliance link; nothing above it, and nothing in the script or styles, uses these words
  assert.doesNotMatch(html.slice(0, html.indexOf('<footer>')) + js + read('register.css'), /\bKYC\b|\bAML\b|compliance/i);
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
  assert.doesNotMatch(read('register.css'), /italic/);
  assert.doesNotMatch(read('register.html').slice(0, read('register.html').indexOf('<footer>')), /<em>|<i>|font-style/);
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
  for (const f of ['styles.css', 'register.css', 'admin.css', 'cards.css']) assert.ok(css.includes(path.join(repo, f)), `scanned ${f}`);
  // cards.css: Cards pages, own design, outside the /register brief; flagged for CCO. Nothing else may carry the gold.
  const ALLOW = ['cards.css'];
  assert.deepEqual(ALLOW, ['cards.css']);
  const gold = css.filter((f) => /#e6b84a/i.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(repo, f).split(path.sep).join('/'));
  assert.deepEqual(gold.filter((f) => !ALLOW.includes(f)), [], 'Vault Gold outside the allow-list');
  for (const f of ['styles.css', 'register.css', 'admin.css']) assert.doesNotMatch(read(f), /#e6b84a/i, f);
  // and none in the register page or its scripts
  for (const f of ['register.html', 'register.js', 'register-phone.js']) assert.doesNotMatch(read(f), /#e6b84a|--rg-gold/i, f);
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
  assert.ok(n >= PAGES.length * 3 + 1, 'header, mobile menu and footer CTAs on every page, plus the footer one on /register (its header has no nav)');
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

test('Speak to us: Book a call, WhatsApp, email and phone on the contact page and in every footer', () => {
  const contact = read('contact.html');
  const block = contact.slice(contact.indexOf('<div class="speak" id="speak">'));
  assert.ok(contact.includes('<div class="speak" id="speak"><h2>Speak to us</h2>'));
  const links = anchors(block.slice(0, block.indexOf('</div></div>') + 12));
  assert.deepEqual(links.map((a) => a.attrs.match(/href="([^"]+)"/)[1]), [CAL, WA, MAIL, TEL]);
  assert.deepEqual(links.map((a) => a.text), ['Book a call15-minute discovery call', 'WhatsApp+44 7851 304190', 'Emailsupport@delta-bridge.io', 'Phone+44 20 4578 6203']);
  for (const a of links.filter((x) => (x.attrs.match(/href="([^"]+)"/) || [])[1] === CAL)) {
    assert.match(a.attrs, /target="_blank"/);
    assert.match(a.attrs, /rel="noopener"/);
  }
  for (const f of PAGES) {
    const html = read(f);
    const footer = html.slice(html.indexOf('<footer>'));
    assert.ok(footer.includes('<h4>Speak to us</h4>'), f);
    for (const [href, text] of [[WA, 'WhatsApp +44 7851 304190'], [MAIL, 'support@delta-bridge.io'], [TEL, '+44 20 4578 6203']]) {
      assert.ok(footer.includes(`href="${href}"`) && footer.includes(`>${text}</a>`), `${f}: ${href}`);
    }
    assert.ok(html.includes(`<a class="btn sm line" href="${CAL}" target="_blank" rel="noopener">Book a call</a>`), f + ': header Book a call');
    assert.ok(html.includes(`<a class="m-only" href="${CAL}" target="_blank" rel="noopener">Book a call</a>`), f + ': menu Book a call');
  }
  for (const f of ['index.html', 'platform.html']) {
    const html = read(f);
    assert.ok(html.includes(`<a href="${WA}"`), f);
    assert.ok(html.includes('data-contact="calendly"'), f + ': contact section Book a call');
  }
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
    assert.doesNotMatch(read(f), /coming soon|lorem/i, f + ' reads as unfinished');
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

test('the team page is retired: /team 308s home, nothing links to it, no "Meet the team"; no "account manager" in any site file', () => {
  assert.ok(!fs.existsSync(path.join(repo, 'team.html')));
  for (const p of ['team', 'team.html', 'team/']) {
    const r = S.serve(p, 'GET', repo);
    assert.equal(r.status, 308, p);
    assert.equal(r.headers.Location, p === 'team/' ? '/team' : '/', p);
  }
  for (const f of [...PAGES, 'register.html', 'cards.html', 'cards-how-it-works.html', 'cards-faq.html', 'cards-apply.html', 'cards-portal.html', 'sitemap.xml', 'site.js']) {
    assert.doesNotMatch(read(f), /href="\/team|#team|\/team<|meet the team/i, f);
  }
  for (const f of ['assets/manager.jpg', 'assets/p4.jpg']) assert.ok(!fs.existsSync(path.join(repo, f)), f + ' was only used by the team page');
  // the stand-in team photo and the p1-p3 avatar strips are gone (Seb, 7 Dec 2026): no file, no reference, no styles
  for (const f of ['assets/team.jpg', 'assets/p1.jpg', 'assets/p2.jpg', 'assets/p3.jpg']) assert.ok(!fs.existsSync(path.join(repo, f)), f + ' is retired');
  for (const f of [...PAGES, 'register.html', 'cards.html', 'cards-how-it-works.html', 'cards-faq.html', 'cards-apply.html', 'cards-portal.html', 'styles.css', 'cards.css', 'site.js']) {
    assert.doesNotMatch(read(f), /team\.jpg|\/assets\/p[1-4]\.jpg|class="(people|avatars)"|\.(people|avatars)\b/, f);
  }
  const home = read('index.html');
  assert.ok(home.includes('<p class="reply">A person replies within 15 minutes. <a href="https://calendly.com/delta-bridge/15-min-discovery-call" target="_blank" rel="noopener">Book a call</a></p>'), 'hero reply line');
  assert.ok(home.includes('<p class="reply">A person replies within 15 minutes.</p>'), 'closing band reply line');
  assert.ok(home.includes('<img src="/assets/skyline.jpg" alt="A city skyline at sunrise" loading="lazy"><div><h3>Software and services</h3>'));
  const files = [...PAGES, 'register.html', 'register.js', 'register-phone.js', 'admin.html', 'admin.js', 'sitemap.xml', 'README.md', 'AZURE.md'];
  for (const f of files) assert.doesNotMatch(read(f), /account[ -]manager/i, f);
});

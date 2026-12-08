// 7 Dec 2026 hotfix: Continue pressed on /register before register.js loads (slow mobile / in-app browser), or with
// Individual already chosen when register.js starts, must never submit the form natively (a GET reload that puts the
// name, email and mobile in the address and empties the fields).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT, 'register.html'), 'utf8');
const js = fs.readFileSync(path.join(ROOT, 'register.js'), 'utf8');

function guardSource() {
  const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => ({ src: m[1], at: m.index }));
  const g = blocks.find((b) => b.src.includes('DBRegisterGuard'));
  assert.ok(g, 'register.html has the inline guard script (window.DBRegisterGuard)');
  return g;
}

test('register.html: the form is method="post" with an onsubmit guard, so a native submit never puts answers in the address', () => {
  const form = html.match(/<form id="reg"[^>]*>/);
  assert.ok(form, 'form #reg');
  assert.match(form[0], /method="post"/);
  assert.doesNotMatch(form[0], /method="get"/i);
  assert.match(form[0], /onsubmit="return false"/);
  assert.match(form[0], /action="\/register"/);
});

test('register.html: the inline guard runs right after the form and before the deferred register scripts', () => {
  const g = guardSource();
  const formEnd = html.indexOf('</form>');
  const deferred = html.search(/<script src="\/register(-phone)?\.js" defer>/);
  assert.ok(g.at > formEnd, 'guard after </form>');
  assert.ok(g.at < deferred, 'guard before deferred register scripts');
  assert.match(html, /<link rel="preload" href="\/register\.js" as="script">/);
  assert.match(html, /<link rel="preload" href="\/register-phone\.js" as="script">/);
});

test('inline guard: cancels submit, saves step 1 to sessionStorage, restores and cleans a leaked GET address', () => {
  const g = guardSource().src;
  const listeners = {};
  const store = new Map();
  const mk = (value = '') => ({ value, checked: false, firstChild: null, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } });
  const fields = { name: mk(), email: mk(), phone: mk(), cc: mk('GB') };
  const radios = [Object.assign(mk('company'), { checked: true }), mk('individual')];
  const next = mk(); next.firstChild = { nodeType: 3, nodeValue: 'Continue' };
  const form = {
    elements: fields,
    querySelector(sel) {
      const m = sel.match(/input\[name=ctype\]\[value=(\w+)\]/);
      if (m) return radios.find((r) => r.value === m[1]);
      if (sel === 'input[name=ctype]:checked') return radios.find((r) => r.checked);
      return null;
    },
    addEventListener(t, fn) { (listeners['form:' + t] = listeners['form:' + t] || []).push(fn); },
  };
  const replaced = [];
  const win = {
    sessionStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) },
    DB_REGISTER_READY: false,
  };
  const doc = {
    getElementById: (id) => (id === 'reg' ? form : id === 'next' ? next : null),
    addEventListener(t, fn) { (listeners['doc:' + t] = listeners['doc:' + t] || []).push(fn); },
  };
  const location = { search: '?ctype=individual&name=Test%20Person&email=t%40example.com&phone=2025550143&utm_source=facebook', pathname: '/register', hash: '' };
  const history = { state: null, replaceState(_s, _t, url) { replaced.push(url); } };
  vm.runInNewContext(g, { document: doc, window: win, sessionStorage: win.sessionStorage, location, history, URLSearchParams, JSON });

  // submit before register.js is ready: cancelled and queued
  let prevented = false;
  (listeners['doc:submit'] || []).forEach((fn) => fn({ target: form, preventDefault() { prevented = true; } }));
  assert.equal(prevented, true, 'native submit cancelled');
  assert.equal(win.DBRegisterGuard.pending(), true, 'early Continue queued');
  assert.equal(win.DBRegisterGuard.pending(), false, 'queued flag read once');

  // leaked GET values restored into empty fields and removed from the address, keeping utm
  assert.equal(fields.name.value, 'Test Person');
  assert.equal(fields.email.value, 't@example.com');
  assert.equal(fields.phone.value, '2025550143');
  assert.equal(radios[1].checked, true, 'Individual restored');
  assert.deepEqual(replaced, ['/register?utm_source=facebook']);
  const sess = win.DBRegisterGuard.session();
  assert.equal(sess.name, 'Test Person');

  // loading label until ready
  assert.equal(next.firstChild.nodeValue, 'Loading\u2026');
  assert.equal(next.attrs['aria-busy'], 'true');
  win.DBRegisterGuard.ready();
  assert.equal(next.firstChild.nodeValue, 'Continue');
  assert.equal(next.attrs['aria-busy'], undefined);

  // after ready, submit is still cancelled natively (register.js handles it) but not queued
  prevented = false;
  (listeners['doc:submit'] || []).forEach((fn) => fn({ target: form, preventDefault() { prevented = true; } }));
  assert.equal(prevented, true);
  assert.equal(win.DBRegisterGuard.pending(), false);
});

test('register.js: inputOf/showError are defined before applyType() runs at start-up (Individual chosen early)', () => {
  const inputOf = js.indexOf('var inputOf = function');
  const applyCall = js.search(/\n\s*applyType\(\);/);
  assert.ok(inputOf > 0 && applyCall > 0);
  assert.ok(inputOf < applyCall, 'inputOf declared before the start-up applyType() call');
  assert.match(js, /DBRegisterGuard\.ready\(\)/);
  assert.match(js, /if \(queued && step === 1\) onContinue\(\);/);
});


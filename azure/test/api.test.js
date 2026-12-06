const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const H = require('../src/lib/handlers');
const S = require('../src/lib/static');
const { clientIp } = require('../src/lib/core');
const { memStorage, mockCrm, env, req, DATA } = require('../support/helpers');

const mk = (e) => ({ storage: memStorage(), env: e || env(), fetch: mockCrm().fetch });

test('Vercel error shapes are kept', async () => {
  const d = mk();
  assert.deepEqual((await H.save(req({}, {}, 'GET'), d)), { status: 405, json: { error: 'method' } });
  assert.deepEqual((await H.save(req({ data: { email: 'nope' } }), d)).json, { error: 'email_required' });
  assert.deepEqual((await H.save(req({ id: 'zz' }), d)).json, { error: 'bad_id' });
  assert.deepEqual((await H.load(req({ id: 'a'.repeat(32) }), d)).json, { error: 'not_found' });
  const off = mk({ ADMIN_KEY: 'admin-key-123456' });
  assert.deepEqual((await H.save(req({}), off)).json, { error: 'storage_not_configured' });
});

test('save / load / upload / admin round trip', async () => {
  const d = mk();
  const a = (await H.save(req({ data: DATA, step: 2 }), d)).json;
  assert.match(a.id, /^[a-f0-9]{32}$/); assert.match(a.reference, /^DB-[A-F0-9]{6}$/);
  const l = (await H.load(req({ id: a.id }), d)).json;
  assert.equal(l.data.company, DATA.company); assert.equal(l.step, 2);

  const up = await H.upload(req('%PDF-1.4 test', { 'x-reg-id': a.id, 'x-doc-kind': 'licence', 'x-file-name': encodeURIComponent('My Licence.pdf') }), d);
  assert.deepEqual(up.json, { ok: true, kind: 'licence', name: 'My-Licence.pdf', size: 13 });
  assert.ok(d.storage.m.has(`docs/${a.id}/licence.pdf`));
  assert.equal((await H.upload(req('x', { 'x-reg-id': a.id, 'x-doc-kind': 'licence', 'x-file-name': 'a.exe' }), d)).status, 415);
  assert.equal((await H.upload(req(Buffer.alloc(5 * 1024 * 1024).toString('latin1'), { 'x-reg-id': a.id, 'x-doc-kind': 'id', 'x-file-name': 'a.png' }), d)).status, 413);

  const auth = { authorization: 'Bearer admin-key-123456' };
  assert.equal((await H.admin(req({ action: 'list' }), d)).status, 401);
  assert.equal((await H.admin(req({ action: 'list' }, { authorization: 'Bearer wrong-key-123456' }), d)).status, 401);
  assert.equal((await H.admin(req({ action: 'list' }), { ...d, env: env({ ADMIN_KEY: undefined }) })).status, 503);
  const list = (await H.admin(req({ action: 'list' }, auth), d)).json;
  assert.equal(list.items.length, 1); assert.equal(list.items[0].files, 1); assert.equal(list.items[0].phone, '+44 7911 123456');
  assert.equal((await H.admin(req({ action: 'get', id: a.id }, auth), d)).json.record.id, a.id);
  const f = await H.admin(req({ action: 'file', id: a.id, kind: 'licence' }, auth), d);
  assert.equal(f.headers['Content-Type'], 'application/pdf');
  assert.equal(f.headers['Content-Disposition'], 'attachment; filename="licence-My-Licence.pdf"');
  assert.equal(f.buffer.toString(), '%PDF-1.4 test');
});

test('after submit only a call request can be added', async () => {
  const d = mk();
  const a = (await H.save(req({ data: DATA }), d)).json;
  await H.save(req({ id: a.id, submit: true }), d);
  assert.equal((await H.save(req({ id: a.id, data: DATA }), d)).status, 409);
  assert.equal((await H.save(req({ id: a.id, callRequest: { day: 'Mon', time: '10:00' } }), d)).status, 200);
});

test('client IP: first hop of x-forwarded-for, ports stripped, junk rejected', () => {
  assert.equal(clientIp({ 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }), '1.2.3.4');
  assert.equal(clientIp({ 'x-forwarded-for': '1.2.3.4:51234' }), '1.2.3.4');
  assert.equal(clientIp({ 'x-forwarded-for': '[2001:db8::1]:443' }), '2001:db8::1');
  assert.equal(clientIp({ 'x-azure-clientip': '9.9.9.9' }), '9.9.9.9');
  assert.equal(clientIp({ 'x-forwarded-for': 'evil\r\nheader' }), '');
  assert.equal(clientIp({}), '');
});

test('static handler: clean URLs, redirects, api reserved, no traversal', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'site-'));
  fs.mkdirSync(path.join(root, 'assets'));
  for (const f of ['index.html', 'platform.html', 'admin.html', 'site.js', 'styles.css', 'assets/hero.jpg']) fs.writeFileSync(path.join(root, f), 'x');
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  const g = (p, m = 'GET') => S.serve(p, m, root);
  assert.equal(g('').status, 200); assert.match(g('').headers['Content-Type'], /text\/html/);
  assert.equal(g('platform').status, 200);
  assert.equal(g('registrations').status, 200);
  assert.deepEqual([g('admin').status, g('admin').headers.Location], [308, '/registrations']);
  assert.deepEqual([g('admin.html').status, g('admin.html').headers.Location], [308, '/registrations']);
  assert.deepEqual([g('registrations.html').status, g('registrations.html').headers.Location], [308, '/registrations']);
  assert.deepEqual([g('registrations/').status, g('registrations/').headers.Location], [308, '/registrations']);
  assert.equal(g('site.js').headers['Content-Type'], 'text/javascript; charset=utf-8');
  assert.equal(g('assets/hero.jpg').headers['Content-Type'], 'image/jpeg');
  assert.deepEqual([g('platform.html').status, g('platform.html').headers.Location], [308, '/platform']);
  assert.deepEqual([g('index.html').status, g('index.html').headers.Location], [308, '/']);
  assert.deepEqual([g('platform/').status, g('platform/').headers.Location], [308, '/platform']);
  assert.equal(g('api/save').status, 404); assert.ok(g('api/nope').json);
  assert.equal(g('package.json').status, 404);
  assert.equal(g('../secret').status, 400); assert.equal(g('%2e%2e/secret').status, 400); assert.equal(g('assets/..%2f..%2fx.png').status, 400);
  assert.equal(g('nope').status, 404);
  assert.equal(g('platform', 'HEAD').buffer.length, 0);
});

test('static handler serves the real site pages from the repo root', () => {
  const root = path.resolve(__dirname, '..', '..');
  for (const p of ['', 'platform', 'team', 'contact', 'register', 'terms', 'privacy', 'registrations', 'styles.css', 'site.js', 'register.css', 'register.js', 'register-phone.js', 'admin.js', 'favicon.svg', 'assets/hero.jpg']) {
    assert.equal(S.serve(p, 'GET', root).status, 200, p);
  }
});

test('/registrations serves the real admin.html bytes', () => {
  const root = path.resolve(__dirname, '..', '..');
  const r = S.serve('registrations', 'GET', root);
  assert.equal(r.status, 200);
  assert.ok(r.buffer.equals(fs.readFileSync(path.join(root, 'admin.html'))));
});

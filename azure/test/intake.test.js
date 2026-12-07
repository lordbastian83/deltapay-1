const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../src/lib/handlers');
const { buildPayload } = require('../src/lib/intake');
const { memStorage, mockCrm, env, req, KEY, DATA } = require('../support/helpers');

const ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const submitted = (extra) => ({ id: ID, reference: 'DB-A1B2C3', status: 'submitted', data: DATA, files: [], ...extra });
async function setup(rec = submitted(), crm = mockCrm(), e = env()) {
  const storage = memStorage();
  await storage.writeJson(`registrations/${rec.id}.json`, rec);
  return { storage, crm, deps: { storage, env: e, fetch: crm.fetch } };
}

test('intake sends the key only as x-delta-intake-key, and the right body', async () => {
  const { crm, deps } = await setup();
  const r = await H.intake(req({ id: ID }, { 'x-forwarded-for': '203.0.113.9:5555, 10.0.0.1' }), deps);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true });
  const c = crm.calls[0];
  assert.equal(c.url, 'https://crm.delta-bridge.io/api/onboard/dp/intake');
  assert.equal(c.headers['x-delta-intake-key'], KEY);
  assert.equal(c.headers['Content-Type'], 'application/json');
  assert.equal(c.headers['x-delta-client-ip'], '203.0.113.9');
  assert.equal(c.headers['x-vm-forward-secret'], undefined);
  // the key appears nowhere else: not in the body, not in the response
  assert.ok(!JSON.stringify(c.body).includes(KEY));
  assert.ok(!JSON.stringify(r).includes(KEY));
  assert.ok(!JSON.stringify(Object.entries(c.headers).filter(([k]) => k !== 'x-delta-intake-key')).includes(KEY));
  assert.equal(c.body.company, 'Harbourline Trading Ltd');
  assert.equal(c.body.phone, '+44 7911 123456');
  assert.equal(c.body.country, 'United Kingdom');
  assert.equal(c.body.volume, '100k to 500k');
  assert.equal(c.body.ctype, 'corporate');
  assert.equal(c.body.services.length, 8);
});

test('notes carry the WebsiteLeads id and website2 is empty', async () => {
  const p = buildPayload(submitted({ data: { ...DATA, sourceNote: 'x'.repeat(5000), source: 's'.repeat(500), sector: 'q'.repeat(500) } }));
  assert.match(p.notes, new RegExp(`WebsiteLeads id: registrations/${ID}$`));
  assert.ok(p.notes.length <= 1000);
  assert.equal(p.website2, '');
  assert.equal(buildPayload(submitted()).volume, '100k to 500k');
  assert.equal(buildPayload(submitted({ data: { ...DATA, monthly: '' } })).volume, '50,000');
  assert.equal(buildPayload(submitted({ data: { ...DATA, company: '' } })), null);
});

test('a partial record gives a contact-only body with partial: true; a complete one keeps the PR #6 rules', () => {
  const contact = { ctype: 'company', name: 'Ana Ruiz', email: 'ana@harbourline.example', cc: 'GB', dial: '+44', phone: '7911 123456' };
  const p = buildPayload({ id: ID, reference: 'DB-A1B2C3', partial: true, data: contact });
  assert.deepEqual(p, { ctype: 'corporate', name: 'Ana Ruiz', email: 'ana@harbourline.example', phone: '+44 7911 123456',
    notes: `Reference: DB-A1B2C3\nWebsiteLeads id: registrations/${ID}`, partial: true, website2: '' });
  // no company invented, for a company or an individual; a company the visitor typed is passed on
  assert.equal(buildPayload({ id: ID, partial: true, data: { ...contact, ctype: 'individual' } }).company, undefined);
  assert.equal(buildPayload({ id: ID, partial: true, data: { ...contact, company: 'Harbourline' } }).company, 'Harbourline');
  // step 2 answers left on a partial record stay out of it
  const extra = buildPayload({ id: ID, partial: true, data: { ...DATA, message: 'hello' } });
  for (const k of ['services', 'volume', 'country', 'website']) assert.equal(extra[k], undefined, k);
  assert.doesNotMatch(extra.notes, /hello/);
  // a partial still needs a name and a valid email
  assert.equal(buildPayload({ id: ID, partial: true, data: { ...contact, name: '' } }), null);
  assert.equal(buildPayload({ id: ID, partial: true, data: { ...contact, email: 'nope' } }), null);
  // not partial: company required for a company, the name stands in for an individual, no partial flag
  assert.equal(buildPayload({ id: ID, data: contact }), null);
  assert.equal(buildPayload({ id: ID, data: { ...contact, ctype: 'individual' } }).company, 'Ana Ruiz');
  assert.equal(buildPayload(submitted()).partial, undefined);
});

test('a partial forward without the contact details is refused before the CRM', async () => {
  const crm = mockCrm();
  const { forward } = require('../src/lib/intake');
  const r = await forward({ id: ID, partial: true, data: { email: 'x' } }, { env: env(), fetchImpl: crm.fetch });
  assert.deepEqual([r.ok, r.http, r.body.error], [false, 400, 'contact_required']);
  assert.equal(crm.calls.length, 0);
});

test('an upsert answer (updated: true) is passed through and recorded', async () => {
  const { deps, storage } = await setup(submitted(), mockCrm({ status: 200, json: { ok: true, updated: true } }));
  const r = await H.intake(req({ id: ID }), deps);
  assert.deepEqual(r.json, { ok: true, updated: true });
  assert.equal((await storage.readJson(`registrations/${ID}.json`)).intake.updated, true);
});

const ADMIN = { authorization: 'Bearer admin-key-123456' };

test('X-Vault-Dry-Run with the admin key is sent to the CRM as "1", and nothing is recorded', async () => {
  const { crm, deps, storage } = await setup(submitted(), mockCrm({ status: 200, json: { ok: true, dryRun: true } }));
  const r = await H.intake(req({ id: ID }, { 'x-vault-dry-run': 'anything', ...ADMIN }), deps);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, dryRun: true });
  assert.equal(crm.calls[0].headers['X-Vault-Dry-Run'], '1');
  assert.equal((await storage.readJson(`registrations/${ID}.json`)).intake, undefined);
  // no dry-run header means none is sent
  await H.intake(req({ id: ID }), deps);
  assert.equal(crm.calls[1].headers['X-Vault-Dry-Run'], undefined);
});

test('a public X-Vault-Dry-Run (no admin key, or a wrong one) is never passed to the CRM and the send is real', async () => {
  for (const extra of [{}, { authorization: 'Bearer wrong-key-123456' }]) {
    const { crm, deps, storage } = await setup();
    const r = await H.intake(req({ id: ID }, { 'x-vault-dry-run': '1', ...extra }), deps);
    assert.equal(r.status, 200);
    assert.equal(crm.calls.length, 1);
    assert.equal(crm.calls[0].headers['X-Vault-Dry-Run'], undefined);
    assert.ok(!Object.keys(crm.calls[0].headers).some((k) => /dry/i.test(k)));
    assert.equal((await storage.readJson(`registrations/${ID}.json`)).intake.ok, true, 'recorded as a real delivery');
  }
});

test('missing or short key: CRM is not called, no secret in the error', async () => {
  for (const k of [undefined, 'short-key']) {
    const { crm, deps } = await setup(submitted(), mockCrm(), env({ DELTAPAY_INTAKE_KEY: k }));
    const r = await H.intake(req({ id: ID }), deps);
    assert.equal(r.status, 503);
    assert.deepEqual(r.json, { error: 'intake_not_configured' });
    assert.equal(crm.calls.length, 0);
  }
});

test('DELTA_CRM_INTAKE_URL overrides the default', async () => {
  const { crm, deps } = await setup(submitted(), mockCrm(), env({ DELTA_CRM_INTAKE_URL: 'https://delta.example/api/onboard/dp/intake' }));
  await H.intake(req({ id: ID }), deps);
  assert.equal(crm.calls[0].url, 'https://delta.example/api/onboard/dp/intake');
});

test('CRM statuses are forwarded sensibly; a bad key on our side is a 502', async () => {
  const cases = [[429, { error: 'Too many submissions. Please try again shortly.' }, 429], [400, { error: 'Enter a valid email.' }, 400], [401, { error: 'Not authorised' }, 502], [404, { error: 'Not found' }, 502], [500, { error: 'x' }, 502]];
  for (const [up, json, want] of cases) {
    const { deps } = await setup(submitted(), mockCrm({ status: up, json }));
    const r = await H.intake(req({ id: ID }), deps);
    assert.equal(r.status, want, 'upstream ' + up);
    assert.ok(!JSON.stringify(r.json).includes(KEY));
  }
});

test('intake needs a submitted registration unless it is a dry run by the team', async () => {
  const { deps, crm } = await setup(submitted({ status: 'draft' }));
  assert.equal((await H.intake(req({ id: ID }), deps)).status, 409);
  assert.equal(crm.calls.length, 0);
  assert.equal((await H.intake(req({ id: ID }, { 'x-vault-dry-run': '1' }), deps)).status, 409, 'public dry run: refused');
  assert.equal(crm.calls.length, 0);
  assert.equal((await H.intake(req({ id: ID }, { 'x-vault-dry-run': '1', ...ADMIN }), deps)).status, 200);
  assert.equal((await H.intake(req({ id: 'nope' }), deps)).status, 400);
});

test('save with submit:true stores the registration and forwards it', async () => {
  const crm = mockCrm(); const storage = memStorage(); const deps = { storage, env: env(), fetch: crm.fetch };
  const a = await H.save(req({ data: DATA, step: 3 }), deps);
  assert.equal(a.status, 200); assert.equal(a.json.status, 'draft'); assert.equal(a.json.intake, undefined);
  assert.equal(crm.calls.length, 0, 'autosave never calls the CRM');
  const id = a.json.id;
  const b = await H.save(req({ id, data: DATA, step: 7, submit: true }, { 'x-forwarded-for': '198.51.100.7' }), deps);
  assert.equal(b.status, 200);
  assert.equal(b.json.status, 'submitted');
  assert.deepEqual(b.json.intake, { ok: true, status: 200 });
  assert.equal(crm.calls.length, 1);
  assert.equal(crm.calls[0].headers['x-delta-client-ip'], '198.51.100.7');
  assert.match(crm.calls[0].body.notes, new RegExp(`WebsiteLeads id: registrations/${id}$`));
  assert.equal((await storage.readJson(`registrations/${id}.json`)).intake.ok, true);
});

test('save+submit still stores the registration when the CRM fails, answers non-2xx, and a retried submit re-delivers', async () => {
  const crm = mockCrm({ status: 500, json: { error: 'boom' } }); const storage = memStorage(); const deps = { storage, env: env(), fetch: crm.fetch };
  const a = await H.save(req({ data: DATA }), deps);
  const b = await H.save(req({ id: a.json.id, data: DATA, submit: true }), deps);
  assert.equal(b.status, 502);
  assert.equal(b.json.status, 'submitted');
  assert.equal(b.json.id, a.json.id);
  assert.deepEqual(b.json.intake, { ok: false, status: 502, error: 'intake_failed' });
  assert.ok(!JSON.stringify(b.json).includes(KEY));
  const rec = await storage.readJson(`registrations/${a.json.id}.json`);
  assert.equal(rec.status, 'submitted');
  assert.equal(rec.intake.ok, false);
  // the browser sends again: not 409, the same record is re-delivered with the same WebsiteLeads id
  const ok = mockCrm();
  const c = await H.save(req({ id: a.json.id, data: DATA, step: 0, submit: true }), { ...deps, fetch: ok.fetch });
  assert.equal(c.status, 200);
  assert.deepEqual(c.json.intake, { ok: true, status: 200 });
  assert.equal(ok.calls.length, 1);
  assert.match(ok.calls[0].body.notes, new RegExp(`WebsiteLeads id: registrations/${a.json.id}$`));
  assert.equal((await storage.readJson(`registrations/${a.json.id}.json`)).intake.ok, true);
  // once delivered, a further submit is refused as before
  assert.equal((await H.save(req({ id: a.json.id, data: DATA, submit: true }), { ...deps, fetch: ok.fetch })).status, 409);
  assert.equal(ok.calls.length, 1);
  // retrying through /api/intake also works
  const retry = await H.intake(req({ id: a.json.id }), { ...deps, fetch: mockCrm().fetch });
  assert.equal(retry.status, 200);
});

test('CRM 429, 400 and 503 on submit come back as that status, with the record kept', async () => {
  for (const [up, want] of [[429, 429], [400, 400], [503, 502]]) {
    const storage = memStorage(); const deps = { storage, env: env(), fetch: mockCrm({ status: up, json: { error: 'x' } }).fetch };
    const b = await H.save(req({ data: DATA, step: 0, submit: true }), deps);
    assert.equal(b.status, want, 'upstream ' + up);
    assert.equal(b.json.intake.ok, false);
    assert.equal((await storage.readJson(`registrations/${b.json.id}.json`)).intake.ok, false);
  }
});

test('save+submit without a key stores the registration and reports intake_not_configured', async () => {
  const crm = mockCrm(); const storage = memStorage(); const deps = { storage, env: env({ DELTAPAY_INTAKE_KEY: undefined }), fetch: crm.fetch };
  const a = await H.save(req({ data: DATA }), deps);
  const b = await H.save(req({ id: a.json.id, data: DATA, submit: true }), deps);
  assert.equal(b.status, 503);
  assert.equal(b.json.status, 'submitted');
  assert.deepEqual(b.json.intake, { ok: false, status: 503, error: 'intake_not_configured' });
  assert.equal(crm.calls.length, 0);
});

test('a dry-run save+submit does not mark the intake as delivered', async () => {
  const crm = mockCrm({ status: 200, json: { ok: true, dryRun: true } }); const storage = memStorage(); const deps = { storage, env: env(), fetch: crm.fetch };
  const a = await H.save(req({ data: DATA }), deps);
  const b = await H.save(req({ id: a.json.id, data: DATA, submit: true }, { 'x-vault-dry-run': '1', ...ADMIN }), deps);
  assert.equal(crm.calls[0].headers['X-Vault-Dry-Run'], '1');
  assert.equal(b.json.intake.dryRun, true);
  assert.equal((await storage.readJson(`registrations/${a.json.id}.json`)).intake, undefined);
});

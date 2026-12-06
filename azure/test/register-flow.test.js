// /register in two steps. Continue stores a partial lead (contact details only) in the website's own record and never
// calls the CRM; Send completes that same record and the CRM gets exactly one lead with the WebsiteLeads id line.
// The CRM intake is insert-only (a repeat WebsiteLeads id is answered duplicate and nothing is updated), which is why
// nothing goes to the CRM before Send.
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../src/lib/handlers');
const Form = require('../../register.js');
const { memStorage, mockCrm, env, req } = require('../support/helpers');

const STEP1 = { ctype: 'company', name: 'Amira Haddad', email: 'amira@harbourline.example', cc: 'AE', dial: '+971', phone: '50 123 4567' };
const FULL = { ...STEP1, company: 'Harbourline Trading FZE', regCountry: 'United Arab Emirates', services: ['Stablecoins to local currency', 'Pay suppliers directly'],
  monthly: '50k to 250k', message: 'We pay suppliers in Hong Kong.' };
const partial = (data, id) => req(Object.assign(id ? { id } : {}, { data, step: 1, partial: true }));
const records = (storage) => [...storage.m.keys()].filter((k) => k.startsWith('registrations/'));
const setup = (crm = mockCrm()) => { const storage = memStorage(); return { storage, crm, deps: { storage, env: env(), fetch: crm.fetch } }; };

test('(a) Continue stores ONE record with only the step 1 answers, marked partial, and makes no CRM call', async () => {
  const o = setup();
  const r = await H.save(partial({ ...STEP1, company: 'sneaked in', services: ['x'] }), o.deps);
  assert.equal(r.status, 200);
  assert.equal(r.json.status, 'draft');
  assert.equal(r.json.partial, true);
  assert.match(r.json.id, /^[a-f0-9]{32}$/);
  assert.match(r.json.reference, /^DB-[A-F0-9]{6}$/);
  assert.equal(r.json.intake, undefined);
  assert.equal(o.crm.calls.length, 0);
  assert.deepEqual(records(o.storage), [`registrations/${r.json.id}.json`]);
  const rec = await o.storage.readJson(`registrations/${r.json.id}.json`);
  assert.deepEqual(rec.data, STEP1, 'only the step 1 fields are kept');
  assert.equal(rec.partial, true);
  assert.equal(rec.step, 1);
  assert.equal(rec.status, 'draft');
  assert.match(rec.partialAt, /^\d{4}-\d\d-\d\dT/);
  // the desk sees it at /registrations as a partial lead, with email and phone
  const list = (await H.admin(req({ action: 'list' }, { authorization: 'Bearer admin-key-123456' }), o.deps)).json.items;
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].partial, list[0].status, list[0].email, list[0].phone], [true, 'draft', STEP1.email, '+971 50 123 4567']);
});

test('(b) Continue again with the id updates the same record; still one record, still no CRM call', async () => {
  const o = setup();
  const a = (await H.save(partial(STEP1), o.deps)).json;
  const b = await H.save(partial({ ...STEP1, name: 'Amira K. Haddad', phone: '+971 55 765 4321' }, a.id), o.deps);
  assert.equal(b.status, 200);
  assert.equal(b.json.id, a.id);
  assert.equal(b.json.reference, a.reference);
  const c = await H.save(partial({ ...STEP1, name: 'Amira K. Haddad' }, a.id), o.deps); // Back, Continue
  assert.equal(c.json.id, a.id);
  assert.equal(records(o.storage).length, 1);
  assert.equal((await o.storage.readJson(`registrations/${a.id}.json`)).data.name, 'Amira K. Haddad');
  assert.equal(o.crm.calls.length, 0);
  // an id that is not stored: 404, the page starts a fresh record
  assert.deepEqual((await H.save(partial(STEP1, 'b'.repeat(32)), o.deps)).json, { error: 'not_found' });
  assert.equal(records(o.storage).length, 1);
});

test('(c) bad step 1 answers: 400 with the fields to fix, nothing stored or changed', async () => {
  const o = setup();
  const cases = [
    [{ ...STEP1, name: '' }, 'contact_required', ['name']],
    [{ ...STEP1, email: 'amira@' }, 'email_required', ['email']],
    [{ ...STEP1, phone: '50 123' }, 'phone_invalid', ['phone']],
    [{ ...STEP1, phone: '' }, 'phone_invalid', ['phone']],
    [{ ctype: 'individual', cc: 'GB' }, 'contact_required', ['name', 'email', 'phone']],
  ];
  for (const [d, err, fields] of cases) {
    const r = await H.save(partial(d), o.deps);
    assert.equal(r.status, 400, JSON.stringify(d));
    assert.equal(r.json.fields.join(), fields.join(), JSON.stringify(d));
    assert.equal(r.json.error, err, JSON.stringify(d));
  }
  assert.equal(o.storage.m.size, 0);
  // and a bad update leaves the stored record as it was
  const a = (await H.save(partial(STEP1), o.deps)).json;
  assert.equal((await H.save(partial({ ...STEP1, email: 'nope' }, a.id), o.deps)).status, 400);
  assert.equal((await o.storage.readJson(`registrations/${a.id}.json`)).data.email, STEP1.email);
  assert.equal(o.crm.calls.length, 0);
  // the page reads these answers as field errors
  assert.deepEqual(Form.contactOutcome(400, { error: 'contact_required', fields: ['name', 'phone'] }), { kind: 'fields', fields: ['name', 'phone'] });
});

test('(d) Send with the same id: exactly ONE CRM call with the full answers and the same WebsiteLeads id; partial cleared', async () => {
  const o = setup();
  const a = (await H.save(partial(STEP1), o.deps)).json;
  const r = await H.save(req({ id: a.id, data: FULL, step: 2, submit: true }), o.deps);
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.id, r.json.status, r.json.intake.ok], [a.id, 'submitted', true]);
  assert.equal(o.crm.calls.length, 1);
  const body = o.crm.calls[0].body;
  assert.equal(body.ctype, 'corporate');
  assert.equal(body.company, 'Harbourline Trading FZE');
  assert.equal(body.name, 'Amira Haddad');
  assert.equal(body.email, STEP1.email);
  assert.equal(body.phone, '+971 50 123 4567');
  assert.equal(body.country, 'United Arab Emirates');
  assert.deepEqual(body.services, FULL.services);
  assert.equal(body.volume, '50k to 250k');
  assert.match(body.notes, /^Reference: DB-[A-F0-9]{6}\nMessage: We pay suppliers in Hong Kong\.\n/);
  assert.equal(body.notes.split('\n').pop(), `WebsiteLeads id: registrations/${a.id}`);
  const rec = await o.storage.readJson(`registrations/${a.id}.json`);
  assert.equal(rec.partial, undefined);
  assert.equal(rec.status, 'submitted');
  assert.equal(rec.intake.ok, true);
  assert.equal(records(o.storage).length, 1);
  // after it is delivered, a stale Continue from an old tab is refused (the page then starts a new record)
  assert.equal((await H.save(partial(STEP1, a.id), o.deps)).status, 409);
  assert.equal(Form.contactOutcome(409, { error: 'already_submitted' }).kind, 'gone');
  assert.equal(o.crm.calls.length, 1);
});

test('(d2) an individual: no company asked, the name goes to the CRM as the company', async () => {
  const o = setup();
  const a = (await H.save(partial({ ...STEP1, ctype: 'individual' }), o.deps)).json;
  const r = await H.save(req({ id: a.id, data: { ...FULL, ctype: 'individual', company: '', regCountry: 'United Kingdom' }, step: 2, submit: true }), o.deps);
  assert.equal(r.status, 200);
  assert.deepEqual([o.crm.calls[0].body.ctype, o.crm.calls[0].body.company], ['individual', 'Amira Haddad']);
});

test('(e) the CRM fails on Send: kept with the same id; a retry re-delivers on the same record', async () => {
  let fail = true;
  const calls = [];
  const crm = { calls, fetch: async (url, init) => { calls.push(JSON.parse(init.body)); return fail ? { status: 503, json: async () => ({ error: 'down' }) } : { status: 200, json: async () => ({ ok: true }) }; } };
  const o = setup(crm);
  const a = (await H.save(partial(STEP1), o.deps)).json;
  const r1 = await H.save(req({ id: a.id, data: FULL, step: 2, submit: true }), o.deps);
  assert.equal(r1.status, 502);
  assert.deepEqual([r1.json.id, r1.json.intake.ok], [a.id, false]);
  assert.equal(Form.outcome(r1.status, r1.json).kind, 'failed');
  fail = false;
  const r2 = await H.save(req({ id: a.id, data: FULL, step: 2, submit: true }), o.deps);
  assert.equal(r2.status, 200);
  assert.equal(Form.outcome(r2.status, r2.json).kind, 'sent');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].notes.split('\n').pop(), `WebsiteLeads id: registrations/${a.id}`);
  assert.equal(calls[1].notes.split('\n').pop(), `WebsiteLeads id: registrations/${a.id}`);
  assert.equal(records(o.storage).length, 1);
});

// ---- the page's network calls (register.js flow), with a stubbed fetch ----
function stubFetch(answer) {
  const calls = [];
  const fetch = (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return Promise.resolve({ status: answer(calls.length, JSON.parse(init.body)).status, json: () => Promise.resolve(answer(calls.length, JSON.parse(init.body)).json) });
  };
  return { calls, fetch };
}
const ID = 'c'.repeat(32);
const api = (n, body) => body.submit ? { status: 200, json: { ok: true, id: ID, reference: 'DB-CCCCCC', status: 'submitted', intake: { ok: true, status: 200 } } }
  : { status: 200, json: { ok: true, id: ID, reference: 'DB-CCCCCC', status: 'draft', partial: true } };

test('(f) register.js: no fetch before Continue; one on Continue (step 1 only); one on Send with the same id', async () => {
  const s = stubFetch(api);
  const ids = [];
  // load (with nothing kept) and typing only touch localStorage; the flow is the page's only way to the network
  const fl = Form.flow({ fetch: s.fetch, id: null, onId: (id) => ids.push(id) });
  for (const ch of 'Amira') Form.validateContact({ ...STEP1, name: ch });
  Form.contactOf(FULL);
  assert.equal(s.calls.length, 0, 'nothing on load or while typing');
  assert.equal(fl.id(), null);

  const c = await fl.saveContact(FULL);
  assert.deepEqual(c, { kind: 'saved', id: ID, reference: 'DB-CCCCCC' });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0].url, '/api/save');
  assert.deepEqual(s.calls[0].body, { data: STEP1, step: 1, partial: true }, 'only step 1 answers, no id yet, no submit');
  assert.equal(fl.id(), ID);

  const done = await fl.submit(FULL);
  assert.deepEqual(done, { kind: 'sent', reference: 'DB-CCCCCC' });
  assert.equal(s.calls.length, 2);
  assert.deepEqual(s.calls[1].body, { id: ID, data: FULL, step: 2, submit: true });
  assert.deepEqual(ids, [ID, ID]);
});

test('(f2) register.js: a double click while saving makes one call; Continue again and a reload reuse the id', async () => {
  const s = stubFetch(api);
  const fl = Form.flow({ fetch: s.fetch });
  const [x, y] = [fl.saveContact(FULL), fl.saveContact(FULL)];
  assert.equal(fl.busy(), true);
  assert.equal(x, y, 'the same promise');
  await x;
  assert.equal(s.calls.length, 1);
  await fl.saveContact(FULL); // Back, then Continue again
  assert.equal(s.calls[1].body.id, ID);
  // a reload: the id comes back from localStorage
  const again = Form.flow({ fetch: s.fetch, id: ID });
  await again.saveContact(FULL);
  assert.equal(s.calls[2].body.id, ID);
  // Send while Continue is still in flight does not start a second request
  const p = again.saveContact(FULL), q = again.submit(FULL);
  assert.equal(p, q);
  await p;
  assert.equal(s.calls.length, 4);
  assert.equal(Form.flow({ fetch: s.fetch, id: 'not-an-id' }).id(), null);
});

test('(f3) register.js: a failed Continue keeps the answers and does not advance; a lost id starts once more fresh', async () => {
  const down = stubFetch(() => ({ status: 503, json: { error: 'storage_not_configured' } }));
  const fl = Form.flow({ fetch: down.fetch, id: ID });
  assert.equal((await fl.saveContact(FULL)).kind, 'failed');
  assert.equal(fl.id(), ID, 'the id is kept for the retry');
  assert.equal((await Form.flow({ fetch: stubFetch(() => ({ status: 429, json: {} })).fetch }).saveContact(FULL)).kind, 'busy');
  // 404 for a kept id: one retry without the id
  const gone = stubFetch((n) => n === 1 ? { status: 404, json: { error: 'not_found' } } : api(n, {}));
  const g = Form.flow({ fetch: gone.fetch, id: 'd'.repeat(32) });
  assert.equal((await g.saveContact(FULL)).kind, 'saved');
  assert.deepEqual([gone.calls.length, gone.calls[0].body.id, gone.calls[1].body.id], [2, 'd'.repeat(32), undefined]);
  // a Send whose CRM call failed keeps the id, and sending again goes to the same record
  const half = stubFetch((n) => n === 1 ? { status: 502, json: { ok: false, id: ID, status: 'submitted', intake: { ok: false } } } : api(n, { submit: true }));
  const h = Form.flow({ fetch: half.fetch, id: ID });
  assert.equal((await h.submit(FULL)).kind, 'failed');
  assert.equal((await h.submit(FULL)).kind, 'sent');
  assert.deepEqual(half.calls.map((c) => c.body.id), [ID, ID]);
});

test('(f4) Continue answers: saved only for a stored draft with an id', () => {
  const o = Form.contactOutcome;
  assert.equal(o(200, { id: ID, status: 'draft' }).kind, 'saved');
  assert.equal(o(200, { status: 'draft' }).kind, 'failed');
  assert.equal(o(200, { id: ID, status: 'submitted', intake: { ok: true } }).kind, 'failed');
  assert.equal(o(500, {}).kind, 'failed');
  assert.equal(o(404, { error: 'not_found' }).kind, 'gone');
  assert.deepEqual(Form.contactOf({ ...FULL, ctype: 'other', name: '  Amira Haddad ' }), { ...STEP1, name: 'Amira Haddad' });
});

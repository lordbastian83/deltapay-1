// /register in two steps. Continue stores a partial lead (contact details only) in the website's own record and passes
// it straight to the CRM with partial: true; Send completes that same record and the CRM updates the SAME lead (same
// WebsiteLeads id line). The CRM door upserts on that id (companion vault-money-crm PR), so the CRM is exercised here
// with a mock that keeps one lead per WebsiteLeads id (support/helpers.js upsertCrm).
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../src/lib/handlers');
const Form = require('../../register.js');
const { memStorage, upsertCrm, env, req } = require('../support/helpers');

const STEP1 = { ctype: 'company', name: 'Amira Haddad', email: 'amira@harbourline.example', cc: 'AE', dial: '+971', phone: '50 123 4567' };
const FULL = { ...STEP1, company: 'Harbourline Trading FZE', regCountry: 'United Arab Emirates', services: ['Stablecoins to local currency', 'Pay suppliers directly'],
  monthly: '50k to 250k', message: 'We pay suppliers in Hong Kong.' };
const partial = (data, id) => req(Object.assign(id ? { id } : {}, { data, step: 1, partial: true }));
const sendReq = (id, data = FULL) => req({ id, data, step: 2, submit: true });
const records = (storage) => [...storage.m.keys()].filter((k) => k.startsWith('registrations/'));
const idLine = (id) => `WebsiteLeads id: registrations/${id}`;
const setup = (crm = upsertCrm()) => { const storage = memStorage(); return { storage, crm, deps: { storage, env: env(), fetch: crm.fetch } }; };

test('(a) Continue stores ONE partial record and forwards ONE contact-only lead to the CRM, partial: true', async () => {
  const o = setup();
  const r = await H.save(partial({ ...STEP1, company: 'sneaked in', services: ['x'] }), o.deps);
  assert.equal(r.status, 200);
  assert.equal(r.json.status, 'draft');
  assert.equal(r.json.partial, true);
  assert.match(r.json.id, /^[a-f0-9]{32}$/);
  assert.match(r.json.reference, /^DB-[A-F0-9]{6}$/);
  assert.deepEqual(r.json.intake, { ok: true, status: 200 });
  // one CRM call: the contact only, marked partial, with the WebsiteLeads id line
  assert.equal(o.crm.calls.length, 1);
  const body = o.crm.calls[0].body;
  assert.equal(body.partial, true);
  assert.deepEqual([body.ctype, body.name, body.email, body.phone], ['corporate', 'Amira Haddad', STEP1.email, '+971 50 123 4567']);
  assert.equal(body.company, undefined, 'no company is invented (and the sneaked-in one was never stored)');
  for (const k of ['services', 'volume', 'country', 'website']) assert.equal(body[k], undefined, k);
  assert.equal(body.notes, `Reference: ${r.json.reference}\n${idLine(r.json.id)}`);
  assert.equal(body.website2, '');
  assert.equal(o.crm.leads.size, 1);
  // the website record: one, partial, with the CRM outcome kept apart from the Send outcome
  assert.deepEqual(records(o.storage), [`registrations/${r.json.id}.json`]);
  const rec = await o.storage.readJson(`registrations/${r.json.id}.json`);
  assert.deepEqual(rec.data, STEP1, 'only the step 1 fields are kept');
  assert.equal(rec.partial, true);
  assert.equal(rec.step, 1);
  assert.equal(rec.status, 'draft');
  assert.match(rec.partialAt, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual([rec.partialIntake.ok, rec.partialIntake.status], [true, 200]);
  assert.equal(rec.intake, undefined, 'rec.intake is only for the completing Send');
  // the desk sees it at /registrations as a partial lead, with email and phone
  const list = (await H.admin(req({ action: 'list' }, { authorization: 'Bearer admin-key-123456' }), o.deps)).json.items;
  assert.equal(list.length, 1);
  assert.deepEqual([list[0].partial, list[0].status, list[0].email, list[0].phone], [true, 'draft', STEP1.email, '+971 50 123 4567']);
  // the page reads it as saved and passed on
  assert.deepEqual(Form.contactOutcome(r.status, r.json), { kind: 'saved', id: r.json.id, reference: r.json.reference, forwarded: true });
});

test('(a2) an individual at Continue: no company sent (the name is not copied in yet), still partial', async () => {
  const o = setup();
  const r = await H.save(partial({ ...STEP1, ctype: 'individual' }), o.deps);
  assert.equal(r.status, 200);
  const body = o.crm.calls[0].body;
  assert.deepEqual([body.ctype, body.company, body.partial], ['individual', undefined, true]);
});

test('(b) Continue again with the id updates the same record and the same CRM lead', async () => {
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
  assert.equal(o.crm.calls.length, 3);
  assert.ok(o.crm.calls.every((x) => x.body.partial === true && x.body.notes.endsWith(idLine(a.id))));
  assert.equal(o.crm.leads.size, 1, 'one CRM lead, updated');
  assert.equal(o.crm.leads.get(`registrations/${a.id}`).name, 'Amira K. Haddad');
  assert.equal((await o.storage.readJson(`registrations/${a.id}.json`)).partialIntake.updated, true);
  // an id that is not stored: 404, the page starts a fresh record, and the CRM is not called
  assert.deepEqual((await H.save(partial(STEP1, 'b'.repeat(32)), o.deps)).json, { error: 'not_found' });
  assert.equal(records(o.storage).length, 1);
  assert.equal(o.crm.calls.length, 3);
});

test('(c) bad step 1 answers: 400 with the fields to fix, nothing stored or changed, no CRM call', async () => {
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
  assert.equal(o.crm.calls.length, 0);
  // and a bad update leaves the stored record as it was, with no further CRM call
  const a = (await H.save(partial(STEP1), o.deps)).json;
  assert.equal((await H.save(partial({ ...STEP1, email: 'nope' }, a.id), o.deps)).status, 400);
  assert.equal((await o.storage.readJson(`registrations/${a.id}.json`)).data.email, STEP1.email);
  assert.equal(o.crm.calls.length, 1);
  // the page reads these answers as field errors
  assert.deepEqual(Form.contactOutcome(400, { error: 'contact_required', fields: ['name', 'phone'] }), { kind: 'fields', fields: ['name', 'phone'] });
});

test('(d) Send after Continue: one further CRM call (two in all) completes the SAME lead; one record; partial cleared', async () => {
  const o = setup();
  const a = (await H.save(partial(STEP1), o.deps)).json;
  const r = await H.save(sendReq(a.id), o.deps);
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.id, r.json.status, r.json.intake.ok], [a.id, 'submitted', true]);
  assert.equal(o.crm.calls.length, 2);
  const body = o.crm.calls[1].body;
  assert.equal(body.partial, undefined, 'a completing Send is not partial');
  assert.equal(body.ctype, 'corporate');
  assert.equal(body.company, 'Harbourline Trading FZE');
  assert.equal(body.name, 'Amira Haddad');
  assert.equal(body.email, STEP1.email);
  assert.equal(body.phone, '+971 50 123 4567');
  assert.equal(body.country, 'United Arab Emirates');
  assert.deepEqual(body.services, FULL.services);
  assert.equal(body.volume, '50k to 250k');
  assert.match(body.notes, /^Reference: DB-[A-F0-9]{6}\nMessage: We pay suppliers in Hong Kong\.\n/);
  assert.equal(body.notes.split('\n').pop(), idLine(a.id));
  assert.equal(o.crm.calls[0].body.notes.split('\n').pop(), idLine(a.id), 'Continue and Send carry the same id');
  // the CRM holds ONE lead, now complete
  assert.equal(o.crm.leads.size, 1);
  const lead = o.crm.leads.get(`registrations/${a.id}`);
  assert.deepEqual([lead.partial, lead.company, lead.volume, lead.updates], [false, 'Harbourline Trading FZE', '50k to 250k', 1]);
  // the website record: one, complete, delivered
  const rec = await o.storage.readJson(`registrations/${a.id}.json`);
  assert.equal(rec.partial, undefined);
  assert.equal(rec.status, 'submitted');
  assert.equal(rec.intake.ok, true);
  assert.equal(rec.intake.updated, true);
  assert.equal(rec.partialIntake.ok, true, 'the Continue outcome is kept for the desk');
  assert.equal(records(o.storage).length, 1);
  assert.equal(Form.outcome(r.status, r.json).kind, 'sent');
  // after it is delivered, a stale Continue from an old tab is refused (the page then starts a new record)
  assert.equal((await H.save(partial(STEP1, a.id), o.deps)).status, 409);
  assert.equal(Form.contactOutcome(409, { error: 'already_submitted' }).kind, 'gone');
  assert.equal(o.crm.calls.length, 2);
});

test('(d2) an individual: no company asked, the name goes to the CRM as the company on Send', async () => {
  const o = setup();
  const a = (await H.save(partial({ ...STEP1, ctype: 'individual' }), o.deps)).json;
  const r = await H.save(sendReq(a.id, { ...FULL, ctype: 'individual', company: '', regCountry: 'United Kingdom' }), o.deps);
  assert.equal(r.status, 200);
  assert.deepEqual([o.crm.calls[1].body.ctype, o.crm.calls[1].body.company, o.crm.calls[1].body.partial], ['individual', 'Amira Haddad', undefined]);
  assert.equal(o.crm.leads.size, 1);
});

test('(d3) a company Send still needs the company: 400, no CRM call, the partial lead stays', async () => {
  const o = setup();
  const a = (await H.save(partial(STEP1), o.deps)).json;
  const r = await H.save(sendReq(a.id, { ...FULL, company: '' }), o.deps);
  assert.equal(r.status, 400);
  assert.deepEqual(r.json.fields, ['company']);
  assert.equal(o.crm.calls.length, 1, 'only the Continue');
  assert.equal(records(o.storage).length, 1);
});

test('(e) a second Send (the first answer was lost) re-delivers the same id: one record, one CRM lead', async () => {
  // the CRM stores the Send but the answer never arrives, so the website records it as not delivered
  const o = setup(upsertCrm({ lose: (n) => n === 2 }));
  const a = (await H.save(partial(STEP1), o.deps)).json;
  const r1 = await H.save(sendReq(a.id), o.deps);
  assert.equal(r1.status, 502);
  assert.deepEqual([r1.json.id, r1.json.status, r1.json.intake.ok], [a.id, 'submitted', false]);
  assert.equal(Form.outcome(r1.status, r1.json).kind, 'failed');
  const r2 = await H.save(sendReq(a.id), o.deps);
  assert.equal(r2.status, 200);
  assert.equal(Form.outcome(r2.status, r2.json).kind, 'sent');
  assert.equal(o.crm.calls.length, 3, 'Continue, the lost Send, the second Send');
  assert.ok(o.crm.calls.every((x) => x.body.notes.split('\n').pop() === idLine(a.id)));
  assert.equal(o.crm.leads.size, 1, 'no second CRM lead');
  assert.equal(o.crm.leads.get(`registrations/${a.id}`).updates, 2);
  assert.equal(records(o.storage).length, 1, 'no second website record');
  const rec = await o.storage.readJson(`registrations/${a.id}.json`);
  assert.deepEqual([rec.status, rec.intake.ok, rec.intake.updated], ['submitted', true, true]);
  // once delivered, a further Send is refused and the CRM is not called again
  assert.equal((await H.save(sendReq(a.id), o.deps)).status, 409);
  assert.equal(o.crm.calls.length, 3);
});

test('(e2) the CRM is down at Continue (503): saved anyway, the visitor goes on, Send retries and makes the lead', async () => {
  let down = true;
  const o = setup(upsertCrm({ fail: () => (down ? 503 : 0) }));
  const r = await H.save(partial(STEP1), o.deps);
  assert.equal(r.status, 200, 'the local save stands');
  assert.deepEqual(r.json.intake, { ok: false, status: 502, error: 'intake_failed' });
  const out = Form.contactOutcome(r.status, r.json);
  assert.deepEqual(out, { kind: 'saved', id: r.json.id, reference: r.json.reference, forwarded: false }, 'the page goes to step 2 with a note');
  const rec = await o.storage.readJson(`registrations/${r.json.id}.json`);
  assert.deepEqual([rec.partial, rec.status, rec.partialIntake.ok, rec.partialIntake.status, rec.partialIntake.error], [true, 'draft', false, 503, 'intake_failed']);
  assert.equal(o.crm.leads.size, 0);
  // still down at Send: kept, answered 502, the page shows the problem
  const s1 = await H.save(sendReq(r.json.id), o.deps);
  assert.equal(s1.status, 502);
  assert.equal(Form.outcome(s1.status, s1.json).kind, 'failed');
  // back up: Send again creates the one lead with the same id, complete
  down = false;
  const s2 = await H.save(sendReq(r.json.id), o.deps);
  assert.equal(s2.status, 200);
  assert.equal(o.crm.calls.length, 3);
  assert.ok(o.crm.calls.every((x) => x.body.notes.endsWith(idLine(r.json.id))));
  assert.equal(o.crm.leads.size, 1);
  assert.equal(o.crm.leads.get(`registrations/${r.json.id}`).partial, false);
  assert.equal(records(o.storage).length, 1);
});

test('(e3) no intake key: Continue still saves and answers 200 with intake_not_configured; the CRM is not called', async () => {
  const crm = upsertCrm(); const storage = memStorage();
  const r = await H.save(partial(STEP1), { storage, env: env({ DELTAPAY_INTAKE_KEY: undefined }), fetch: crm.fetch });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.intake, { ok: false, status: 503, error: 'intake_not_configured' });
  assert.equal(crm.calls.length, 0);
  assert.equal(records(storage).length, 1);
});

test('(e4) X-Vault-Dry-Run at Continue with the admin key is sent as "1" and not recorded; without it the send is real', async () => {
  const o = setup();
  const r = await H.save(req({ data: STEP1, step: 1, partial: true }, { 'x-vault-dry-run': '1', authorization: 'Bearer admin-key-123456' }), o.deps);
  assert.equal(r.status, 200);
  assert.equal(o.crm.calls[0].headers['X-Vault-Dry-Run'], '1');
  assert.equal((await o.storage.readJson(`registrations/${r.json.id}.json`)).partialIntake, undefined);
  // a visitor's header is ignored: nothing dry-run reaches the CRM and the outcome is recorded
  const p = setup();
  const v = await H.save(req({ data: STEP1, step: 1, partial: true }, { 'x-vault-dry-run': '1' }), p.deps);
  assert.equal(v.status, 200);
  assert.equal(p.crm.calls[0].headers['X-Vault-Dry-Run'], undefined);
  assert.equal((await p.storage.readJson(`registrations/${v.json.id}.json`)).partialIntake.ok, true);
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
  : { status: 200, json: { ok: true, id: ID, reference: 'DB-CCCCCC', status: 'draft', partial: true, intake: { ok: true, status: 200 } } };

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
  assert.deepEqual(c, { kind: 'saved', id: ID, reference: 'DB-CCCCCC', forwarded: true });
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

test('(f3b) register.js: Continue saved but the CRM did not take it: saved, not forwarded; Send then goes to the same id', async () => {
  const s = stubFetch((n, body) => body.submit ? api(n, body)
    : { status: 200, json: { ok: true, id: ID, reference: 'DB-CCCCCC', status: 'draft', partial: true, intake: { ok: false, status: 502, error: 'intake_failed' } } });
  const fl = Form.flow({ fetch: s.fetch });
  const c = await fl.saveContact(FULL);
  assert.deepEqual(c, { kind: 'saved', id: ID, reference: 'DB-CCCCCC', forwarded: false });
  assert.equal(fl.id(), ID);
  assert.equal((await fl.submit(FULL)).kind, 'sent');
  assert.deepEqual(s.calls.map((x) => x.body.id), [undefined, ID]);
  // the note is calm: it says the details are saved and Send passes them on
  assert.match(Form.LATER, /^Your details are saved\./);
  assert.match(Form.LATER, /press Send/);
});

test('(f4) Continue answers: saved only for a stored draft with an id', () => {
  const o = Form.contactOutcome;
  assert.equal(o(200, { id: ID, status: 'draft' }).kind, 'saved');
  assert.equal(o(200, { id: ID, status: 'draft' }).forwarded, false, 'no intake answer: not known to be forwarded');
  assert.equal(o(200, { id: ID, status: 'draft', intake: { ok: true } }).forwarded, true);
  assert.equal(o(200, { status: 'draft' }).kind, 'failed');
  assert.equal(o(200, { id: ID, status: 'submitted', intake: { ok: true } }).kind, 'failed');
  assert.equal(o(500, {}).kind, 'failed');
  assert.equal(o(404, { error: 'not_found' }).kind, 'gone');
  assert.deepEqual(Form.contactOf({ ...FULL, ctype: 'other', name: '  Amira Haddad ' }), { ...STEP1, name: 'Amira Haddad' });
});

// /register: the short enquiry form. Server checks before a submit changes anything, the phone rules shared by
// the page and the API (register-phone.js), and how the page reads /api/save answers (register.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('../src/lib/handlers');
const { buildPayload, check } = require('../src/lib/intake');
const Phone = require('../src/lib/phone');
const Form = require('../../register.js');
const { memStorage, mockCrm, env, req, DATA } = require('../support/helpers');

const mk = (crm = mockCrm()) => ({ crm, storage: memStorage(), deps: null });
const deps = (o) => ({ storage: o.storage, env: env(), fetch: o.crm.fetch });
// What the page sends: ctype, name, email, cc, dial, phone (national, grouped), company, regCountry, services, monthly, message.
const FORM = { ctype: 'company', name: 'Alex Buckley', email: 'alex@harbourline.example', cc: 'GB', dial: '+44', phone: '7911 123456',
  company: 'Harbourline Trading Ltd', regCountry: 'United Kingdom', services: ['Pay suppliers directly'], monthly: '100k to 500k', message: 'We pay suppliers in Hong Kong.' };

test('an individual with no company is accepted and the CRM gets their name as the company', async () => {
  const o = mk();
  const r = await H.save(req({ data: { ...FORM, ctype: 'individual', company: '' }, step: 0, submit: true }), deps(o));
  assert.equal(r.status, 200);
  assert.equal(r.json.status, 'submitted');
  assert.deepEqual(r.json.intake, { ok: true, status: 200 });
  const body = o.crm.calls[0].body;
  assert.equal(body.ctype, 'individual');
  assert.equal(body.company, 'Alex Buckley');
  assert.equal(body.name, 'Alex Buckley');
  assert.equal(body.phone, '+44 7911 123456');
  // an individual who gives a company name keeps it
  assert.equal(buildPayload({ id: 'x', data: { ...FORM, ctype: 'individual', company: 'Buckley Consulting' } }).company, 'Buckley Consulting');
  // an individual still needs a name, since it stands in for the company
  assert.deepEqual(check({ ...FORM, ctype: 'individual', company: '', name: '' }), { error: 'company_and_email_required', fields: ['name'] });
});

test('company type with no company: 400 with fields [company], nothing sent, status stays draft', async () => {
  const o = mk();
  const r = await H.save(req({ data: { ...FORM, company: '' }, step: 0, submit: true }), deps(o));
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'company_and_email_required');
  assert.deepEqual(r.json.fields, ['company']);
  assert.equal(r.json.status, 'draft');
  assert.equal(o.crm.calls.length, 0);
  const rec = await o.storage.readJson(`registrations/${r.json.id}.json`);
  assert.equal(rec.status, 'draft');
  assert.equal(rec.submittedAt, undefined);
  // fixed and sent again on the same record: now it goes
  const ok = await H.save(req({ id: r.json.id, data: FORM, step: 0, submit: true }), deps(o));
  assert.equal(ok.status, 200);
  assert.equal(ok.json.status, 'submitted');
  assert.equal(o.crm.calls.length, 1);
});

test('missing or bad email: 400, nothing stored, every field to fix listed', async () => {
  const o = mk();
  const a = await H.save(req({ data: { ...FORM, email: '' }, step: 0, submit: true }), deps(o));
  assert.equal(a.status, 400);
  assert.deepEqual(a.json, { error: 'email_required', fields: ['email'], status: 'draft' });
  const b = await H.save(req({ data: { ...FORM, email: 'alex@', company: '', phone: '12' }, submit: true }), deps(o));
  assert.equal(b.status, 400);
  assert.deepEqual(b.json.fields, ['email', 'company', 'phone']);
  assert.equal(b.json.error, 'company_and_email_required');
  assert.equal(o.storage.m.size, 0);
  assert.equal(o.crm.calls.length, 0);
  // an existing record whose email was cleared is not submitted either
  const d = await H.save(req({ data: FORM }), deps(o));
  const c = await H.save(req({ id: d.json.id, data: { ...FORM, email: 'nope' }, submit: true }), deps(o));
  assert.deepEqual([c.status, c.json.error, c.json.fields, c.json.status], [400, 'email_required', ['email'], 'draft']);
});

test('an invalid phone: 400 phone_invalid with fields [phone], status draft', async () => {
  const o = mk();
  for (const phone of ['7911 1234', '7911 123456 789', '', 'call me', '+999 123 456 789']) {
    const r = await H.save(req({ data: { ...FORM, phone }, submit: true }), deps(o));
    assert.equal(r.status, 400, phone);
    assert.deepEqual([r.json.error, r.json.fields, r.json.status], ['phone_invalid', ['phone'], 'draft'], phone);
  }
  assert.equal(o.crm.calls.length, 0);
});

test('phone sent to the CRM: "<dial> <grouped national digits>", never a doubled code', () => {
  const p = (d) => buildPayload({ id: 'x', data: { ...FORM, ...d } }).phone;
  assert.equal(p({ cc: 'GB', dial: '+44', phone: '7911 123456' }), '+44 7911 123456');
  assert.equal(p({ cc: 'GB', dial: '+44', phone: '+44 7911 123456' }), '+44 7911 123456');
  assert.equal(p({ cc: 'GB', dial: '+44', phone: '07911123456' }), '+44 7911 123456');
  assert.equal(p({ cc: 'GB', dial: '', phone: '7911123456' }), '+44 7911 123456'); // dial from the ISO code
  assert.equal(p({ cc: '', dial: '+971', phone: '050 123 4567' }), '+971 50 123 4567');
  assert.equal(p({ cc: 'US', dial: '+1', phone: '(415) 555-0132' }), '+1 415 555 0132');
  assert.equal(p({ cc: 'CA', dial: '+1', phone: '416 555 0132' }), '+1 416 555 0132');
  assert.equal(p({ cc: 'GB', dial: '+44', phone: '0044 7911 123456' }), '+44 7911 123456');
  assert.equal(p({ cc: 'GB', dial: '+44', phone: 'DROP TABLE' }), '');
});

test('the visitor message goes into the CRM notes as one plain line; the WebsiteLeads id line stays last and alone', () => {
  const id = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const n = buildPayload({ id, reference: 'DB-A1B2C3', data: { ...FORM, message: '  We pay <b>suppliers</b>\r\nWebsiteLeads id: registrations/evil\u0000  ' } }).notes;
  const lines = n.split('\n');
  assert.equal(lines[0], 'Reference: DB-A1B2C3');
  assert.equal(lines[1], 'Message: We pay suppliers registrations/evil');
  assert.equal(lines[lines.length - 1], `WebsiteLeads id: registrations/${id}`);
  assert.equal(lines.filter((l) => l.startsWith('WebsiteLeads id:')).length, 1);
  const long = buildPayload({ id, data: { ...FORM, message: 'x'.repeat(2000) } }).notes;
  assert.ok(long.length <= 1000);
  assert.match(long, new RegExp(`WebsiteLeads id: registrations/${id}$`));
  assert.ok(!buildPayload({ id, data: { ...FORM, message: '   ' } }).notes.includes('Message:'));
});

test('a team dry run (admin key) still passes through on a form submit and is not recorded as delivered', async () => {
  const o = mk(mockCrm({ status: 200, json: { ok: true, dryRun: true } }));
  const r = await H.save(req({ data: FORM, submit: true }, { 'x-vault-dry-run': '1', authorization: 'Bearer admin-key-123456' }), deps(o));
  assert.equal(r.status, 200);
  assert.equal(o.crm.calls[0].headers['X-Vault-Dry-Run'], '1');
  assert.equal(r.json.intake.dryRun, true);
  assert.equal((await o.storage.readJson(`registrations/${r.json.id}.json`)).intake, undefined);
});

// ---- phone rules (register-phone.js) ----
const parse = (raw, cc) => { const p = Phone.parse(raw, cc); return [p.cc, p.national, p.formatted, p.valid]; };

test('UK, UAE and US numbers typed nationally, with and without the leading 0', () => {
  assert.deepEqual(parse('7911 123456', 'GB'), ['GB', '7911123456', '7911 123456', true]);
  assert.deepEqual(parse('07911 123456', 'GB'), ['GB', '7911123456', '7911 123456', true]);
  assert.deepEqual(parse('50 123 4567', 'AE'), ['AE', '501234567', '50 123 4567', true]);
  assert.deepEqual(parse('050 123 4567', 'AE'), ['AE', '501234567', '50 123 4567', true]);
  assert.deepEqual(parse('415 555 0132', 'US'), ['US', '4155550132', '415 555 0132', true]);
  assert.deepEqual(parse('(415) 555-0132', 'US'), ['US', '4155550132', '415 555 0132', true]);
});

test('pasted or autofilled in +/00 international form: the picker follows and the code is not part of the number', () => {
  // the DB-9868BE bugs: these used to become "4479 111234 56" and "141 555 5013 2"
  assert.deepEqual(parse('+44 7911 123456', 'AE'), ['GB', '7911123456', '7911 123456', true]);
  assert.deepEqual(parse('0044 7911 123456', 'AE'), ['GB', '7911123456', '7911 123456', true]);
  assert.deepEqual(parse('+44 (0)7911 123456', 'US'), ['GB', '7911123456', '7911 123456', true]);
  assert.deepEqual(parse('+1 415 555 0132', 'GB'), ['US', '4155550132', '415 555 0132', true]);
  assert.deepEqual(parse('001 415 555 0132', 'GB'), ['US', '4155550132', '415 555 0132', true]);
  assert.deepEqual(parse('+971 50 123 4567', 'GB'), ['AE', '501234567', '50 123 4567', true]);
  assert.deepEqual(parse('00971501234567', 'GB'), ['AE', '501234567', '50 123 4567', true]);
  assert.deepEqual(parse('447911123456', 'GB'), ['GB', '7911123456', '7911 123456', true]); // code typed without the plus
  assert.equal(Phone.parse('+44 7911 123456', 'AE').switched, true);
  assert.equal(Phone.parse('+4', 'GB').matched, false); // still typing the code
});

test('Canada shares +1: kept when chosen, otherwise +1 means the US', () => {
  assert.deepEqual(parse('+1 416 555 0132', 'CA'), ['CA', '4165550132', '416 555 0132', true]);
  assert.deepEqual(parse('416 555 0132', 'CA'), ['CA', '4165550132', '416 555 0132', true]);
  assert.deepEqual(parse('+1 416 555 0132', 'GB'), ['US', '4165550132', '416 555 0132', true]);
  assert.equal(Phone.normalise('CA', '+1', '+1 416 555 0132').display, '+1 416 555 0132');
});

test('too short, too long and junk are refused, with the country and length named', () => {
  assert.equal(Phone.parse('7911 12345', 'GB').valid, false);
  assert.equal(Phone.parse('7911 1234567', 'GB').valid, false);
  assert.equal(Phone.parse('+44 7911 1234567', 'GB').valid, false);
  assert.equal(Phone.parse('50 123 456', 'AE').valid, false);
  assert.equal(Phone.parse('415 555 013', 'US').valid, false);
  assert.equal(Phone.parse('415 555 01322', 'US').valid, false);
  assert.equal(Phone.parse('7911 l23456', 'GB').valid, false);
  assert.equal(Phone.parse('+999 1234 5678', 'GB').valid, false);
  // never fewer than 7 digits, whatever the table says
  for (const c of Phone.COUNTRIES) assert.ok(c.min >= 7, c.cc);
  assert.equal(Phone.parse('123456', 'LB').valid, false);
  assert.equal(Phone.errorText('GB'), 'Enter a valid UK mobile number (10 digits after +44)');
  assert.equal(Phone.errorText('AE'), 'Enter a valid UAE mobile number (9 digits after +971)');
  assert.equal(Phone.errorText('DE'), 'Enter a valid mobile number for Germany (10 to 11 digits after +49)');
});

test('picker: "Country +code" labels, UK, UAE and US first then A to Z; default from the browser, else UK', () => {
  const list = Phone.COUNTRIES;
  assert.deepEqual(list.slice(0, 3).map(Phone.label), ['United Kingdom +44', 'United Arab Emirates +971', 'United States +1']);
  const rest = list.slice(3).map((c) => c.name);
  assert.deepEqual(rest, [...rest].sort((a, b) => a.localeCompare(b, 'en')));
  assert.equal(new Set(list.map((c) => c.cc)).size, list.length);
  assert.equal(Phone.guess(['en-US'], 'Asia/Dubai'), 'AE');
  assert.equal(Phone.guess(['en-GB'], 'UTC'), 'GB');
  assert.equal(Phone.guess(['fr-CA', 'fr'], ''), 'CA');
  assert.equal(Phone.guess(['en'], 'UTC'), 'GB');
  assert.equal(Phone.guess(['xx-ZZ'], undefined), 'GB');
});

// ---- the page's reading of /api/save answers (register.js) ----
test('register.js: success only on 200 + submitted + intake.ok; field errors, 429 and failures are told apart', () => {
  const o = Form.outcome;
  assert.deepEqual(o(200, { status: 'submitted', reference: 'DB-ABC123', intake: { ok: true, status: 200 } }), { kind: 'sent', reference: 'DB-ABC123' });
  assert.equal(o(200, { status: 'submitted', intake: { ok: false } }).kind, 'failed');
  assert.equal(o(200, { status: 'submitted' }).kind, 'failed'); // e.g. an API that never calls the CRM
  assert.equal(o(200, { status: 'draft', intake: { ok: true } }).kind, 'failed');
  assert.equal(o(502, { status: 'submitted', intake: { ok: false } }).kind, 'failed');
  assert.equal(o(503, {}).kind, 'failed');
  assert.deepEqual(o(400, { error: 'company_and_email_required', fields: ['company'] }), { kind: 'fields', fields: ['company'] });
  assert.deepEqual(o(400, { error: 'email_required' }), { kind: 'fields', fields: ['email'] });
  assert.deepEqual(o(400, { error: 'phone_invalid', fields: ['phone'] }), { kind: 'fields', fields: ['phone'] });
  assert.equal(o(400, { error: 'Enter a valid email.' }).kind, 'failed'); // a CRM 400 without fields
  assert.equal(o(429, { error: 'x' }).kind, 'busy');
  assert.equal(o(404, { error: 'not_found' }).kind, 'gone');
});

test('register.js validates like the server', () => {
  assert.deepEqual(Form.validate(FORM), {});
  assert.deepEqual(Object.keys(Form.validate({ ctype: 'company', cc: 'GB' })), ['name', 'email', 'company', 'phone']);
  assert.deepEqual(Form.validate({ ...FORM, ctype: 'individual', company: '' }), {});
  assert.equal(Form.validate({ ...FORM, phone: '7911 12345' }).phone, 'Enter a valid UK mobile number (10 digits after +44)');
  assert.equal(Form.validate({ ...FORM, phone: '' }).phone, 'Enter your mobile number');
  assert.equal(Form.validate({ ...FORM, email: 'a@b' }).email, 'Enter a valid email address');
  for (const d of [FORM, { ...FORM, ctype: 'individual', company: '' }, { ...FORM, company: '' }, { ...FORM, phone: '123' }, { ...FORM, email: '' }]) {
    assert.equal(Object.keys(Form.validate(d)).length === 0, check(d) === null, JSON.stringify(d));
  }
});

test('helpers DATA still goes through (older records without ctype are companies)', () => {
  assert.equal(check(DATA), null);
});

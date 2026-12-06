// Server-side CRM intake proxy. Contract: intake-contract.md (Vercel /register contract).
// The key comes from app settings only. It is sent only as the x-delta-intake-key header and is never
// returned, logged or put in a URL. No x-vm-forward-secret and no tenant field is sent.
const { clientIp } = require('./core');
const Phone = require('./phone');

const DEFAULT_URL = 'https://crm.delta-bridge.io/api/onboard/dp/intake';
const t = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// One line of plain text: control characters and angle brackets dropped, whitespace collapsed. A visitor's message
// therefore cannot add lines of its own (such as a second WebsiteLeads id line) to the notes.
const oneLine = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

function notes(rec) {
  const d = rec.data || {};
  const idLine = `WebsiteLeads id: registrations/${rec.id}`;
  const bits = [
    rec.reference && `Reference: ${rec.reference}`,
    oneLine(d.message, 500) && `Message: ${oneLine(d.message, 500)}`,
    d.licence && `Registration no: ${t(d.licence, 60)}`,
    d.sector && `Sector: ${t(d.sector, 80)}`,
    Array.isArray(d.payCountries) && d.payCountries.length && `Pays to: ${d.payCountries.slice(0, 8).map((x) => t(x, 40)).join(', ')}`,
    Array.isArray(d.currencies) && d.currencies.length && `Currencies: ${d.currencies.slice(0, 8).map((x) => t(x, 10)).join(', ')}`,
    d.typical && d.monthly && `Typical payment (USD): ${t(d.typical, 30)}`,
    d.source && `Source of funds: ${t(d.source, 80)}${d.sourceNote ? ' - ' + t(d.sourceNote, 160) : ''}`,
  ].filter(Boolean).join('\n');
  // The id line always survives the 1,000 character limit; extras are trimmed to fit.
  return (bits.slice(0, 1000 - idLine.length - 1) + '\n' + idLine).replace(/^\n/, '');
}

const isIndividual = (d) => d.ctype === 'individual';

// The company the CRM gets: the company name, or for an individual without one, the person's own name (the CRM's
// start form asks for "company name, or your own name").
const companyOf = (d) => t(d.company, 200) || (isIndividual(d) ? t(d.name, 200) : '');

// What stops a registration from being sent. Checked before anything is changed. Returns null when it can go, else
// { error, fields }: error is 'email_required' when only the email is wrong, 'phone_invalid' when only the phone is,
// otherwise 'company_and_email_required'. fields lists every form field to fix.
function check(d) {
  d = d || {};
  const fields = [];
  if (!t(d.name, 200)) fields.push('name'); // asked at step 1 for everyone; for an individual it also stands in for the company
  if (!EMAIL_RE.test(t(d.email, 200))) fields.push('email');
  if (!isIndividual(d) && !t(d.company, 200)) fields.push('company');
  if (!Phone.normalise(d.cc, d.dial, d.phone).ok) fields.push('phone');
  if (!fields.length) return null;
  const only = fields.length === 1 ? fields[0] : '';
  return { error: only === 'email' ? 'email_required' : only === 'phone' ? 'phone_invalid' : 'company_and_email_required', fields };
}

// The step 1 answers /register saves at Continue as a partial lead.
const CONTACT_FIELDS = ['ctype', 'name', 'email', 'cc', 'dial', 'phone'];
const contactOf = (d) => {
  d = d || {};
  return { ctype: isIndividual(d) ? 'individual' : 'company', name: t(d.name, 120), email: t(d.email, 160), cc: t(d.cc, 2).toUpperCase(), dial: t(d.dial, 6), phone: t(d.phone, 24) };
};

// What stops a partial lead (step 1) from being stored: a name, a valid email and a valid phone. Same shape as check();
// error is 'contact_required' when more than one is wrong.
function checkContact(d) {
  d = d || {};
  const fields = [];
  if (!t(d.name, 200)) fields.push('name');
  if (!EMAIL_RE.test(t(d.email, 200))) fields.push('email');
  if (!Phone.normalise(d.cc, d.dial, d.phone).ok) fields.push('phone');
  if (!fields.length) return null;
  const only = fields.length === 1 ? fields[0] : '';
  return { error: only === 'email' ? 'email_required' : only === 'phone' ? 'phone_invalid' : 'contact_required', fields };
}

// "+44 7911 123456" from the stored cc, dial and phone, or '' if there is no usable number. Never doubles the dial code.
function phoneOf(d) {
  const p = Phone.normalise(d.cc, d.dial, d.phone);
  return p.ok ? t(p.display, 50) : '';
}

// A partial lead (rec.partial, from /register's Continue): the contact details only, marked partial: true, with the
// same WebsiteLeads id line the completing Send will carry, so the CRM upserts one lead. No company is invented: it is
// sent only if the visitor typed one. Returns null without a name or a valid email.
function buildPartialPayload(rec) {
  const d = rec.data || {};
  const email = t(d.email, 200), name = t(d.name, 200);
  if (!name || !EMAIL_RE.test(email)) return null;
  const out = { ctype: isIndividual(d) ? 'individual' : 'corporate', name, email, phone: phoneOf(d) };
  if (t(d.company, 200)) out.company = t(d.company, 200);
  // Only the reference and the id line: step 2 answers that may linger on the record are not part of a contact lead.
  out.notes = notes({ id: rec.id, reference: rec.reference, data: {} });
  out.partial = true;
  out.website2 = '';
  return out;
}

// Maps a stored registration record to the CRM intake body. A partial record gives the contact-only body above.
// Otherwise (a completing Send) returns null if the company (for an individual, the name) or a valid email is missing.
function buildPayload(rec) {
  if (rec.partial === true) return buildPartialPayload(rec);
  const d = rec.data || {};
  const company = companyOf(d), email = t(d.email, 200);
  if (!company || !EMAIL_RE.test(email)) return null;
  return {
    ctype: isIndividual(d) ? 'individual' : 'corporate',
    company,
    email,
    name: t(d.name, 200),
    phone: phoneOf(d),
    country: t(d.regCountry, 100),
    website: t(d.website, 200),
    services: (Array.isArray(d.services) ? d.services : []).slice(0, 8).map((s) => t(s, 80)).filter(Boolean),
    volume: t(d.monthly || d.typical, 100),
    notes: notes(rec),
    website2: '',
  };
}

const keyOk = (env) => typeof env.DELTAPAY_INTAKE_KEY === 'string' && env.DELTAPAY_INTAKE_KEY.length >= 32;

// Result: { ok, http, body, upstream? }.  http is what /api/intake answers with; body never holds secrets.
async function forward(rec, { env, headers = {}, fetchImpl = fetch }) {
  if (!keyOk(env)) return { ok: false, http: 503, body: { error: 'intake_not_configured' } };
  const payload = buildPayload(rec);
  if (!payload) return { ok: false, http: 400, body: { error: rec.partial === true ? 'contact_required' : 'company_and_email_required' } };

  const h = { 'Content-Type': 'application/json', 'x-delta-intake-key': env.DELTAPAY_INTAKE_KEY };
  const ip = clientIp(headers);
  if (ip) h['x-delta-client-ip'] = ip;
  const dry = headers['x-vault-dry-run'];
  if (dry !== undefined) h['X-Vault-Dry-Run'] = dry; // passed through unchanged

  let r, j = {};
  try {
    r = await fetchImpl(env.DELTA_CRM_INTAKE_URL || DEFAULT_URL, { method: 'POST', headers: h, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
    j = await r.json().catch(() => ({}));
  } catch (e) {
    console.error('intake unreachable'); // no details: error text could echo the request
    return { ok: false, http: 502, body: { error: 'intake_unreachable' } };
  }
  if (r.status >= 200 && r.status < 300) {
    const body = { ok: true };
    if (j.duplicate) body.duplicate = true;
    if (j.updated) body.updated = true; // the CRM upserts on the WebsiteLeads id: a repeat id updates the same lead
    if (j.dryRun) body.dryRun = true;
    return { ok: true, http: 200, upstream: r.status, body };
  }
  console.error('intake rejected, upstream status ' + r.status);
  // 401/404 mean our own key or URL is wrong: that is not the visitor's problem, so answer 502.
  if (r.status === 400 || r.status === 413 || r.status === 429) {
    return { ok: false, http: r.status, upstream: r.status, body: { error: typeof j.error === 'string' ? j.error.slice(0, 200) : 'intake_rejected' } };
  }
  return { ok: false, http: 502, upstream: r.status, body: { error: 'intake_failed', upstream: r.status } };
}

module.exports = { buildPayload, check, checkContact, contactOf, CONTACT_FIELDS, phoneOf, forward, keyOk, DEFAULT_URL };

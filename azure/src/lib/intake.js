// Server-side CRM intake proxy. Contract: intake-contract.md (Vercel /register contract).
// The key comes from app settings only. It is sent only as the x-delta-intake-key header and is never
// returned, logged or put in a URL. No x-vm-forward-secret and no tenant field is sent.
const { clientIp } = require('./core');

const DEFAULT_URL = 'https://crm.delta-bridge.io/api/onboard/dp/intake';
const t = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

function notes(rec) {
  const d = rec.data || {};
  const idLine = `WebsiteLeads id: registrations/${rec.id}`;
  const bits = [
    rec.reference && `Reference: ${rec.reference}`,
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

// Maps a stored registration record to the CRM intake body. Returns null if company or email is missing.
function buildPayload(rec) {
  const d = rec.data || {};
  const company = t(d.company, 200), email = t(d.email, 200);
  if (!company || !email) return null;
  return {
    ctype: d.ctype === 'individual' ? 'individual' : 'corporate',
    company,
    email,
    name: t(d.name, 200),
    phone: t(`${d.dial || ''} ${d.phone || ''}`, 50),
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
  if (!payload) return { ok: false, http: 400, body: { error: 'company_and_email_required' } };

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

module.exports = { buildPayload, forward, keyOk, DEFAULT_URL };

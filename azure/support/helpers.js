// In-memory stand-in for the blob storage and a mock CRM, so tests never touch Azure or the network.
function memStorage() {
  const m = new Map();
  return {
    m,
    async readJson(p) { return m.has(p) ? JSON.parse(m.get(p).buf.toString()) : null; },
    async writeJson(p, o) { m.set(p, { buf: Buffer.from(JSON.stringify(o)), contentType: 'application/json' }); },
    async put(p, buf, contentType) { m.set(p, { buf, contentType }); },
    async getBlob(p) { const x = m.get(p); return x ? { buffer: x.buf, contentType: x.contentType } : null; },
    async list(prefix) { return [...m.keys()].filter((k) => k.startsWith(prefix)); },
  };
}

// Fake fetch that records the call and answers like the CRM.
function mockCrm(reply = { status: 200, json: { ok: true } }) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { status: reply.status, json: async () => reply.json };
  };
  return { calls, fetch };
}

// Fake CRM with the upsert contract (companion vault-money-crm PR): leads are keyed on the notes line
// "WebsiteLeads id: registrations/<id>". A new id creates one lead (DP-LD...); a repeat id updates that same lead and
// answers updated: true. A partial body never clears fields a completing body already set.
//   fail(n, body): return a status (e.g. 503) to refuse call n without storing anything, else falsy.
//   lose(n, body): return true to store the lead but lose the answer (the fetch throws, as on a timeout).
function upsertCrm({ fail = () => 0, lose = () => false } = {}) {
  const calls = [], leads = new Map();
  const fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, body });
    const n = calls.length, st = fail(n, body);
    if (st) return { status: st, json: async () => ({ error: 'down' }) };
    const m = /WebsiteLeads id: (registrations\/[a-f0-9]{32})$/.exec(body.notes || '');
    if (!m) return { status: 400, json: async () => ({ error: 'no WebsiteLeads id' }) };
    const known = leads.get(m[1]);
    const isPartial = body.partial === true;
    const fields = Object.fromEntries(Object.entries(body).filter(([k, v]) => k !== 'partial' && v !== '' && !(Array.isArray(v) && !v.length)));
    let lead;
    if (!known) {
      lead = { lead: 'DP-LD' + String(leads.size + 1).padStart(4, '0'), updates: 0, ...fields, partial: isPartial };
    } else {
      lead = known;
      lead.updates += 1;
      if (isPartial) for (const [k, v] of Object.entries(fields)) { if (lead[k] === undefined || ['name', 'email', 'phone'].includes(k)) lead[k] = v; }
      else { Object.assign(lead, fields); lead.partial = false; }
    }
    leads.set(m[1], lead);
    if (lose(n, body)) throw new Error('timeout');
    return { status: 200, json: async () => (known ? { ok: true, updated: true, id: lead.lead } : { ok: true, id: lead.lead }) };
  };
  return { calls, leads, fetch };
}

const KEY ='k'.repeat(40);
const env = (extra) => Object.assign({ AZURE_STORAGE_CONNECTION_STRING: 'DefaultEndpointsProtocol=https;AccountName=test', ADMIN_KEY: 'admin-key-123456', DELTAPAY_INTAKE_KEY: KEY }, extra);
const req = (body, headers = {}, method = 'POST') => ({ method, headers, body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body || {})) });

const DATA = { email: 'ana@harbourline.example', name: 'Ana Ruiz', cc: 'GB', dial: '+44', phone: '7911 123456', regCountry: 'United Kingdom',
  company: 'Harbourline Trading Ltd', website: 'harbourline.example', services: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'], monthly: '100k to 500k', typical: '50,000' };

module.exports = { memStorage, mockCrm, upsertCrm, env, req, KEY, DATA };

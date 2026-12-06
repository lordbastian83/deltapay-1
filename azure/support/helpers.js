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

const KEY = 'k'.repeat(40);
const env = (extra) => Object.assign({ AZURE_STORAGE_CONNECTION_STRING: 'DefaultEndpointsProtocol=https;AccountName=test', ADMIN_KEY: 'admin-key-123456', DELTAPAY_INTAKE_KEY: KEY }, extra);
const req = (body, headers = {}, method = 'POST') => ({ method, headers, body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body || {})) });

const DATA = { email: 'ana@harbourline.example', name: 'Ana Ruiz', cc: 'GB', dial: '+44', phone: '7911 123456', regCountry: 'United Kingdom',
  company: 'Harbourline Trading Ltd', website: 'harbourline.example', services: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'], monthly: '100k to 500k', typical: '50,000' };

module.exports = { memStorage, mockCrm, env, req, KEY, DATA };

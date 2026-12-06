// Shared helpers, ported from the Vercel api/_lib.js. Same ids, paths, limits and error shapes.
const crypto = require('crypto');

const ID_RE = /^[a-f0-9]{32}$/;
const newId = () => crypto.randomBytes(16).toString('hex');
const recPath = (id) => `registrations/${id}.json`;
const reference = (id) => 'DB-' + id.slice(0, 6).toUpperCase();

// Handlers return plain objects; the Functions adapters turn them into responses.
const send = (status, body) => ({ status, json: body });

// Keep only plain, bounded values so nobody can store megabytes or odd types.
function clean(v, depth = 0) {
  if (v === null || typeof v === 'boolean' || typeof v === 'number') return v;
  if (typeof v === 'string') return v.slice(0, 600);
  if (depth > 3) return null;
  if (Array.isArray(v)) return v.slice(0, 40).map((x) => clean(x, depth + 1));
  if (typeof v === 'object') {
    const o = {};
    Object.keys(v).slice(0, 60).forEach((k) => { o[String(k).slice(0, 40)] = clean(v[k], depth + 1); });
    return o;
  }
  return null;
}

// Request body as a JSON object; anything unparseable is treated as {} (same as Vercel).
function body(req) {
  try {
    const o = JSON.parse((req.body || Buffer.alloc(0)).toString('utf8') || '{}');
    return o && typeof o === 'object' ? o : {};
  } catch (e) { return {}; }
}

// ADMIN_KEY behaviour is identical to Vercel: 12+ chars, timing-safe Bearer compare.
function isAdmin(req, env) {
  const key = env.ADMIN_KEY || '';
  const given = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (key.length < 12 || given.length !== key.length) return false;
  const a = Buffer.from(given), b = Buffer.from(key);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// First hop of x-forwarded-for (Azure may append ":port"), else the platform's client IP header.
function clientIp(headers) {
  const raw = String(headers['x-forwarded-for'] || '').split(',')[0].trim()
    || String(headers['x-azure-clientip'] || headers['client-ip'] || '').trim();
  let ip = raw;
  const m6 = /^\[([^\]]+)\](?::\d+)?$/.exec(raw);
  if (m6) ip = m6[1];
  else if (/^[^:]+:\d+$/.test(raw)) ip = raw.split(':')[0];
  return /^[0-9a-fA-F.:]{2,45}$/.test(ip) ? ip : '';
}

module.exports = { ID_RE, newId, recPath, reference, send, clean, body, isAdmin, clientIp };

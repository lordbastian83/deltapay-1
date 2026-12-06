// Shared helpers for the registration API. Files starting with "_" are not exposed as routes.
const crypto = require('crypto');
const { put, get, list } = require('@vercel/blob');
// The same plain-text rules as the Azure API (one file, required from both), and the form's country picker.
const IC = require('../azure/src/lib/input-clean');
const Phone = require('../register-phone.js');

const ID_RE = /^[a-f0-9]{32}$/;
const configured = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
const newId = () => crypto.randomBytes(16).toString('hex');
const recPath = (id) => `registrations/${id}.json`;
const reference = (id) => 'DB-' + id.slice(0, 6).toUpperCase();

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff'); // stored answers come back as JSON only, never sniffed as a page
  res.end(JSON.stringify(body));
}

async function readJson(pathname) {
  const r = await get(pathname, { access: 'private', useCache: false });
  if (!r || !r.stream) return null;
  return JSON.parse(await new Response(r.stream).text());
}

async function writeJson(pathname, obj) {
  await put(pathname, JSON.stringify(obj), {
    access: 'private', allowOverwrite: true, contentType: 'application/json', cacheControlMaxAge: 60,
  });
}

// Only the /register form's own fields, each as plain text; country, services and monthly must be one of its choices.
const COUNTRY_NAMES = Phone.COUNTRIES.map((c) => c.name);
const formOf = (d) => IC.formOf(d, COUNTRY_NAMES);

function body(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  try { return JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : (req.body || '{}')); } catch (e) { return {}; }
}

function isAdmin(req) {
  const key = process.env.ADMIN_KEY || '';
  const given = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (key.length < 12 || given.length !== key.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given), Buffer.from(key));
}

module.exports = { ID_RE, configured, newId, recPath, reference, send, readJson, writeJson, formOf, IC, body, isAdmin, put, get, list };

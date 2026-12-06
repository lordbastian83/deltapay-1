// Plain-text hygiene for everything a visitor types into /register. Pure: no I/O, no dependencies. Used by the Azure
// API (handlers.js, intake.js) and by the Vercel api/ functions (api/_lib.js), so both store and forward the same thing.
//
// Modelled on the CRM's api/src/shared/inputClean.ts (and the vaultmoney-www plain JS copy). A public form once stored
// <svg onload=...> and <img onerror=...> in a lead. Rendering escapes; this makes sure what is stored and what goes to
// the CRM is plain text in the first place. Nothing here decodes entities: "&lt;svg&gt;" stays exactly that.

// Control characters (C0 except \t and \n, DEL, C1), soft hyphen, and the invisible bidi / zero-width marks that can
// reorder or hide text: U+061C, U+180E, U+200B-U+200F, U+202A-U+202E, U+2060-U+2064, U+2066-U+206F, U+FEFF, U+FFF9-U+FFFB.
const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u206f\ufeff\ufff9-\ufffb]/g;
// Line and paragraph separators become a space so the words either side stay apart.
const SEPARATORS = /[\u2028\u2029]/g;
// Anything that looks like an HTML tag, comment, doctype or processing instruction, closed or not.
const TAG = /<[a-zA-Z!/?][^>]*>?/g;
// A "<" (or a run of them) that would still open a tag after the strip.
const OPENER = /<+(?=[a-zA-Z!/?])/g;
const MAX_STRIP_PASSES = 10;

// Only strings and finite numbers are text; objects and arrays are not turned into "[object Object]" or "a,b".
const str = (v) => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');

function stripCtrl(v) {
  return str(v).replace(SEPARATORS, ' ').replace(CTRL, '');
}

// Plain text, at most max characters: control and invisible characters removed (newlines and tabs kept), anything
// tag-shaped removed until stable (so "<<script>script>" cannot reassemble), whitespace collapsed, trimmed.
function plainText(v, max) {
  let s = stripCtrl(v);
  for (let i = 0; i < MAX_STRIP_PASSES; i++) {
    const next = s.replace(TAG, '');
    if (next === s) break;
    s = next;
  }
  return s
    .replace(OPENER, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, Math.max(0, max));
}

// One line of plain text: as plainText, then every line break becomes a space and any "<" or ">" left is dropped.
function oneLine(v, max) {
  return plainText(v, 100000).replace(/[<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, Math.max(0, max));
}

function hasMarkup(v) {
  return new RegExp(TAG.source).test(str(v));
}

// A name or company name that is not plain text, and is refused rather than cleaned: the raw value carried markup, or
// what is left still holds an angle bracket, a script scheme, a data: URI or a :// link. "AT&T Ltd" and
// "O'Brien & Sons" pass; "Big Data: Analytics Ltd" passes (data: counts only when something follows the colon directly).
function nameProblem(raw) {
  const s = stripCtrl(raw);
  if (hasMarkup(s)) return true;
  const c = plainText(s, 4000);
  return /[<>]/.test(c) || /\b(?:java|vb)script\s*:/i.test(c) || /\bdata:\S/i.test(c) || /:\/\//.test(c);
}

const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
// A plain address: letters, digits and . _ % + ' - before the @ (no leading, trailing or double dot), a real domain after.
const EMAIL_RE = /^(?!\.)(?!.*\.\.)[A-Za-z0-9._%+'-]{1,64}(?<!\.)@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/;
const emailOk = (v) => typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v);

const UNSAFE = /[\s<>"'`\\]/;
const REST = /^(?::\d{1,5})?(?:[/?#][^\s<>"'`\\]*)?$/;
// A website as typed: a bare domain (optionally with a path) or an http(s) URL. Anything else is blanked.
function cleanWebsite(v, max = 200) {
  const s = stripCtrl(v).trim().slice(0, max);
  if (!s || UNSAFE.test(s)) return '';
  const m = /^(?:https?:\/\/)?([^/?#:]+)(.*)$/i.exec(s);
  if (!m) return '';
  if (!/^https?:\/\//i.test(s) && /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^:]+:\d/.test(s)) return ''; // another scheme
  return DOMAIN.test(m[1]) && REST.test(m[2]) ? s : '';
}

// What the /register form offers (register.html). Anything else is not stored.
const SERVICES = ['Stablecoins to local currency', 'Local currency to stablecoins', 'Pay suppliers directly', 'Not sure yet'];
const MONTHLY = ['Under 50k', '50k to 250k', '250k to 1m', 'Over 1m'];
const OTHER_COUNTRY = 'Another country';

const isIndividual = (d) => d.ctype === 'individual';
const obj = (d) => (d && typeof d === 'object' && !Array.isArray(d) ? d : {});

// Step 1 answers (Continue): the only keys stored, each cleaned.
function contactOf(d) {
  d = obj(d);
  const cc = oneLine(d.cc, 2).toUpperCase();
  const dial = oneLine(d.dial, 6);
  return {
    ctype: isIndividual(d) ? 'individual' : 'company',
    name: oneLine(d.name, 120),
    email: oneLine(d.email, 160),
    cc: /^[A-Z]{2}$/.test(cc) ? cc : '',
    dial: /^\+\d{1,4}$/.test(dial) ? dial : '',
    phone: oneLine(d.phone, 40).replace(/[^\d +().-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24),
  };
}

// Every answer the form has (Send): the step 1 fields plus company, regCountry, services, monthly and message. Any
// other key is dropped; country, services and monthly must be one of the form's own choices. countries is the list of
// country names the form's picker shows (register-phone.js).
function formOf(d, countries) {
  d = obj(d);
  const country = oneLine(d.regCountry, 100);
  const services = (Array.isArray(d.services) ? d.services : []).map((s) => oneLine(s, 80));
  const monthly = oneLine(d.monthly, 40);
  return Object.assign(contactOf(d), {
    company: oneLine(d.company, 200),
    regCountry: country === OTHER_COUNTRY || (countries || []).includes(country) ? country : '',
    services: SERVICES.filter((s) => services.includes(s)),
    monthly: MONTHLY.includes(monthly) ? monthly : '',
    message: plainText(d.message, 500),
  });
}

// The form fields a visitor named in a way that must be refused: ['name'], ['company'], both, or [].
function plainProblems(d) {
  d = obj(d);
  return ['name', 'company'].filter((k) => nameProblem(d[k]));
}
const PLAIN_MESSAGE = 'Please use plain text only, with no links and no < or > signs.';

// A call request: only a day and a time, as one line each.
function callRequestOf(c) {
  c = obj(c);
  return { day: oneLine(c.day, 40), time: oneLine(c.time, 40) };
}

module.exports = {
  stripCtrl, plainText, oneLine, hasMarkup, nameProblem, EMAIL_RE, emailOk, cleanWebsite,
  SERVICES, MONTHLY, OTHER_COUNTRY, contactOf, formOf, plainProblems, PLAIN_MESSAGE, callRequestOf,
};

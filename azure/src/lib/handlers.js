// Ports of api/save.js, api/load.js, api/upload.js, api/admin.js plus the new /api/intake.
// Handlers take { method, headers (lower-case keys), body (Buffer) } and deps { storage, env, fetch },
// and return { status, json } or { status, buffer, headers }.
const C = require('./core');
const { isConfigured } = require('./storage');
const intake = require('./intake');
const IC = require('./input-clean');

const notPost = (req) => req.method !== 'POST' && C.send(405, { error: 'method' });
const noStorage = (deps) => !isConfigured(deps.env) && C.send(503, { error: 'storage_not_configured' });

// A dry run (the CRM only validates) is the team's tool: it needs X-Vault-Dry-Run AND the admin key. From anyone
// else the header is ignored and never passed on to the CRM.
const isDryRun = (req, deps) => req.headers['x-vault-dry-run'] !== undefined && C.isAdmin(req, deps.env);

// A name or company name with markup, a link, "<" or ">" is refused (400) rather than cleaned, before anything is
// stored. Every other field is cleaned to plain text (input-clean.js).
function plainRefusal(d) {
  const fields = IC.plainProblems(d);
  return fields.length ? C.send(400, { error: 'plain_text_required', fields, message: IC.PLAIN_MESSAGE, status: 'draft' }) : null;
}

// Sends a record to the CRM and remembers the outcome on the record (not for dry runs). A partial record (Continue)
// keeps its outcome in rec.partialIntake, a completing Send in rec.intake: only rec.intake.ok marks a lead as delivered.
async function deliver(rec, req, deps) {
  const dryRun = isDryRun(req, deps);
  const res = await intake.forward(rec, { env: deps.env, headers: req.headers, fetchImpl: deps.fetch, dryRun });
  if (!dryRun) {
    const o = { ok: res.ok, status: res.upstream || res.http, at: new Date().toISOString() };
    if (res.ok && res.body.duplicate) o.duplicate = true;
    if (res.ok && res.body.updated) o.updated = true;
    if (!res.ok) o.error = res.body.error;
    if (rec.partial === true) rec.partialIntake = o; else rec.intake = o;
    await deps.storage.writeJson(C.recPath(rec.id), rec).catch(() => console.error('could not store intake status'));
  }
  return res;
}

// /register's Continue: { id?, data: step 1 answers, step: 1, partial: true }. Stores the contact details as a partial
// lead in the website's own record (registrations/<id>, status 'draft', partial true) so the team sees it at
// /registrations, then forwards that contact to the CRM with partial: true and the WebsiteLeads id line. The CRM upserts
// on that id, so the final Send (same record, same id) completes the same CRM lead instead of making a second one.
// Only the step 1 fields are taken, as plain text; anything else in data is ignored and earlier answers are kept.
// Bad contact details: 400 { error, fields }, nothing is stored or changed and the CRM is not called. Calling it again
// with the id updates the same record (Continue twice, Back and Continue, a reload) and the same CRM lead.
// The visitor never loses the lead to a CRM problem: the record is stored first and the answer is 200 either way, with
// intake { ok, status, error? } telling the page whether the CRM has it yet. Send delivers it again.
async function savePartial(b, req, deps) {
  const d = intake.contactOf(b.data); // plain text: what is checked is what is stored
  const bad = intake.checkContact(d);
  if (bad) return C.send(400, { error: bad.error, fields: bad.fields, status: 'draft' });
  const now = new Date().toISOString();
  let rec;
  if (b.id) {
    if (!C.ID_RE.test(String(b.id))) return C.send(400, { error: 'bad_id' });
    rec = await deps.storage.readJson(C.recPath(b.id));
    if (!rec) return C.send(404, { error: 'not_found' });
    if (rec.status === 'submitted' && rec.intake && rec.intake.ok) return C.send(409, { error: 'already_submitted', reference: rec.reference });
  } else {
    const id = C.newId();
    rec = { id, reference: C.reference(id), createdAt: now, status: 'draft', step: 1, data: {}, files: [] };
  }
  rec.data = Object.assign({}, rec.data || {}, d);
  // A send that never reached the CRM goes back to draft while the visitor edits step 1; Send delivers it again.
  rec.status = 'draft'; delete rec.submittedAt;
  rec.step = 1; rec.partial = true; rec.partialAt = now; rec.updatedAt = now;
  await deps.storage.writeJson(C.recPath(rec.id), rec); // stored first: a CRM failure never loses the contact
  const out = { ok: true, id: rec.id, reference: rec.reference, status: rec.status, partial: true };
  const r = await deliver(rec, req, deps);
  out.intake = Object.assign({ ok: r.ok, status: r.http }, r.ok ? {} : { error: r.body.error });
  if (r.ok && r.body.dryRun) out.intake.dryRun = true;
  return C.send(200, out);
}

async function save(req, deps) {
  if (notPost(req)) return notPost(req);
  if (noStorage(deps)) return noStorage(deps);
  try {
    const b = C.body(req);
    if (JSON.stringify(b).length > 60000) return C.send(413, { error: 'too_large' });
    const submit = b.submit === true;
    const refused = b.data && plainRefusal(b.data);
    if (refused) return refused;
    if (b.partial === true && !submit) return await savePartial(b, req, deps);
    let id = b.id, rec = null;
    if (id) {
      if (!C.ID_RE.test(id)) return C.send(400, { error: 'bad_id' });
      rec = await deps.storage.readJson(C.recPath(id));
      if (!rec) return C.send(404, { error: 'not_found' });
    } else {
      const d = b.data || {};
      if (!IC.emailOk(IC.oneLine(d.email, 254))) {
        // Nothing is stored without an email. A submit is told every field to fix, not just the email.
        if (!submit) return C.send(400, { error: 'email_required' });
        const bad = intake.check(d);
        return C.send(400, { error: bad.error, fields: bad.fields, status: 'draft' });
      }
      id = C.newId();
      rec = { id, reference: C.reference(id), createdAt: new Date().toISOString(), status: 'draft', step: 0, data: {}, files: [] };
    }
    const now = new Date().toISOString();
    let submitting = false;
    // A submitted registration the CRM never accepted (it failed, or only a dry run was sent) can be sent again.
    const delivered = rec.status === 'submitted' && !!(rec.intake && rec.intake.ok);
    if (rec.status === 'submitted' && (delivered || !submit)) {
      // After sending, only a call request can be added.
      if (!b.callRequest) return C.send(409, { error: 'already_submitted', reference: rec.reference });
      rec.callRequest = Object.assign(IC.callRequestOf(b.callRequest), { at: now });
    } else {
      if (b.data) rec.data = intake.formOf(b.data); // only the form's own fields, as plain text
      if (Number.isInteger(b.step)) rec.step = Math.max(0, Math.min(8, b.step));
      if (submit) {
        // Checked before the status changes: a registration the CRM would refuse stays a draft, and the browser
        // is told which fields to fix.
        const bad = intake.check(rec.data);
        if (bad) {
          rec.status = 'draft'; delete rec.submittedAt; rec.updatedAt = now;
          await deps.storage.writeJson(C.recPath(id), rec);
          return C.send(400, { error: bad.error, fields: bad.fields, id, reference: rec.reference, status: 'draft' });
        }
        rec.status = 'submitted'; rec.submittedAt = now; submitting = true;
        delete rec.partial; // complete now: no longer a contact-only lead
      }
    }
    rec.updatedAt = now;
    await deps.storage.writeJson(C.recPath(id), rec); // stored first: a CRM failure never loses the registration
    const out = { ok: true, id, reference: rec.reference, status: rec.status };
    if (submitting) {
      const r = await deliver(rec, req, deps);
      out.intake = Object.assign({ ok: r.ok, status: r.http }, r.ok ? {} : { error: r.body.error });
      if (r.ok && r.body.dryRun) out.intake.dryRun = true;
      // Not delivered: answer with the CRM's status (502, 503, 429, 400...) so the page shows the problem. The
      // registration is kept, intake.ok stays false, and sending it again retries.
      if (!r.ok) { out.ok = false; return C.send(r.http, out); }
    }
    return C.send(200, out);
  } catch (e) {
    console.error('save failed', e);
    return C.send(500, { error: 'server' });
  }
}

async function load(req, deps) {
  if (notPost(req)) return notPost(req);
  if (noStorage(deps)) return noStorage(deps);
  try {
    const { id } = C.body(req);
    if (!C.ID_RE.test(String(id || ''))) return C.send(400, { error: 'bad_id' });
    const rec = await deps.storage.readJson(C.recPath(id));
    if (!rec) return C.send(404, { error: 'not_found' });
    return C.send(200, {
      ok: true, id: rec.id, reference: rec.reference, status: rec.status, step: rec.step, data: rec.data,
      files: (rec.files || []).map((f) => ({ kind: f.kind, name: f.name, size: f.size })),
    });
  } catch (e) {
    console.error('load failed', e);
    return C.send(500, { error: 'server' });
  }
}

const KINDS = ['licence', 'id', 'address'];
const TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const MAX = 4 * 1024 * 1024;

async function upload(req, deps) {
  if (notPost(req)) return notPost(req);
  if (noStorage(deps)) return noStorage(deps);
  try {
    const id = String(req.headers['x-reg-id'] || '');
    const kind = String(req.headers['x-doc-kind'] || '');
    let name = '';
    try { name = decodeURIComponent(String(req.headers['x-file-name'] || '')); } catch (e) { name = ''; }
    if (!C.ID_RE.test(id) || !KINDS.includes(kind)) return C.send(400, { error: 'bad_request' });
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!TYPES[ext]) return C.send(415, { error: 'file_type' });
    if (Number(req.headers['content-length']) > MAX + 1024) return C.send(413, { error: 'too_large' });
    const rec = await deps.storage.readJson(C.recPath(id));
    if (!rec) return C.send(404, { error: 'not_found' });
    const buf = req.body || Buffer.alloc(0);
    if (!buf.length) return C.send(400, { error: 'empty' });
    if (buf.length > MAX) return C.send(413, { error: 'too_large' });
    const safe = name.replace(/[^A-Za-z0-9._-]+/g, '-').slice(-80);
    const path = `docs/${id}/${kind}.${ext}`;
    await deps.storage.put(path, buf, TYPES[ext]);
    rec.files = (rec.files || []).filter((f) => f.kind !== kind).concat([{ kind, name: safe, size: buf.length, path, at: new Date().toISOString() }]);
    rec.updatedAt = new Date().toISOString();
    await deps.storage.writeJson(C.recPath(id), rec);
    return C.send(200, { ok: true, kind, name: safe, size: buf.length });
  } catch (e) {
    console.error('upload failed', e);
    return C.send(500, { error: 'server' });
  }
}

async function admin(req, deps) {
  if (notPost(req)) return notPost(req);
  if (!deps.env.ADMIN_KEY) return C.send(503, { error: 'admin_not_configured' });
  if (!C.isAdmin(req, deps.env)) return C.send(401, { error: 'unauthorised' });
  if (noStorage(deps)) return noStorage(deps);
  try {
    const b = C.body(req);
    if (b.action === 'list') {
      const names = (await deps.storage.list('registrations/')).slice(0, 1000);
      const out = [];
      for (let i = 0; i < names.length; i += 10) {
        const recs = await Promise.all(names.slice(i, i + 10).map((n) => deps.storage.readJson(n).catch(() => null)));
        for (const rec of recs) {
          if (!rec) continue;
          const d = rec.data || {};
          out.push({ id: rec.id, reference: rec.reference, status: rec.status, step: rec.step, createdAt: rec.createdAt, updatedAt: rec.updatedAt,
            name: d.name || '', email: d.email || '', phone: ((d.dial || '') + ' ' + (d.phone || '')).trim(), company: d.company || '',
            files: (rec.files || []).length, call: rec.callRequest ? true : false, partial: rec.partial === true });
        }
      }
      out.sort((a, c) => String(c.updatedAt).localeCompare(String(a.updatedAt)));
      return C.send(200, { ok: true, items: out });
    }
    if (!C.ID_RE.test(String(b.id || ''))) return C.send(400, { error: 'bad_id' });
    const rec = await deps.storage.readJson(C.recPath(b.id));
    if (!rec) return C.send(404, { error: 'not_found' });
    if (b.action === 'get') return C.send(200, { ok: true, record: rec });
    if (b.action === 'file') {
      const f = (rec.files || []).find((x) => x.kind === b.kind);
      if (!f) return C.send(404, { error: 'not_found' });
      const blob = await deps.storage.getBlob(f.path);
      if (!blob) return C.send(404, { error: 'not_found' });
      return {
        status: 200, buffer: blob.buffer,
        headers: { 'Content-Type': blob.contentType || 'application/octet-stream', 'Content-Disposition': 'attachment; filename="' + f.kind + '-' + f.name + '"', 'Cache-Control': 'no-store' },
      };
    }
    return C.send(400, { error: 'bad_action' });
  } catch (e) {
    console.error('admin failed', e);
    return C.send(500, { error: 'server' });
  }
}

// POST /api/intake { id }  Sends a stored, submitted registration to the CRM (retry-safe: the CRM upserts on the
// WebsiteLeads id, so a retry updates the same lead). With X-Vault-Dry-Run and the admin key the CRM only validates,
// and the registration need not be submitted.
async function intakeRoute(req, deps) {
  if (notPost(req)) return notPost(req);
  if (!intake.keyOk(deps.env)) return C.send(503, { error: 'intake_not_configured' });
  if (noStorage(deps)) return noStorage(deps);
  try {
    const { id } = C.body(req);
    if (!C.ID_RE.test(String(id || ''))) return C.send(400, { error: 'bad_id' });
    const rec = await deps.storage.readJson(C.recPath(id));
    if (!rec) return C.send(404, { error: 'not_found' });
    if (rec.status !== 'submitted' && !isDryRun(req, deps)) return C.send(409, { error: 'not_submitted' });
    const r = await deliver(rec, req, deps);
    return C.send(r.http, r.body);
  } catch (e) {
    console.error('intake failed', e);
    return C.send(500, { error: 'server' });
  }
}

module.exports = { save, load, upload, admin, intake: intakeRoute };

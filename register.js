// /register: a two-step lead form.
//   Step 1 (you): Continue saves ONLY the contact details to /api/save as a partial lead. The API stores it and passes
//   it straight to the CRM (partial: true), so a person can follow up if the visitor stops there. If the CRM does not
//   take it yet, the page still moves on to step 2 with a calm note: the contact is stored and Send passes it on.
//   Step 2 (the business): Send completes that same record (same id) with submit: true, and the API updates the SAME CRM
//   lead (same WebsiteLeads id). Nothing else calls the network: no saves on load, typing, toggling or leaving a field.
// Answers are kept in localStorage on this device with the record id, so a reload loses nothing and updates the same
// record; they are cleared after a successful send. Phone rules live in register-phone.js (window.DBPhone), shared with the API.
(function (root, factory) {
  var api = factory(root.DBPhone || (typeof require === 'function' ? require('./register-phone.js') : null));
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document !== 'undefined') api.start(document, root);
})(typeof self !== 'undefined' ? self : this, function (Phone) {
  var KEY = 'db_register_v2';
  var ID_RE = /^[a-f0-9]{32}$/;
  var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  var WA = 'https://wa.me/447851304190';
  var HELP = 'We could not send your details just now. Your answers are still here: try again, or email support@delta-bridge.io or message us on WhatsApp +44 7851 304190.';
  var SAVE_HELP = 'We could not save your details just now. Try again, or message us on WhatsApp +44 7851 304190.';
  var LATER = 'Your details are saved. They have not reached our team yet, so we will pass them on when you press Send. Carry on below.';
  var BUSY = 'Too many tries in a short time. Wait a minute and try again, or message us on WhatsApp +44 7851 304190.';
  var MSG = { name: 'Enter your name', email: 'Enter a full email address, for example name@company.com', company: 'Enter your company name',
    phoneEmpty: 'Enter your mobile number, for example 07700 900123',
    plain: 'Use plain text only, with no links and no < or > signs' };
  // A name or company name the API refuses (400 plain_text_required): angle brackets, a script or data: scheme, a link.
  var NOT_PLAIN = /[<>]|\b(?:java|vb)script\s*:|\bdata:\S|:\/\//i;
  var CONTACT_FIELDS = ['ctype', 'name', 'email', 'cc', 'dial', 'phone'];

  var trim = function (v) { return String(v == null ? '' : v).trim(); };

  // Step 1 problems: { field: message }. Empty object when Continue can save.
  function validateContact(d) {
    var e = {};
    if (!trim(d.name)) e.name = MSG.name;
    else if (NOT_PLAIN.test(d.name)) e.name = MSG.plain;
    if (!EMAIL_RE.test(trim(d.email))) e.email = MSG.email;
    if (!trim(d.phone)) e.phone = MSG.phoneEmpty;
    else if (!Phone.parse(d.phone, d.cc).valid) e.phone = Phone.errorText(d.cc);
    return e;
  }

  // Every problem before Send: step 1 plus the company (companies only; an individual has none).
  function validate(d) {
    var e = validateContact(d), out = {};
    ['name', 'email'].forEach(function (k) { if (e[k]) out[k] = e[k]; });
    if (d.ctype !== 'individual' && !trim(d.company)) out.company = MSG.company;
    else if (d.ctype !== 'individual' && NOT_PLAIN.test(d.company)) out.company = MSG.plain;
    if (e.phone) out.phone = e.phone;
    return out;
  }

  // Only the step 1 answers: what Continue sends.
  function contactOf(d) {
    var o = {};
    CONTACT_FIELDS.forEach(function (k) { o[k] = k === 'ctype' ? (d.ctype === 'individual' ? 'individual' : 'company') : trim(d[k]); });
    return o;
  }

  // What a final /api/save answer means for the page.
  //   { kind: 'sent', reference }                 HTTP 200, status 'submitted' and the CRM took it (intake.ok true)
  //   { kind: 'fields', fields: [...] }           400 the API names fields to fix (plain: true when they must be plain text)
  //   { kind: 'busy' }                            429
  //   { kind: 'gone' }                            404 for a stored id: start a fresh record
  //   { kind: 'failed' }                          anything else, including a stored-but-not-delivered 200
  function outcome(status, j) {
    j = j || {};
    if (status === 200 && j.status === 'submitted' && j.intake && j.intake.ok === true) return { kind: 'sent', reference: j.reference || '' };
    if (status === 400 && j.error === 'plain_text_required') return { kind: 'fields', fields: Array.isArray(j.fields) && j.fields.length ? j.fields : ['name'], plain: true };
    if (status === 400 && /^(company_and_email_required|email_required|phone_invalid|contact_required)$/.test(j.error || '')) {
      var f = Array.isArray(j.fields) && j.fields.length ? j.fields : j.error === 'email_required' ? ['email'] : j.error === 'phone_invalid' ? ['phone'] : ['company', 'email'];
      return { kind: 'fields', fields: f };
    }
    if (status === 429) return { kind: 'busy' };
    if (status === 404 && j.error === 'not_found') return { kind: 'gone' };
    return { kind: 'failed' };
  }

  // What a Continue (partial save) answer means: { kind: 'saved', id, reference, forwarded } on a stored draft, else as
  // outcome(). forwarded is true only when the CRM took the contact (intake.ok true); a stored draft the CRM did not take
  // is still 'saved' (the visitor goes on to step 2 and Send retries). A 409 means that id was already sent (an old
  // tab): start a fresh record, like a 404.
  function contactOutcome(status, j) {
    j = j || {};
    if (status === 200 && ID_RE.test(j.id || '') && j.status === 'draft') return { kind: 'saved', id: j.id, reference: j.reference || '', forwarded: !!(j.intake && j.intake.ok === true) };
    if (status === 409 && j.error === 'already_submitted') return { kind: 'gone' };
    var o = outcome(status, j);
    return o.kind === 'sent' ? { kind: 'failed' } : o;
  }

  // The only code that talks to the server. One request at a time: a second Continue or Send while one is in flight
  // gets the same promise, so a double click never makes two calls. The id comes back from the first save and is sent
  // with every later call, so Continue twice, Back and Continue, a reload, and Send all update the SAME record.
  //   opts: { fetch, id (from localStorage, optional), onId(id) }
  function flow(opts) {
    var id = ID_RE.test((opts && opts.id) || '') ? opts.id : null;
    var inflight = null;
    var setId = function (v) { id = v; if (opts.onId) opts.onId(id); };
    function call(body) {
      return opts.fetch('/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j || {} }; }); });
    }
    function withId(body) { return id ? Object.assign({ id: id }, body) : body; }
    function saveContact(d, retried) {
      return call(withId({ data: contactOf(d), step: 1, partial: true })).then(function (res) {
        var o = contactOutcome(res.status, res.j);
        if (o.kind === 'saved') setId(o.id);
        if (o.kind === 'gone' && !retried) { setId(null); return saveContact(d, true); }
        return o;
      });
    }
    function submit(d, retried) {
      return call(withId({ data: d, step: 2, submit: true })).then(function (res) {
        if (ID_RE.test(res.j.id || '')) setId(res.j.id);
        var o = outcome(res.status, res.j);
        if (o.kind === 'gone' && !retried) { setId(null); return submit(d, true); }
        return o;
      });
    }
    function once(fn) {
      if (inflight) return inflight;
      inflight = fn().then(function (v) { inflight = null; return v; }, function (e) { inflight = null; throw e; });
      return inflight;
    }
    return {
      saveContact: function (d) { return once(function () { return saveContact(d); }); },
      submit: function (d) { return once(function () { return submit(d); }); },
      id: function () { return id; },
      busy: function () { return !!inflight; },
    };
  }

  function start(doc, win) {
    var form = doc.getElementById('reg');
    if (!form || !Phone) return;
    var $ = function (id) { return doc.getElementById(id); };
    var card = $('card'), ccSel = $('f-cc'), ccShow = $('cc-show'), tel = $('f-phone'), country = $('f-country'), banner = $('banner');
    var next = $('next'), send = $('send');
    var store = { get: function () { try { return JSON.parse(win.localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } },
      set: function (o) { try { win.localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* private mode: nothing kept */ } },
      clear: function () { try { win.localStorage.removeItem(KEY); } catch (e) { /* ignore */ } } };
    var saved = store.get() || {};
    var step = 1, touched = {}, ready = false;
    var fl = flow({ fetch: win.fetch.bind(win), id: saved.id, onId: function () { keep(); } });

    // pickers
    Phone.COUNTRIES.forEach(function (c) {
      var o = doc.createElement('option'); o.value = c.cc; o.textContent = Phone.label(c); ccSel.appendChild(o);
      var n = doc.createElement('option'); n.value = c.name; n.textContent = c.name; country.appendChild(n);
    });
    var other = doc.createElement('option'); other.value = 'Another country'; other.textContent = 'Another country'; country.appendChild(other);
    var zone = ''; try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* old browser */ }
    var langs = (win.navigator && (win.navigator.languages || [win.navigator.language])) || [];
    var setCc = function (cc) { var c = Phone.country(cc) || Phone.country('GB'); ccSel.value = c.cc; ccShow.textContent = c.cc + ' ' + c.dial; };
    setCc(saved.data && Phone.country(saved.data.cc) ? saved.data.cc : Phone.guess(langs, zone));

    // answers <-> form
    var val = function (name) { var el = form.elements[name]; return el && typeof el.value === 'string' ? el.value : ''; };
    var checked = function (name) { var x = form.querySelector('input[name=' + name + ']:checked'); return x ? x.value : ''; };
    function read() {
      var p = Phone.parse(tel.value, ccSel.value);
      var c = Phone.country(p.valid ? p.cc : ccSel.value); // a valid number may have moved country (+44 ..., a UK mobile)
      var ctype = checked('ctype') || 'company';
      return {
        ctype: ctype, name: trim(val('name')), email: trim(val('email')), cc: c.cc, dial: c.dial,
        phone: p.valid ? p.formatted : trim(tel.value), company: ctype === 'individual' ? '' : trim(val('company')),
        regCountry: val('regCountry'), services: [].map.call(form.querySelectorAll('input[name=services]:checked'), function (x) { return x.value; }),
        monthly: checked('monthly'), message: trim(val('message')).slice(0, 500),
      };
    }
    function fill(d) {
      if (!d) return;
      ['name', 'email', 'company', 'regCountry', 'message'].forEach(function (k) { if (typeof d[k] === 'string' && form.elements[k]) form.elements[k].value = d[k]; });
      if (typeof d.phone === 'string') tel.value = d.phone;
      var r = form.querySelector('input[name=ctype][value=' + (d.ctype === 'individual' ? 'individual' : 'company') + ']'); if (r) r.checked = true;
      form.querySelectorAll('input[name=services]').forEach(function (x) { x.checked = Array.isArray(d.services) && d.services.indexOf(x.value) > -1; });
      form.querySelectorAll('input[name=monthly]').forEach(function (x) { x.checked = x.value === d.monthly; });
    }
    // Local only: this never calls the server.
    function keep() { if (ready) store.set({ id: fl.id(), step: step, data: read() }); }
    fill(saved.data);
    /* 7 Dec 2026 hotfix: the inline guard in register.html saves step 1 to sessionStorage before this script loads (and
       recovers values an old native GET reload left in the address). Fill only what is still empty, so a saved record wins. */
    var early = win.DBRegisterGuard && typeof win.DBRegisterGuard.session === 'function' ? win.DBRegisterGuard.session() : null;
    if (early) {
      ['name', 'email'].forEach(function (k) { var el = form.elements[k]; if (el && !trim(el.value) && typeof early[k] === 'string') el.value = early[k]; });
      if (!trim(tel.value) && typeof early.phone === 'string') tel.value = early.phone;
      if (!checked('ctype') && (early.ctype === 'individual' || early.ctype === 'company')) { var er = form.querySelector('input[name=ctype][value=' + early.ctype + ']'); if (er) er.checked = true; }
      if (!(saved.data && saved.data.cc) && early.cc && Phone.country(early.cc)) setCc(early.cc);
    }

    /* 7 Dec 2026 hotfix: moved above applyType(). applyType() runs at start-up and calls showError('company', '') when
       Individual is already chosen (picked before this script loaded, or restored). inputOf was declared below it, so that
       threw "inputOf is not a function" and the form never started. */
    // inline errors and ticks
    var inputOf = function (field) { return field === 'phone' ? tel : form.elements[field]; };
    function showError(field, msg) {
      var input = inputOf(field), p = $('e-' + field);
      if (!p || !input) return;
      p.textContent = msg || ''; p.hidden = !msg;
      if (msg) { input.setAttribute('aria-invalid', 'true'); tick(field, false); } else input.removeAttribute('aria-invalid');
    }
    function tick(field, on) { var w = inputOf(field) && inputOf(field).parentNode; if (w && w.classList.contains('rg-in')) w.classList.toggle('is-ok', !!on); }

    // Company or individual
    function applyType() {
      var ind = checked('ctype') === 'individual';
      $('w-company').hidden = ind;
      $('f-company').required = !ind;
      $('l-email').textContent = ind ? 'Email' : 'Work email';
      $('l-country').textContent = ind ? 'Where you live' : 'Registered in';
      $('h-step2').textContent = ind ? 'Now what you need' : 'Now the business';
      if (ind) showError('company', '');
    }
    applyType();

    function retick() {
      var d = read(), e = validateContact(d);
      tick('name', !!d.name && !e.name); tick('email', !!d.email && !e.email); tick('phone', !!trim(tel.value) && !e.phone);
    }
    // Every new message is a problem (red) unless the caller marks it calm right after.
    function showBanner(html) { banner.classList.remove('calm'); banner.innerHTML = html; banner.hidden = !html; }
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var helpBanner = function (text) { showBanner(esc(text).replace('WhatsApp +44 7851 304190', '<a href="' + WA + '" target="_blank" rel="noopener">WhatsApp +44 7851 304190</a>')); banner.focus(); };
    var ORDER = ['name', 'email', 'phone', 'company'];
    function showAll(errs, lead) {
      ORDER.forEach(function (f) { showError(f, errs[f] || ''); });
      var bad = ORDER.filter(function (f) { return errs[f]; });
      if (!bad.length) { showBanner(''); return null; }
      showBanner((bad.length === 1 ? 'One thing to fix ' + lead + ':' : bad.length + ' things to fix ' + lead + ':') +
        '<ul>' + bad.map(function (f) { return '<li><button type="button" data-go="' + f + '">' + esc(errs[f]) + '</button></li>'; }).join('') + '</ul>');
      return bad[0];
    }
    var focusField = function (f) { var el = inputOf(f); if (el && el.focus) el.focus(); };
    banner.addEventListener('click', function (e) { var b = e.target.closest('[data-go]'); if (b) focusField(b.getAttribute('data-go')); });

    // phone: reads typed, pasted and autofilled numbers; "+44 ..." or "00 44 ..." moves the picker to that country, and so
    // does a clear UK or UAE mobile typed with another country picked (Phone.parse says switched)
    function phoneInput() {
      var v = tel.value, p = Phone.parse(v, ccSel.value);
      var atEnd = tel.selectionStart == null || tel.selectionStart >= v.length;
      if (p.intl) {
        if (!p.matched) return; // still typing the code
        setCc(p.cc);
        tel.value = p.formatted;
      } else if (atEnd && !p.junk) {
        if (p.valid && p.switched) setCc(p.cc);
        tel.value = (p.trunk ? '0' : '') + p.formatted; // keep a typed leading 0 visible until the field is left
      }
    }
    function phoneCheck() {
      var p = Phone.parse(tel.value, ccSel.value);
      if ((p.intl && p.matched) || (p.valid && p.switched)) setCc(p.cc);
      if (p.valid) tel.value = p.formatted; // an invalid number is left as typed, so it can be fixed
      if (!trim(tel.value)) showError('phone', touched.phone ? MSG.phoneEmpty : '');
      else showError('phone', p.valid ? '' : Phone.errorText(ccSel.value));
    }
    tel.addEventListener('input', function () { phoneInput(); if ($('e-phone').hidden === false && Phone.parse(tel.value, ccSel.value).valid) showError('phone', ''); });
    tel.addEventListener('change', phoneCheck); // autofill often fires change only
    tel.addEventListener('blur', function () { touched.phone = true; phoneCheck(); retick(); });
    ccSel.addEventListener('change', function () { setCc(ccSel.value); if (trim(tel.value)) phoneCheck(); retick(); keep(); });

    // other fields: check on blur, clear the error as soon as it is fixed
    ['name', 'email', 'company'].forEach(function (f) {
      var el = form.elements[f];
      // Tabbing past an empty field says nothing yet; Continue or Send reports it. A wrong answer is flagged on leaving the field.
      el.addEventListener('blur', function () { showError(f, trim(el.value) ? validate(read())[f] || '' : ''); retick(); });
      el.addEventListener('input', function () { if (!$('e-' + f).hidden && !validate(read())[f]) showError(f, ''); });
    });
    var count = $('c-message'), msg = form.elements.message;
    var recount = function () { count.textContent = msg.value.length + ' / 500'; };
    msg.addEventListener('input', recount); recount();

    // the note, folded away until asked for (open when one was already written)
    var noteBtn = $('note-btn'), note = $('w-note');
    function openNote(open, focus) { note.hidden = !open; noteBtn.hidden = open; noteBtn.setAttribute('aria-expanded', open ? 'true' : 'false'); if (open && focus) msg.focus(); }
    noteBtn.addEventListener('click', function () { openNote(true, true); });
    openNote(!!trim(msg.value), false);

    // how much a month: one choice, and pressing the chosen one again clears it (the question is optional)
    var lastMonthly = checked('monthly');
    form.querySelectorAll('input[name=monthly]').forEach(function (x) {
      x.addEventListener('click', function () { if (x.value === lastMonthly) { x.checked = false; lastMonthly = ''; keep(); } else lastMonthly = x.value; });
    });

    form.addEventListener('change', function (e) { if (e.target.name === 'ctype') applyType(); keep(); });
    form.addEventListener('input', function () { retick(); keep(); });

    // steps
    var PROG = { 1: ['Step 1 of 2', 'About 2 minutes'], 2: ['Step 2 of 2', 'About 1 minute'], done: ['Sent', 'A person reads it next'] };
    function enter(el) { el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); }
    function show(n, focus) {
      step = n;
      $('step1').hidden = n !== 1; $('step2').hidden = n !== 2;
      card.setAttribute('data-step', String(n));
      $('prog-step').textContent = PROG[n][0]; $('prog-time').textContent = PROG[n][1];
      if (focus) { showBanner(''); enter($('step' + n)); $('h-step' + n).focus(); }
      keep();
    }
    $('back').addEventListener('click', function () { show(1, true); });

    function wait(btn, on, label) {
      btn.disabled = on;
      btn.setAttribute('aria-busy', on ? 'true' : 'false');
      btn.firstChild.nodeValue = on ? label : btn.getAttribute('data-label');
    }
    next.setAttribute('data-label', next.firstChild.nodeValue);
    send.setAttribute('data-label', send.firstChild.nodeValue);

    // Continue: check step 1, save it as a partial lead (the API passes it to the CRM), then show step 2. If the save
    // fails, stay here. If it is saved but the CRM did not take it yet, go on anyway with a calm note: Send retries.
    function onContinue() {
      if (fl.busy()) return;
      touched.phone = true;
      phoneCheck();
      var d = read();
      var first = showAll(validateContact(d), 'before you continue');
      if (first) { focusField(first); return; }
      wait(next, true, 'Saving');
      fl.saveContact(d).then(function (o) {
        wait(next, false);
        if (o.kind === 'saved') {
          show(2, true);
          if (!o.forwarded) { showBanner(esc(LATER)); banner.classList.add('calm'); }
          return;
        }
        if (o.kind === 'fields') return fieldErrors(o.fields, 'before you continue', o.plain);
        helpBanner(o.kind === 'busy' ? BUSY : SAVE_HELP);
      }).catch(function () { wait(next, false); helpBanner(SAVE_HELP); });
    }

    function fieldErrors(fields, lead, plain) {
      var errs = {};
      fields.forEach(function (f) { if (ORDER.indexOf(f) > -1) errs[f] = plain ? MSG.plain : f === 'phone' ? Phone.errorText(ccSel.value) : MSG[f]; });
      if (!Object.keys(errs).length) { helpBanner(HELP); return; }
      if ((errs.name || errs.email || errs.phone) && step !== 1) show(1, false);
      var f1 = showAll(errs, lead);
      if (f1) focusField(f1);
    }

    function done(reference, d) {
      store.clear();
      form.hidden = true;
      card.setAttribute('data-step', 'done');
      $('prog-step').textContent = PROG.done[0]; $('prog-time').textContent = PROG.done[1];
      var first = trim(d.name).split(/\s+/)[0];
      // visitor text goes in as text, never as HTML
      $('done-h').textContent = 'Thanks, ' + first + '. We have your details.';
      $('done-for').textContent = d.ctype === 'individual' || !d.company ? 'We will prepare the pack for your application.' : 'We will prepare the pack for ' + d.company + '.';
      $('ref').textContent = reference;
      var ind = d.ctype === 'individual', uae = !ind && d.regCountry === 'United Arab Emirates';
      $('ready-company').hidden = ind; $('ready-individual').hidden = !ind;
      [].forEach.call(doc.querySelectorAll('#ready-company [data-uae]'), function (x) { x.hidden = !uae; });
      [].forEach.call(doc.querySelectorAll('#ready-company [data-not-uae]'), function (x) { x.hidden = uae; });
      var box = $('done'); box.hidden = false; enter(box);
      $('done-h').focus();
    }

    // Send: complete the same record and deliver it to the team.
    function onSend() {
      if (fl.busy()) return;
      if (trim(form.elements.website2.value)) return; // honeypot: a person never fills it
      touched.phone = true;
      phoneCheck();
      var d = read();
      var errs = validate(d);
      if (errs.name || errs.email || errs.phone) { show(1, false); var f0 = showAll(errs, 'before we can send this'); focusField(f0); return; }
      var first = showAll(errs, 'before we can send this');
      if (first) { focusField(first); return; }
      wait(send, true, 'Sending');
      fl.submit(d).then(function (o) {
        if (o.kind === 'sent') return done(o.reference, d);
        wait(send, false);
        if (o.kind === 'fields') return fieldErrors(o.fields, 'before we can send this', o.plain);
        helpBanner(o.kind === 'busy' ? BUSY : HELP);
      }).catch(function () { wait(send, false); helpBanner(HELP); });
    }

    // Enter in a field submits the form: it means Continue on step 1 and Send on step 2.
    form.addEventListener('submit', function (e) { e.preventDefault(); if (step === 1) onContinue(); else onSend(); });

    // a reload after Continue comes back to step 2 on the same record
    ready = true;
    retick();
    show(saved.step === 2 && fl.id() && !Object.keys(validateContact(read())).length ? 2 : 1, false);
    /* 7 Dec 2026 hotfix: tell the inline guard the form is ready (Continue label back from "Loading"); a Continue pressed
       before this script loaded was queued by the guard and runs now, once. */
    if (win.DBRegisterGuard && typeof win.DBRegisterGuard.ready === 'function') {
      var queued = typeof win.DBRegisterGuard.pending === 'function' && win.DBRegisterGuard.pending();
      win.DBRegisterGuard.ready();
      if (queued && step === 1) onContinue();
    }
  }

  return { validate: validate, validateContact: validateContact, contactOf: contactOf, outcome: outcome, contactOutcome: contactOutcome, flow: flow, start: start, KEY: KEY, LATER: LATER };
});

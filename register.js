// /register: the short enquiry form. Nothing goes to the server until the visitor presses Send.
// Answers are kept in localStorage on this device so a reload loses nothing, and cleared after a successful send.
// Phone rules live in register-phone.js (window.DBPhone), shared with the API.
(function (root, factory) {
  var api = factory(root.DBPhone || (typeof require === 'function' ? require('./register-phone.js') : null));
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document !== 'undefined') api.start(document, root);
})(typeof self !== 'undefined' ? self : this, function (Phone) {
  var KEY = 'db_register_v2';
  var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  var HELP = 'We could not send your details just now. Your answers are still here: try again, or email support@delta-bridge.io or message us on WhatsApp +44 7851 304 190.';
  var MSG = { name: 'Enter your full name', email: 'Enter a valid email address', company: 'Enter your company name', phoneEmpty: 'Enter your mobile number' };

  var trim = function (v) { return String(v == null ? '' : v).trim(); };

  // Field problems for a set of answers: { field: message }. Empty object when it can be sent.
  function validate(d) {
    var e = {};
    if (!trim(d.name)) e.name = MSG.name;
    if (!EMAIL_RE.test(trim(d.email))) e.email = MSG.email;
    if (d.ctype !== 'individual' && !trim(d.company)) e.company = MSG.company;
    if (!trim(d.phone)) e.phone = MSG.phoneEmpty;
    else if (!Phone.parse(d.phone, d.cc).valid) e.phone = Phone.errorText(d.cc);
    return e;
  }

  // What a /api/save answer means for the page.
  //   { kind: 'sent', reference }                 HTTP 200, status 'submitted' and the CRM took it (intake.ok true)
  //   { kind: 'fields', fields: [...] }           400 the API names fields to fix
  //   { kind: 'busy' }                            429
  //   { kind: 'gone' }                            404 for a stored id: start a fresh record
  //   { kind: 'failed' }                          anything else, including a stored-but-not-delivered 200
  function outcome(status, j) {
    j = j || {};
    if (status === 200 && j.status === 'submitted' && j.intake && j.intake.ok === true) return { kind: 'sent', reference: j.reference || '' };
    if (status === 400 && /^(company_and_email_required|email_required|phone_invalid)$/.test(j.error || '')) {
      var f = Array.isArray(j.fields) && j.fields.length ? j.fields : j.error === 'email_required' ? ['email'] : j.error === 'phone_invalid' ? ['phone'] : ['company', 'email'];
      return { kind: 'fields', fields: f };
    }
    if (status === 429) return { kind: 'busy' };
    if (status === 404 && j.error === 'not_found') return { kind: 'gone' };
    return { kind: 'failed' };
  }

  function start(doc, win) {
    var form = doc.getElementById('reg');
    if (!form || !Phone) return;
    var $ = function (id) { return doc.getElementById(id); };
    var ccSel = $('f-cc'), ccShow = $('cc-show'), tel = $('f-phone'), country = $('f-country'), banner = $('banner'), send = $('send');
    var store = { get: function () { try { return JSON.parse(win.localStorage.getItem(KEY) || 'null'); } catch (e) { return null; } },
      set: function (o) { try { win.localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* private mode: nothing kept */ } },
      clear: function () { try { win.localStorage.removeItem(KEY); } catch (e) { /* ignore */ } } };
    var saved = store.get() || {};
    var id = /^[a-f0-9]{32}$/.test(saved.id || '') ? saved.id : null;
    var touched = {};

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
    var val = function (name) { var el = form.elements[name]; return el ? el.value : ''; };
    function read() {
      var c = Phone.country(ccSel.value);
      var p = Phone.parse(tel.value, ccSel.value);
      var ctype = form.querySelector('input[name=ctype]:checked').value;
      return {
        ctype: ctype, name: trim(val('name')), email: trim(val('email')), cc: c.cc, dial: c.dial,
        phone: p.valid ? p.formatted : trim(tel.value), company: ctype === 'individual' ? '' : trim(val('company')),
        regCountry: val('regCountry'), services: [].map.call(form.querySelectorAll('input[name=services]:checked'), function (x) { return x.value; }),
        monthly: val('monthly'), message: trim(val('message')).slice(0, 500),
      };
    }
    function fill(d) {
      if (!d) return;
      ['name', 'email', 'company', 'regCountry', 'monthly', 'message'].forEach(function (k) { if (typeof d[k] === 'string' && form.elements[k]) form.elements[k].value = d[k]; });
      if (typeof d.phone === 'string') tel.value = d.phone;
      var r = form.querySelector('input[name=ctype][value=' + (d.ctype === 'individual' ? 'individual' : 'company') + ']'); if (r) r.checked = true;
      form.querySelectorAll('input[name=services]').forEach(function (x) { x.checked = Array.isArray(d.services) && d.services.indexOf(x.value) > -1; });
    }
    var keep = function () { store.set({ id: id, data: read() }); };
    fill(saved.data);

    // Company or individual
    function applyType() {
      var ind = form.querySelector('input[name=ctype]:checked').value === 'individual';
      $('w-company').hidden = ind;
      $('f-company').required = !ind;
      $('l-email').textContent = ind ? 'Email' : 'Work email';
      $('l-country').textContent = ind ? 'Country where you live' : 'Company registered in';
      if (ind) showError('company', '');
    }
    applyType();

    // inline errors
    function showError(field, msg) {
      var input = field === 'phone' ? tel : form.elements[field];
      var p = $('e-' + field);
      if (!p || !input) return;
      p.textContent = msg || ''; p.hidden = !msg;
      if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
    }
    function showBanner(html) { banner.innerHTML = html; banner.hidden = !html; }
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var ORDER = ['name', 'email', 'phone', 'company'];
    function showAll(errs) {
      ORDER.forEach(function (f) { showError(f, errs[f] || ''); });
      var bad = ORDER.filter(function (f) { return errs[f]; });
      if (!bad.length) { showBanner(''); return null; }
      showBanner((bad.length === 1 ? 'One thing to fix before we can send this:' : bad.length + ' things to fix before we can send this:') +
        '<ul>' + bad.map(function (f) { return '<li><button type="button" data-go="' + f + '">' + esc(errs[f]) + '</button></li>'; }).join('') + '</ul>');
      return bad[0];
    }
    var focusField = function (f) { var el = f === 'phone' ? tel : form.elements[f]; if (el && el.focus) el.focus(); };
    banner.addEventListener('click', function (e) { var b = e.target.closest('[data-go]'); if (b) focusField(b.getAttribute('data-go')); });

    // phone: reads typed, pasted and autofilled numbers; "+44 ..." or "00 44 ..." moves the picker to that country
    function phoneInput() {
      var v = tel.value, p = Phone.parse(v, ccSel.value);
      var atEnd = tel.selectionStart == null || tel.selectionStart >= v.length;
      if (p.intl) {
        if (!p.matched) return; // still typing the code
        setCc(p.cc);
        tel.value = p.formatted;
      } else if (atEnd && !p.junk) {
        tel.value = (p.trunk ? '0' : '') + p.formatted; // keep a typed leading 0 visible until the field is left
      }
    }
    function phoneCheck() {
      var p = Phone.parse(tel.value, ccSel.value);
      if (p.intl && p.matched) setCc(p.cc);
      if (p.national && !p.junk) tel.value = p.formatted;
      if (!trim(tel.value)) showError('phone', touched.phone ? MSG.phoneEmpty : '');
      else showError('phone', p.valid ? '' : Phone.errorText(ccSel.value));
    }
    tel.addEventListener('input', function () { phoneInput(); if ($('e-phone').hidden === false && Phone.parse(tel.value, ccSel.value).valid) showError('phone', ''); keep(); });
    tel.addEventListener('change', function () { phoneCheck(); keep(); }); // autofill often fires change only
    tel.addEventListener('blur', function () { touched.phone = true; phoneCheck(); keep(); });
    ccSel.addEventListener('change', function () { setCc(ccSel.value); if (trim(tel.value)) phoneCheck(); keep(); });

    // other fields: check on blur, clear the error as soon as it is fixed
    ['name', 'email', 'company'].forEach(function (f) {
      var el = form.elements[f];
      // Tabbing past an empty field says nothing yet; Send reports it. A wrong answer is flagged on leaving the field.
      el.addEventListener('blur', function () { showError(f, trim(el.value) ? validate(read())[f] || '' : ''); });
      el.addEventListener('input', function () { if (!$('e-' + f).hidden && !validate(read())[f]) showError(f, ''); });
    });
    var count = $('c-message'), msg = form.elements.message;
    var recount = function () { count.textContent = msg.value.length + ' / 500'; };
    msg.addEventListener('input', recount); recount();
    form.addEventListener('change', function (e) { if (e.target.name === 'ctype') applyType(); keep(); });
    form.addEventListener('input', keep);

    // send
    var sending = false;
    function busy(on) { sending = on; send.disabled = on; send.textContent = on ? 'Sending' : 'Send my details'; }
    function done(reference) {
      store.clear();
      form.hidden = true;
      $('ref').textContent = reference;
      var box = $('done'); box.hidden = false; box.focus();
    }
    function post(data, retried) {
      return win.fetch('/api/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(id ? { id: id, data: data, step: 0, submit: true } : { data: data, step: 0, submit: true }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j }; }); })
        .then(function (res) {
          if (res.j && /^[a-f0-9]{32}$/.test(res.j.id || '')) { id = res.j.id; keep(); }
          var o = outcome(res.status, res.j);
          if (o.kind === 'gone' && !retried) { id = null; keep(); return post(data, true); }
          return o;
        });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (sending) return;
      if (trim(form.elements.website2.value)) return; // honeypot: a person never fills it
      touched.phone = true;
      phoneCheck();
      var data = read();
      var first = showAll(validate(data));
      if (first) { focusField(first); return; }
      busy(true);
      post(data).then(function (o) {
        if (o.kind === 'sent') return done(o.reference);
        busy(false);
        if (o.kind === 'fields') {
          var errs = {};
          o.fields.forEach(function (f) { errs[f] = f === 'phone' ? Phone.errorText(ccSel.value) : MSG[f] || 'Check this answer'; });
          var f1 = showAll(errs);
          if (f1) focusField(f1);
          return;
        }
        showBanner(esc(o.kind === 'busy' ? 'Too many submissions, please try again shortly.' : HELP));
        banner.focus();
      }).catch(function () { busy(false); showBanner(esc(HELP)); banner.focus(); });
    });
  }

  return { validate: validate, outcome: outcome, start: start, KEY: KEY };
});

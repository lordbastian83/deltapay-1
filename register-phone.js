// Phone numbers for the /register form. One file used in two places: the browser loads it before register.js
// (window.DBPhone), and the Azure API requires it (azure/src/lib/phone.js) so the server checks numbers the same way.
// Plain ES5, no dependencies.
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DBPhone = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // [ISO code, country name, dial code, [min, max] national digits, grouping]
  var TABLE = [['AE','United Arab Emirates','+971',[9,9],[2,3,4]],['GB','United Kingdom','+44',[10,10],[4,6]],['SA','Saudi Arabia','+966',[9,9],[2,3,4]],['US','United States','+1',[10,10],[3,3,4]],
    ['QA','Qatar','+974',[8,8],[4,4]],['KW','Kuwait','+965',[8,8],[4,4]],['BH','Bahrain','+973',[8,8],[4,4]],['OM','Oman','+968',[8,8],[4,4]],
    ['DE','Germany','+49',[10,11],[3,4,4]],['FR','France','+33',[9,9],[1,2,2,2,2]],['ES','Spain','+34',[9,9],[3,3,3]],['IT','Italy','+39',[9,10],[3,3,4]],['NL','Netherlands','+31',[9,9],[2,3,4]],
    ['CH','Switzerland','+41',[9,9],[2,3,4]],['TR','Türkiye','+90',[10,10],[3,3,4]],['IN','India','+91',[10,10],[5,5]],['PK','Pakistan','+92',[10,10],[3,7]],['CN','China','+86',[11,11],[3,4,4]],
    ['HK','Hong Kong','+852',[8,8],[4,4]],['SG','Singapore','+65',[8,8],[4,4]],['EG','Egypt','+20',[10,10],[3,3,4]],['NG','Nigeria','+234',[10,10],[3,3,4]],['ZA','South Africa','+27',[9,9],[2,3,4]],
    ['KE','Kenya','+254',[9,9],[3,3,3]],['CA','Canada','+1',[10,10],[3,3,4]],['AU','Australia','+61',[9,9],[3,3,3]],['JP','Japan','+81',[10,10],[2,4,4]],['BR','Brazil','+55',[10,11],[2,5,4]],
    ['IE','Ireland','+353',[9,9],[2,3,4]],['PT','Portugal','+351',[9,9],[3,3,3]],['BE','Belgium','+32',[9,9],[3,2,2,2]],['SE','Sweden','+46',[9,9],[2,3,4]],['PL','Poland','+48',[9,9],[3,3,3]],
    ['GR','Greece','+30',[10,10],[3,3,4]],['CY','Cyprus','+357',[8,8],[4,4]],['MT','Malta','+356',[8,8],[4,4]],['JO','Jordan','+962',[9,9],[2,3,4]],['LB','Lebanon','+961',[7,8],[2,3,3]],
    ['MA','Morocco','+212',[9,9],[3,3,3]],['GH','Ghana','+233',[9,9],[2,3,4]],['MY','Malaysia','+60',[9,10],[2,4,4]],['TH','Thailand','+66',[9,9],[2,3,4]],['ID','Indonesia','+62',[9,11],[3,4,4]],
    ['PH','Philippines','+63',[10,10],[3,3,4]],['VN','Vietnam','+84',[9,9],[2,3,4]],['KR','South Korea','+82',[9,10],[2,4,4]],['MX','Mexico','+52',[10,10],[2,4,4]],['AR','Argentina','+54',[10,10],[2,4,4]]];
  var FIRST = ['GB', 'AE', 'US'];
  var SHORT = { GB: 'UK', AE: 'UAE', US: 'US' };
  var MIN_DIGITS = 7, MAX_DIGITS = 15;

  var COUNTRIES = TABLE.map(function (r) { return { cc: r[0], name: r[1], dial: r[2], min: r[3][0], max: r[3][1], groups: r[4] }; });
  var BY_CC = {};
  COUNTRIES.forEach(function (c) { BY_CC[c.cc] = c; });
  // UK, UAE and US first, then alphabetical by name.
  var ORDERED = FIRST.map(function (cc) { return BY_CC[cc]; }).concat(COUNTRIES.filter(function (c) { return FIRST.indexOf(c.cc) < 0; })
    .sort(function (a, b) { return a.name.localeCompare(b.name, 'en'); }));

  var digits = function (s) { return String(s == null ? '' : s).replace(/\D/g, ''); };
  var country = function (cc) { return BY_CC[String(cc || '').toUpperCase()] || null; };
  var label = function (c) { return c.name + ' ' + c.dial; };

  // The country for a dial code like "+1" or "44". +1 is shared: keep the caller's choice if it is US or Canada, else US.
  function byDial(dial, prefer) {
    var d = digits(dial);
    if (!d) return null;
    var p = country(prefer);
    if (p && digits(p.dial) === d) return p;
    var hits = ORDERED.filter(function (c) { return digits(c.dial) === d; });
    return hits[0] || null;
  }

  // Longest dial code at the start of an international digit string. Returns { c, rest } or null.
  function splitDial(all, prefer) {
    for (var n = 4; n >= 1; n--) {
      var c = byDial(all.slice(0, n), prefer);
      if (c && all.length > n) return { c: c, rest: all.slice(n) };
    }
    return null;
  }

  function group(nat, c) {
    var out = [], i = 0;
    (c ? c.groups : []).forEach(function (len) { if (i < nat.length) { out.push(nat.slice(i, i + len)); i += len; } });
    if (i < nat.length) out.push(nat.slice(i));
    return out.join(' ');
  }

  // Text as typed, pasted or autofilled -> plain ASCII a phone number can be read from. Never rejects anything:
  //   invisible and direction marks go; odd spaces become spaces; typographic dashes and minus signs become "-";
  //   fullwidth and Arabic-Indic digits, plus and brackets become ASCII; a leading "tel:" (links, autofill) goes.
  function clean(raw) {
    return String(raw == null ? '' : raw)
      .replace(/[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, '')
      .replace(/[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/g, ' ')
      .replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, '-')
      .replace(/[\uFF08\uFF09\uFF0B\uFF0E\uFF0F\uFF10-\uFF19]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0); })
      .replace(/[\u0660-\u0669]/g, function (ch) { return String(ch.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (ch) { return String(ch.charCodeAt(0) - 0x06F0); })
      .trim()
      .replace(/^tel:\s*(\/\/)?\s*/i, '')
      .trim();
  }

  // Forgiving guesses when the number does not fit the chosen country: a UK mobile (07... or 7..., the site's main
  // audience) or a UAE mobile (05x ...). Only used when the guess is a complete, valid number.
  var GUESS = [['GB', /^0?7\d{9}$/], ['AE', /^0?5[024568]\d{7}$/]];

  // national digits -> without trunk zeros: one always (07911 -> 7911), more only while still too long for c.
  // US and Canada (+1) have no trunk 0, so there a leading 0 stays and the number does not fit.
  function dropTrunk(nat, c) {
    var trunk = nat.charAt(0) === '0' && !(c && c.dial === '+1');
    if (trunk) nat = nat.slice(1);
    while (trunk && c && nat.length > c.max && nat.charAt(0) === '0') nat = nat.slice(1);
    return { nat: nat.slice(0, MAX_DIGITS), trunk: trunk };
  }
  var fits = function (nat, c) { return !!c && nat.length >= Math.max(MIN_DIGITS, c.min) && nat.length <= c.max; };

  // Reads whatever the visitor typed, pasted or had autofilled.
  //   raw: the input text. cc: the picker's current ISO code.
  // Returns { cc, dial, national (digits only), formatted, valid, junk, switched, intl, matched, trunk }.
  //   cc may change when the text carried an international prefix ("+44 ...", "0044 ...") or was clearly a UK or UAE
  //   mobile typed with another country picked; switched says so. matched is false while an international code is
  //   incomplete or unknown. trunk: a leading 0 was dropped.
  //   junk is true when, after clean(), the text still holds letters or other characters a phone number never has
  //   (allowed: digits, spaces, a leading +, brackets, dots, hyphens, slashes).
  function parse(raw, cc) {
    var s = clean(raw);
    var junk = /[^\d\s+().\-\/]/.test(s) || /.\+/.test(s.replace(/\s/g, ''));
    s = s.replace(/\(\s*0\s*\)/g, ' '); // "+44 (0)7911": the (0) is a trunk zero
    var picked = country(cc), c = picked, all = digits(s), switched = false, hit = null, d;
    var intl = /^\+/.test(s) || /^00/.test(all);
    if (intl) {
      var plus = /^\+/.test(s);
      var rest = plus ? all : all.slice(2);
      hit = splitDial(rest, cc);
      if (hit) d = dropTrunk(hit.rest, hit.c);
      // "+07911 123456" or "+7911 123456": a plus in front of a national number for the picked country.
      var asNat = plus && picked ? dropTrunk(all, picked) : null;
      if (hit && (fits(d.nat, hit.c) || !(asNat && fits(asNat.nat, picked)))) {
        switched = !picked || hit.c.cc !== picked.cc; c = hit.c;
      } else if (asNat && fits(asNat.nat, picked)) {
        d = asNat; intl = false; hit = null;
      } else {
        d = { nat: rest.slice(0, MAX_DIGITS), trunk: false }; // a code we do not list: leave the picker alone
      }
    } else {
      var nat = all;
      if (c) {
        // "44 7911 123456" typed without the plus: too long for the country, and it starts with its code.
        var dd = digits(c.dial);
        if (all.length > c.max && all.indexOf(dd) === 0 && all.length - dd.length >= c.min && all.length - dd.length <= c.max + 1) nat = all.slice(dd.length);
      }
      d = dropTrunk(nat, c);
      if (!fits(d.nat, c)) {
        for (var i = 0; i < GUESS.length; i++) {
          var g = country(GUESS[i][0]), gd = digits(g.dial);
          var gn = GUESS[i][1].test(all) ? all : all.indexOf(gd) === 0 && GUESS[i][1].test(all.slice(gd.length)) ? all.slice(gd.length) : null; // "44 7911 ..."
          if (g !== c && gn) { c = g; d = dropTrunk(gn, g); switched = true; break; }
        }
      }
    }
    var valid = !junk && fits(d.nat, c) && (!intl || !!hit);
    return { cc: c ? c.cc : null, dial: c ? c.dial : '', national: d.nat, formatted: group(d.nat, c), valid: valid, junk: junk, switched: switched,
      intl: intl, matched: intl ? !!hit : !!c, trunk: d.trunk };
  }

  // How to type a number for each country, shown in errors.
  var EXAMPLE = { GB: '07700 900123', AE: '050 123 4567', US: '415 555 0132' };
  var EXAMPLE_INTL = { GB: '+44 7700 900123', AE: '+971 50 123 4567' };

  // The error for a number that does not fit the picked country, saying how to fix it, e.g.
  // "This does not look like a UK mobile. Use 10 digits after +44, for example 07700 900123, or pick the right country
  //  and type the number with its code, for example +971 50 123 4567."
  function errorText(cc) {
    var c = country(cc);
    if (!c) return 'Pick your country, then type your mobile number with its code, for example +44 7700 900123.';
    var n = (c.min === c.max ? String(c.min) : c.min + ' to ' + c.max) + ' digits after ' + c.dial;
    var what = SHORT[c.cc] ? 'a ' + SHORT[c.cc] + ' mobile' : 'a mobile number for ' + c.name;
    var other = c.cc === 'GB' ? EXAMPLE_INTL.AE : EXAMPLE_INTL.GB;
    return 'This does not look like ' + what + '. Use ' + n + (EXAMPLE[c.cc] ? ', for example ' + EXAMPLE[c.cc] : '') +
      ', or pick the right country and type the number with its code, for example ' + other + '.';
  }

  // Server side: stored { cc, dial, phone } -> { ok, cc, dial, national, display: "+44 7911 123456" }.
  // The dial code is never doubled, and comes from the ISO code when it is missing.
  function normalise(cc, dial, phone) {
    var raw = String(phone == null ? '' : phone).trim();
    if (!raw) return { ok: false };
    var c = country(cc) || byDial(dial, cc);
    var p = parse(raw, c ? c.cc : null);
    if (!p.valid) return { ok: false };
    return { ok: true, cc: p.cc, dial: p.dial, national: p.national, display: p.dial + ' ' + p.formatted };
  }

  // The visitor's likely country, for the picker's default. Time zone first (it follows the device, not the
  // language pack), then the region in the browser's languages. United Kingdom when nothing matches the list.
  var ZONES = { 'Europe/London': 'GB', 'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA', 'Asia/Qatar': 'QA', 'Asia/Kuwait': 'KW', 'Asia/Bahrain': 'BH', 'Asia/Muscat': 'OM',
    'Europe/Berlin': 'DE', 'Europe/Paris': 'FR', 'Europe/Madrid': 'ES', 'Europe/Rome': 'IT', 'Europe/Amsterdam': 'NL', 'Europe/Zurich': 'CH', 'Europe/Istanbul': 'TR',
    'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Karachi': 'PK', 'Asia/Shanghai': 'CN', 'Asia/Hong_Kong': 'HK', 'Asia/Singapore': 'SG', 'Africa/Cairo': 'EG',
    'Africa/Lagos': 'NG', 'Africa/Johannesburg': 'ZA', 'Africa/Nairobi': 'KE', 'Asia/Tokyo': 'JP', 'Europe/Dublin': 'IE', 'Europe/Lisbon': 'PT', 'Europe/Brussels': 'BE',
    'Europe/Stockholm': 'SE', 'Europe/Warsaw': 'PL', 'Europe/Athens': 'GR', 'Asia/Nicosia': 'CY', 'Europe/Malta': 'MT', 'Asia/Amman': 'JO', 'Asia/Beirut': 'LB',
    'Africa/Casablanca': 'MA', 'Africa/Accra': 'GH', 'Asia/Kuala_Lumpur': 'MY', 'Asia/Bangkok': 'TH', 'Asia/Jakarta': 'ID', 'Asia/Manila': 'PH', 'Asia/Ho_Chi_Minh': 'VN',
    'Asia/Seoul': 'KR', 'America/Mexico_City': 'MX', 'America/Argentina/Buenos_Aires': 'AR', 'America/Sao_Paulo': 'BR', 'America/Toronto': 'CA', 'America/Vancouver': 'CA' };
  function guess(languages, zone) {
    var z = ZONES[zone];
    if (z) return z;
    if (/^America\/(New_York|Chicago|Denver|Los_Angeles|Phoenix|Anchorage)$/.test(zone || '')) return 'US';
    if (/^Australia\//.test(zone || '')) return 'AU';
    var langs = [].concat(languages || []);
    for (var i = 0; i < langs.length; i++) {
      var m = /^[a-z]{2,3}[-_]([A-Za-z]{2})\b/.exec(String(langs[i]));
      var cc = m && m[1].toUpperCase();
      if (cc === 'UK') cc = 'GB';
      if (cc && BY_CC[cc]) return cc;
    }
    return 'GB';
  }

  return { COUNTRIES: ORDERED, country: country, label: label, byDial: byDial, parse: parse, errorText: errorText, normalise: normalise, guess: guess, clean: clean, MIN_DIGITS: MIN_DIGITS };
});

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

  // Reads whatever the visitor typed, pasted or had autofilled.
  //   raw: the input text. cc: the picker's current ISO code.
  // Returns { cc, dial, national (digits only), formatted, valid, junk, switched, intl, matched, trunk }.
  //   cc may change when the text carried an international prefix ("+44 ...", "0044 ..."); switched says so, and
  //   matched is false while an international code is incomplete or unknown. trunk: a leading 0 was dropped.
  //   junk is true when the text holds letters or other characters a phone number never has.
  function parse(raw, cc) {
    var s = String(raw == null ? '' : raw).trim();
    var junk = /[^\d\s+().\-\/]/.test(s) || /.\+/.test(s.replace(/\s/g, ''));
    var c = country(cc), all = digits(s), nat = all, switched = false;
    var intl = /^\+/.test(s) || /^00/.test(all);
    if (intl) {
      if (!/^\+/.test(s)) all = all.slice(2);
      var hit = splitDial(all, cc);
      if (hit) { switched = !c || hit.c.cc !== c.cc; c = hit.c; nat = hit.rest; }
      else nat = all; // a code we do not list: leave the picker alone; the number will not validate
    } else if (c) {
      // "44 7911 123456" typed without the plus: too long for the country, and it starts with its code.
      var dd = digits(c.dial);
      if (all.length > c.max && all.indexOf(dd) === 0 && all.length - dd.length >= c.min && all.length - dd.length <= c.max + 1) nat = all.slice(dd.length);
    }
    var trunk = nat.charAt(0) === '0';
    if (trunk) nat = nat.slice(1); // one national trunk zero: 07911 -> 7911
    nat = nat.slice(0, MAX_DIGITS);
    var valid = !!c && !junk && nat.length >= Math.max(MIN_DIGITS, c.min) && nat.length <= c.max;
    if (intl && !hit) valid = false;
    return { cc: c ? c.cc : null, dial: c ? c.dial : '', national: nat, formatted: group(nat, c), valid: valid, junk: junk, switched: switched,
      intl: intl, matched: intl ? !!hit : !!c, trunk: trunk };
  }

  // "Enter a valid UK mobile number (10 digits after +44)", "Enter a valid mobile number for Germany (10 to 11 digits after +49)"
  function errorText(cc) {
    var c = country(cc);
    if (!c) return 'Pick your country code, then enter your mobile number.';
    var n = (c.min === c.max ? String(c.min) : c.min + ' to ' + c.max) + ' digits after ' + c.dial;
    return SHORT[c.cc] ? 'Enter a valid ' + SHORT[c.cc] + ' mobile number (' + n + ')' : 'Enter a valid mobile number for ' + c.name + ' (' + n + ')';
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

  return { COUNTRIES: ORDERED, country: country, label: label, byDial: byDial, parse: parse, errorText: errorText, normalise: normalise, guess: guess, MIN_DIGITS: MIN_DIGITS };
});

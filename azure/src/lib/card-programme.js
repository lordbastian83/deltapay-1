// The Delta card programme switch for the cards pages (/cards, /cards/how-it-works, /cards/faq, /cards/apply, /cards/portal).
//
// The committed HTML is the ORDERING state (Seb, 7 Dec 2026: cards are orderable now). Every card CTA is a real link to
// the Delta card sign-up on the CRM host, in the same tab:
//   <a class="btn accent" href="https://crm.delta-bridge.io/apply/start" data-crm="apply" data-off="call">Order a card</a>
// data-off says what the CTA becomes if ordering is switched off on this site:
//   data-off="call"  a "Book a call" link to the 15-minute discovery call (same classes, new tab)
//   data-off="hide"  removed (a secondary link, such as "Already have a card? Open the card portal")
// <p> and <h2> blocks only true while ordering is open carry data-when="on"; their closed-state twins carry
// data-when="off" and are committed hidden (for example "Talk to us about cards." on the closing bands).
//
// src/lib/static.js calls render(html, false) on each cards page at request time ONLY when the site app's
// CARD_PROGRAMME_ENABLED__DELTAPAY is false/0/off/no (any case). Unset or empty means open: the page is served as
// committed, so the PR can ship without an app-setting change. Any other value is treated as open too.
// The Vercel fallback serves the committed files as they are, so it is always open.
const FALSY = /^(false|0|off|no)$/i;
const CAL = 'https://calendly.com/delta-bridge/15-min-discovery-call';

function enabled(env = process.env) {
  const v = env && env.CARD_PROGRAMME_ENABLED__DELTAPAY;
  return !FALSY.test(String(v == null ? '' : v).trim());
}

const classOf = (attrs) => { const m = /\bclass="([^"]*)"/.exec(attrs); return m ? m[1].split(/\s+/).filter(Boolean).join(' ') : 'btn'; };

function render(html, on) {
  if (on) return html;
  return String(html)
    .replace(/<a ([^>]*\bdata-off="hide"[^>]*)>[\s\S]*?<\/a>/g, '')
    .replace(/<a ([^>]*\bdata-off="call"[^>]*)>[^<]*<\/a>/g, (m, a) => '<a class="' + classOf(a) + '" href="' + CAL + '" target="_blank" rel="noopener">Book a call</a>')
    .replace(/<(p|h2) [^>]*\bdata-when="on"[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/(<(?:p|h2) [^>]*\bdata-when="off")\s+hidden/g, '$1');
}

module.exports = { enabled, render, FALSY, CAL };

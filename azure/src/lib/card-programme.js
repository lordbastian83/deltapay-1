// The Delta card programme switch for the cards pages (/cards, /cards/fees, /cards/how-it-works, /cards/faq,
// /cards/apply, /cards/portal).
//
// The committed HTML is the programme-OFF state: every "Order your card" / "Open the card portal" CTA is a
// "Book a call" link to the 15-minute discovery call (<a class="btn ..." href="https://calendly.com/..." target="_blank"
// rel="noopener" data-href="..." data-cta="...">) that carries the real link in data-href and its label in data-cta.
// The "Already have a card? Open the card portal" side door is committed as a hidden, empty <span data-when="on">,
// and render() turns it into the original tlink. Paragraphs and closing-band headlines (<p>, <h2>) only true while the
// programme is open are committed with data-when="on" hidden; those only true while it is closed carry
// data-when="off" (for example "Talk to us about cards." on the closing bands).
//
// src/lib/static.js calls render() on each cards page at request time. When CARD_PROGRAMME_ENABLED__DELTAPAY is
// true/1/on/yes (any case) the data-cta elements become the original <a href> links, data-when="on" elements are shown and
// data-when="off" ones are dropped. Unset, empty or any other value: the page is served as committed (OFF).
// The Vercel fallback serves the committed files as they are, so it is always OFF.
const TRUTHY = /^(true|1|on|yes)$/i;

function enabled(env = process.env) {
  const v = env && env.CARD_PROGRAMME_ENABLED__DELTAPAY;
  return TRUTHY.test(String(v == null ? '' : v).trim());
}

const ARROW = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

const attrs = (s) => Object.fromEntries([...s.matchAll(/([a-z-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));

function render(html, on) {
  if (!on) return html;
  return String(html)
    .replace(/<(span|a) ([^>]*\bdata-cta="[^"]*"[^>]*)>[^<]*<\/\1>/g, (m, tag, a) => {
      const at = attrs(a);
      const cls = (at.class || '').split(/\s+/).filter(Boolean).join(' ');
      const crm = at['data-crm'] ? ' data-crm="' + at['data-crm'] + '"' : '';
      return '<a class="' + cls + '"' + crm + ' href="' + at['data-href'] + '">' + at['data-cta'] + (/\btlink\b/.test(cls) ? ' ' + ARROW : '') + '</a>';
    })
    .replace(/<(p|h2) [^>]*\bdata-when="off"[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/(<(?:p|h2) [^>]*\bdata-when="on")\s+hidden/g, '$1');
}

module.exports = { enabled, render, TRUTHY };

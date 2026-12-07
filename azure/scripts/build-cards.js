// Fills the generated parts of the cards pages from cards-config.js in the repo root:
//   every CRM link on the cards pages (elements with data-crm="apply|portal": the "Order a card" CTAs and the portal button).
// Card prices are not published on the site (Seb, 7 Dec 2026): the fee schedule lives in the CRM and is shown in the card portal.
// Run `npm run build-cards` after editing cards-config.js. The test suite runs render() and fails if a committed page differs.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const CONFIG = require(path.join(root, 'cards-config.js'));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const PAGES = ['cards.html', 'cards-how-it-works.html', 'cards-faq.html', 'cards-apply.html', 'cards-portal.html'];

function render(name, html) {
  const urls = { apply: CONFIG.APPLY_URL, portal: CONFIG.PORTAL_URL };
  // Each CRM link's href, wherever it sits in the tag. (azure/src/lib/card-programme.js swaps these for Book a call only
  // when the site's CARD_PROGRAMME_ENABLED__DELTAPAY is set to false.)
  return html.replace(/<a [^>]*\bdata-crm="(apply|portal)"[^>]*>/g, (tag, which) => tag.replace(/\shref="[^"]*"/, ' href="' + esc(urls[which]) + '"'));
}

function main(check) {
  let stale = 0;
  for (const f of PAGES) {
    const p = path.join(root, f);
    const cur = fs.readFileSync(p, 'utf8');
    const next = render(f, cur);
    if (next !== cur) { stale++; if (!check) fs.writeFileSync(p, next); }
  }
  console.log(check ? (stale ? stale + ' cards page(s) out of step with cards-config.js' : 'cards pages up to date') : 'cards pages written (' + stale + ' changed)');
  return stale;
}

if (require.main === module) { const check = process.argv.includes('--check'); const n = main(check); process.exit(check && n ? 1 : 0); }
module.exports = { render, PAGES, root };

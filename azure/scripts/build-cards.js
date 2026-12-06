// Fills the generated parts of the cards pages from the two data files in the repo root:
//   cards-config.js     -> the CRM buttons on /cards/apply and /cards/portal (elements with data-crm="apply|portal")
//   cards-fees-data.js  -> the fee tables, the figures on /cards, the blocked list and the date
// Run `npm run build-cards` after editing either file. The test suite runs render() and fails if a committed page differs.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const CONFIG = require(path.join(root, 'cards-config.js'));
const FEES = require(path.join(root, 'cards-fees-data.js'));

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const PAGES = ['cards.html', 'cards-fees.html', 'cards-apply.html', 'cards-portal.html'];

function rowValue(groupId, label) {
  const g = FEES.groups.find((x) => x.id === groupId);
  const r = g && g.rows.find((x) => x.label === label);
  if (!r) throw new Error('cards-fees-data.js: no row "' + label + '" in group ' + groupId);
  return r.value;
}

const blocks = {
  figures: () => FEES.headline.map((h) => `<div><b>${esc(rowValue(h.from, h.row))}</b><span class="l">${esc(h.label)}</span><span class="n">${esc(h.note)}</span></div>`).join('\n'),
  blocked: () => FEES.blocked.map((b) => `<li>${esc(b)}</li>`).join('\n'),
  fees: () => FEES.groups.map((g) =>
    `<div class="fgroup"><div><h2>${esc(g.title)}</h2>${g.note ? `<p class="gnote">${esc(g.note)}</p>` : ''}</div><dl>\n` +
    g.rows.map((r) => `<div class="r"><dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join('\n') + '\n</dl></div>').join('\n'),
  updated: () => esc(FEES.updated),
  floor: () => esc(FEES.percentFloor),
};

function render(name, html) {
  let out = html;
  for (const [k, fn] of Object.entries(blocks)) {
    const re = new RegExp("(<!--cards:" + k + "-->)[^]*?(<!--/cards:" + k + "-->)", "g");
    out = out.replace(re, (m, a, b) => (k === 'updated' || k === 'floor') ? a + fn() + b : a + '\n' + fn() + '\n' + b);
  }
  const urls = { apply: CONFIG.APPLY_URL, portal: CONFIG.PORTAL_URL };
  out = out.replace(/(<a [^>]*data-crm="(apply|portal)"[^>]*\shref=")[^"]*(")/g, (m, a, which, z) => a + esc(urls[which]) + z);
  // While the card programme is off the CRM buttons are "Coming soon" spans that keep their link in data-href
  // (azure/src/lib/card-programme.js turns them back into links at request time when the flag is on).
  out = out.replace(/(<span [^>]*data-crm="(apply|portal)"[^>]*data-href=")[^"]*(")/g, (m, a, which, z) => a + esc(urls[which]) + z);
  return out;
}

function main(check) {
  let stale = 0;
  for (const f of PAGES) {
    const p = path.join(root, f);
    const cur = fs.readFileSync(p, 'utf8');
    const next = render(f, cur);
    if (next !== cur) { stale++; if (!check) fs.writeFileSync(p, next); }
  }
  console.log(check ? (stale ? stale + ' cards page(s) out of step with the data files' : 'cards pages up to date') : 'cards pages written (' + stale + ' changed)');
  return stale;
}

if (require.main === module) { const check = process.argv.includes('--check'); const n = main(check); process.exit(check && n ? 1 : 0); }
module.exports = { render, PAGES, root };

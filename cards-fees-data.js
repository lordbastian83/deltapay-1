// Delta Bridge card fees, client prices in US dollars. The ONE place the numbers live.
// cards-fees.html and the figures on /cards are generated from this file: after editing, run
// `npm run build-cards` in azure/. `npm test` fails if the pages are out of step.
// Figures mirror the standard client prices of the card fee schedule in the CRM (crm/docs/card-fees.md, 5 Dec 2026).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DELTA_CARD_FEES = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return {
    currency: 'USD',
    updated: '6 December 2026',
    // Percentage lines on spending have a floor, shown once under the table.
    percentFloor: '$0.05',
    groups: [
      {
        id: 'get', title: 'Getting a card',
        note: 'One fee when the card is created. No monthly or yearly card fee.',
        rows: [
          { label: 'Virtual card', value: '$3' },
          { label: 'Physical card, UK delivery included', value: '$100' },
          { label: 'Monthly card fee', value: 'None' },
        ],
      },
      {
        id: 'load', title: 'Adding funds',
        note: 'You add stablecoins to your own deposit address. The load fee depends on the size of each single load.',
        rows: [
          { label: 'Minimum load', value: '$200' },
          { label: 'Each load from $200 to $9,999', value: '2.5%' },
          { label: 'Each load from $10,000 to $49,999', value: '2%' },
          { label: 'Each load of $50,000 and above', value: '1.5%' },
          { label: 'Network fee, each USDT deposit on TRON (TRC20)', value: '$3.10' },
          { label: 'Network fee, each stablecoin deposit on Ethereum (ERC20)', value: '$1' },
        ],
      },
      {
        id: 'virtual', title: 'Spending with a virtual card',
        rows: [
          { label: 'Apple Pay or Google Pay payment', value: '0.12%' },
          { label: 'International payment', value: '1.2%' },
          { label: 'Each payment under $30', value: '$0.36' },
        ],
      },
      {
        id: 'physical', title: 'Spending with a physical card',
        rows: [
          { label: 'Google Pay payment', value: '0.48%' },
          { label: 'International payment', value: '1.8%' },
          { label: 'Each payment', value: '$0.36' },
          { label: 'ATM withdrawal', value: '2.4%' },
        ],
      },
      {
        id: 'other', title: 'Other',
        rows: [
          { label: 'Payment in a currency other than US dollars', value: '0.2%' },
          { label: 'Declined payment', value: '$0.60' },
          { label: 'Reversed payment', value: '$1.20' },
          { label: 'Disputed payment', value: '$54' },
        ],
      },
    ],
    // Where the card cannot be used.
    blocked: ['Food delivery', 'Money transfer and digital-currency sites', 'Gift cards', 'Petrol stations', 'Dating and adult sites', 'Gambling'],
    // The three figures quoted on the /cards landing page, by label in the rows above.
    headline: [
      { label: 'Virtual card', from: 'get', row: 'Virtual card', note: 'one fee, when it is created' },
      { label: 'Physical card', from: 'get', row: 'Physical card, UK delivery included', note: 'UK delivery included' },
      { label: 'Adding funds', from: 'load', row: 'Each load from $200 to $9,999', note: 'per load, down to 1.5% on larger loads' },
    ],
  };
});

// Delta Bridge cards: where the "Order your card" and "Open the card portal" buttons send people.
// This is the ONE place to change them. After editing, run `npm run build-cards` in azure/ (it rewrites the
// buttons in cards-apply.html, cards-portal.html and cards.html); `npm test` fails if the pages are out of step.
//
// The card application and the card portal are not proxied and share no session with this site:
// the buttons are plain links to the CRM on its own host.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DELTA_CARDS = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var CRM_ORIGIN = 'https://crm.delta-bridge.io';
  return {
    CRM_ORIGIN: CRM_ORIGIN,
    // The public card sign-up entry and the client card portal, on the CRM host.
    APPLY_URL: CRM_ORIGIN + '/apply/start',
    PORTAL_URL: CRM_ORIGIN + '/card-portal',
    SUPPORT_EMAIL: 'support@delta-bridge.io',
  };
});

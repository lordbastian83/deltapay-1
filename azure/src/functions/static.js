// Static site on the same hostname: /, /platform, /team, /contact, /register, /registrations (admin.html; /admin is reserved by the Functions host), /cards, /cards/fees, /cards/apply, /cards/portal and the css/js/assets.
// Less specific than the api/* routes, so those always win.
const { app } = require('@azure/functions');
const { wrap } = require('../lib/adapter');
const { serve } = require('../lib/static');

app.http('site', {
  route: '{*rest}', methods: ['GET', 'HEAD'], authLevel: 'anonymous',
  handler: wrap(async (req) => serve(req.params.rest, req.method)),
});

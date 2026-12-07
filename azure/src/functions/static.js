// Static site on the same hostname: /, /platform, /contact, /register, /terms, /privacy, /registrations (admin.html; /admin is reserved by the Functions host), /cards, /cards/how-it-works, /cards/faq, /cards/apply, /cards/portal and the css/js/assets (/team and /cards/fees 308).
// Less specific than the api/* routes, so those always win. Requests for www.delta-bridge.io get a 301 to the bare domain (see lib/static.js).
const { app } = require('@azure/functions');
const { wrap } = require('../lib/adapter');
const { serve } = require('../lib/static');

app.http('site', {
  route: '{*rest}', methods: ['GET', 'HEAD'], authLevel: 'anonymous',
  handler: wrap(async (req) => serve(req.params.rest, req.method, undefined, { host: req.headers.host, url: req.url })),
});

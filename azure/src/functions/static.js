// Static site on the same hostname: /, /platform, /team, /contact, /terms, /privacy, /registrations (admin.html; /admin is reserved by the Functions host) and the css/js/assets.
// /register is retired and redirects (302) to the onboarding start page set in site.js.
// Less specific than the api/* routes, so those always win. Requests for www.delta-bridge.io get a 301 to the bare domain (see lib/static.js).
const { app } = require('@azure/functions');
const { wrap } = require('../lib/adapter');
const { serve } = require('../lib/static');

app.http('site', {
  route: '{*rest}', methods: ['GET', 'HEAD'], authLevel: 'anonymous',
  handler: wrap(async (req) => serve(req.params.rest, req.method, undefined, { host: req.headers.host, url: req.url })),
});

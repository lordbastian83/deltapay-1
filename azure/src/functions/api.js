// Same routes as the Vercel api/ folder: POST /api/save, /api/load, /api/upload, /api/admin, plus /api/intake.
const { app } = require('@azure/functions');
const { wrap } = require('../lib/adapter');
const H = require('../lib/handlers');

const methods = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']; // non-POST answers 405 {error:'method'}, as on Vercel
for (const [name, fn] of Object.entries({ save: H.save, load: H.load, upload: H.upload, admin: H.admin, intake: H.intake })) {
  app.http('api-' + name, { route: 'api/' + name, methods, authLevel: 'anonymous', handler: wrap(fn) });
}

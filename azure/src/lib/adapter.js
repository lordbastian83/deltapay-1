// Glue between the Azure Functions v4 HTTP types and the plain handlers in handlers.js / static.js.
const { createStorage } = require('./storage');

let storage;
const deps = () => ({ storage: storage || (storage = createStorage(process.env)), env: process.env, fetch });

function wrap(handler) {
  return async (request, context) => {
    const req = {
      method: request.method,
      url: request.url,
      params: request.params || {},
      headers: Object.fromEntries(request.headers.entries()), // lower-case keys
      body: request.method === 'GET' || request.method === 'HEAD' ? Buffer.alloc(0) : Buffer.from(await request.arrayBuffer()),
    };
    const r = await handler(req, deps());
    const headers = Object.assign({}, r.headers);
    if (r.json !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Cache-Control'] = 'no-store';
      headers['X-Content-Type-Options'] = 'nosniff'; // stored answers come back as JSON only, never sniffed as a page
      return { status: r.status, headers, body: JSON.stringify(r.json) };
    }
    return { status: r.status, headers, body: r.buffer };
  };
}

module.exports = { wrap, deps };

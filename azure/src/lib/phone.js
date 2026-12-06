// The phone rules the /register page uses (register-phone.js at the repo root), loaded here so the API checks
// numbers exactly as the browser does. From a checkout: the repo root. Deployed (only azure/ is shipped):
// azure/public/register-phone.js, copied there by npm run prepare-static.
const fs = require('fs');
const path = require('path');

const CANDIDATES = [
  path.resolve(__dirname, '..', '..', '..', 'register-phone.js'),
  path.resolve(__dirname, '..', '..', 'public', 'register-phone.js'),
];
const file = CANDIDATES.find((f) => fs.existsSync(f));
if (!file) throw new Error('register-phone.js not found (run npm run prepare-static)');

module.exports = require(file);

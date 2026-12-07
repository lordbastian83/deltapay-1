# Delta Bridge website

Static site (no build step) plus a small registration backend, deployed on Vercel.

## Pages
- `/` `/platform` `/contact` — marketing site (the old `/team` page is retired and 308s to `/`)
- `/terms` `/privacy` — stub pages until the final copy is supplied
- `/register` — the short enquiry form (name, email, mobile, company, country, needs, volume, a message). It feeds the
  CRM through `/api/save` with `submit: true` (on Azure, see AZURE.md). Every "Open an account / Get started / Get a
  quote" link carries `data-start` and links here. The full onboarding requirements (licence, addresses, owners, source
  of funds, documents) are never asked for on the website: the CRM sends a secure onboarding-pack link afterwards.
  `START_URL` in `site.js` is that pack's entry, kept for later and not used by the site.
  Phone rules (country codes, lengths, parsing of +44 / 0044 numbers) are in `register-phone.js`, shared with the API.
- `/registrations` (on Azure; `/admin` on Vercel) — team view of earlier registrations (needs the admin key)
- Contact: one route, "Speak to us" — WhatsApp +44 7851 304190, support@delta-bridge.io, +44 20 4578 6203.

## One-time setup in Vercel (needed before registrations are stored)
1. Project → **Storage** → **Create** → **Blob**. Choose **Private** access. Connect it to this project (all environments).
   This adds `BLOB_READ_WRITE_TOKEN` for you.
2. Project → **Settings** → **Environment Variables** → add `ADMIN_KEY` with a long random value (12+ characters).
   This is the password for `/admin`. Keep it out of chat and email.
3. **Redeploy** so the functions pick both up.

Until step 1 is done the form still works in the browser but shows "Saved on this device", and sending an application
shows an error rather than pretending it went through.

## How it works
- `api/save.js` creates or updates a registration. The `/register` page calls it only at Continue (contact details,
  a partial lead) and Send (everything, same record); answers are kept on the device in between. The Vercel version
  stores the record but does not forward it to the CRM; the Azure version (`azure/`) forwards the partial lead at
  Continue and completes the same CRM lead at Send, and the page only shows "sent" when the CRM accepted it.
- `api/load.js` returns a stored draft by id (no longer used by the website).
- `api/upload.js` stores documents (PDF, JPG, PNG, up to 4 MB each).
- `api/admin.js` lists registrations and serves documents to the team.
- Everything is kept in the private Blob store: `registrations/<id>.json` and `docs/<id>/…`.

## Before pointing a real domain at this
- Remove `<meta name="robots" content="noindex, nofollow">` from the pages when you want search engines in.
- Replace the stand-in portraits (home page avatar strip) and photos.
- Replace the sample EUR and GBP rates in `site.js` with a live feed.
- Replace the `/terms` and `/privacy` stub copy.
- Have the compliance and footer wording checked.

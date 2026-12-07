# Delta Bridge on Azure UK (preview, not live)

A parallel Azure Functions project in `azure/`. The Vercel setup (`api/`, `vercel.json`, README) is unchanged and still
the live site. Nothing here deploys by itself.

## Layout
- `azure/` Azure Functions, programming model v4 (`@azure/functions`), Functions runtime v4. The Function App runs Node 22; the code and tests also work on Node 20. One Function App serves everything on one hostname.
  - `POST /api/save`, `/api/load`, `/api/upload`, `/api/admin`: same routes, JSON and error shapes as `api/*.js`, so the existing
    browser code (`admin.js`) works unchanged. The `/register` enquiry form (`register.js`) posts to `/api/save` once, on Send.
  - `POST /api/intake`: server-side CRM intake proxy (see below).
  - Static site at `/`, `/platform`, `/contact`, `/register`, `/terms`, `/privacy`, `/registrations`, `/cards`, `/cards/how-it-works`, `/cards/faq`, `/cards/apply`, `/cards/portal` plus css, js and `assets/`. The cards pages are flat files (`cards*.html`); the CRM links live in `cards-config.js` (edit, then `npm run build-cards` in `azure/`). Card prices are not published on the site: `/cards/fees` 308s to `/cards`; the fees are in the card agreement and the card portal. The card CTAs are "Order a card" links to `https://crm.delta-bridge.io/apply/start`; setting `CARD_PROGRAMME_ENABLED__DELTAPAY=false` on this app turns them into Book a call (unset = ordering open).
    Clean URLs as in `vercel.json` (`/register.html`, `/platform.html` and trailing slashes 308 to the clean URL; the retired `/team` 308s to `/`). `/api/*` is reserved for the functions.
  - `register-phone.js` (repo root, copied to `azure/public`) holds the phone rules; the API loads the same file
    (`src/lib/phone.js`), so the browser and the server agree on what a valid number is.
- Storage is Azure Blob Storage with the same paths as before: `registrations/<id>.json` and `docs/<id>/<kind>.<ext>`.
- `azure/scripts/prepare-static.js` copies the pages and assets into `azure/public` (git-ignored) at deploy time. No content changes.

## Hosting
The site runs on `app-deltabridge-www-uk` (Linux Function App, Node 22, Functions v4, UK South) in resource group
`deltabridge-www-rg`, on a dedicated Linux **B1 App Service plan**, `asp-deltabridge-www-uk-b1`. Default host:
`app-deltabridge-www-uk.azurewebsites.net`.

It does not use Flex Consumption (the earlier `func-deltabridge-www-uk`). Reason: a custom domain on the bare
`delta-bridge.io` needs an A record plus a managed certificate, and Flex Consumption cannot do that. A B1 App Service plan can,
and the managed certificate for the apex domain is free.

## App setting names (set on the Function App; values are never in this repo)
| Name | Needed | Notes |
|---|---|---|
| `ADMIN_KEY` | yes | 12+ characters; password for the team page (`/registrations` on Azure). Same behaviour as Vercel |
| `DELTAPAY_INTAKE_KEY` | yes, for CRM forwarding | 32+ characters, same value as the CRM's. Server side only; never sent to the browser |
| `DELTA_CRM_INTAKE_URL` | no | defaults to `https://crm.delta-bridge.io/api/onboard/dp/intake` |
| `AZURE_STORAGE_CONNECTION_STRING` | one of these three | connection string for the data account |
| `AzureWebJobsStorage` | (the Function App's own setting) | used for data too if it holds a connection string and the one above is unset |
| `AZURE_STORAGE_ACCOUNT_NAME` | | with managed identity (`DefaultAzureCredential`); the identity needs Storage Blob Data Contributor |
| `AZURE_STORAGE_CONTAINER` | no | defaults to `deltabridge-www` (created on first use if the identity may) |

## CRM intake
Follows the intake contract (key as `x-delta-intake-key` only, `x-delta-client-ip` from the first hop of `x-forwarded-for`).
- On `POST /api/save` with `submit: true` the answers are checked first: a valid email, a company name (for
  `ctype: "individual"` it may be empty and the person's name is sent as the company, as the CRM's start form allows),
  and a mobile number of the right length for its country. If anything is missing the answer is
  `400 {"error": "company_and_email_required" | "email_required" | "phone_invalid", "fields": [...], "status": "draft"}`,
  the CRM is not called and the record (if one exists) stays a draft.
- A valid submit is stored first, then forwarded. The CRM gets the phone as `"<dial> <national digits grouped>"`
  (e.g. `+44 7911 123456`) and the visitor's message in the notes, as one plain line above the WebsiteLeads id line.
- If the CRM call fails the registration is still stored with `intake.ok: false`, and the save answers with the
  failure status (`502`, `503`, `429`, `400`), body `{ ok: false, id, reference, status: "submitted", intake: { ok, status, error } }`
  (no secrets), so the page shows the problem. Sending `submit: true` again on that record re-delivers it; only a record
  the CRM accepted answers `409 already_submitted`.
- `/register`'s Continue (`POST /api/save` with `partial: true`, step 1 contact details only) stores the record as a
  partial draft, then forwards it at once as a contact-only lead: `{ ctype, name, email, phone, notes, partial: true,
  website2 }` (plus `company` only if the visitor typed one; none is invented). The notes are the reference and the
  `WebsiteLeads id: registrations/<id>` line. The outcome is kept as `partialIntake` on the record, and the answer is
  `200 { ok, id, reference, status: "draft", partial: true, intake: { ok, status, error? } }` even if the CRM failed:
  the contact is stored, the page moves on to step 2 with a note, and Send delivers it again.
- The CRM upserts on the WebsiteLeads id (vault-money-crm companion PR): Send forwards the full answers (no `partial`)
  with the same id line, so it completes the same DP-LD lead. A repeat id answers `200 { ok: true, updated: true }`
  (or `duplicate: true` on the old insert-only door); both are recorded and count as delivered.
- `POST /api/intake {"id": "<32-hex>"}` retries or sends a stored registration. Retries carry the same
  `WebsiteLeads id: registrations/<id>` line, which the CRM upserts on, so they update the same CRM lead.
- A dry run needs the request header `X-Vault-Dry-Run` and `Authorization: Bearer <ADMIN_KEY>`; the CRM is then sent
  `X-Vault-Dry-Run: 1`, answers `200 {ok:true, dryRun:true}` and creates no lead, and the registration is not marked as
  delivered. Without the admin key the header is ignored and never passed on to the CRM.
- Every answer is stored and forwarded as plain text (`azure/src/lib/input-clean.js`, also used by the Vercel `api/`):
  tags, control, bidi and zero-width characters are removed, only the form's own fields and choices are kept, and every
  notes line is one line. A name or company name with markup, a link, `<` or `>` is refused with
  `400 {"error": "plain_text_required", "fields": [...], "message": "..."}` and nothing is stored.
- If `DELTAPAY_INTAKE_KEY` is missing or under 32 characters the CRM is not called and the answer is `503 {"error":"intake_not_configured"}`.

## Dry run, once it is deployed (needs Seb's yes first)
Create a draft with `POST /api/save` (`{"data":{"email":"...","company":"..."}}`), then
`POST /api/intake {"id":"<id>"}` with headers `X-Vault-Dry-Run: 1` and `Authorization: Bearer <ADMIN_KEY>`. Expect `200 {"ok":true,"dryRun":true}`.

## Tests
`cd azure && npm ci && npm test` (mocked CRM and in-memory storage; no network, no Azure). CI runs this on every pull request.

## Deploy
Manual only: Actions, "Deploy to Azure UK (manual)" (`workflow_dispatch`). It needs OIDC secrets
(`AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`) or the fallback `AZURE_FUNCTIONAPP_PUBLISH_PROFILE`, and an
existing Function App (`app-deltabridge-www-uk` in `deltabridge-www-rg`, on plan `asp-deltabridge-www-uk-b1`). Creating those resources, setting the app settings
and secrets, and running the workflow are separate steps that each need Seb's approval.

## To check on the first preview
- That `/` and `/registrations` reach the static handler.
- **Team page path:** on Azure the team registrations page (`admin.html`) lives at `/registrations`, because the Functions host reserves the `/admin` prefix for its own management API and never routes it to the app. `/admin` and `/admin.html` redirect to `/registrations`. The page still calls `POST /api/admin`, which is not reserved. At cutover, tell the team that what was `/admin` on delta-bridge.io is now `/registrations`.
- Google Fonts are loaded from fonts.googleapis.com / fonts.gstatic.com; allow them if a CSP is added.

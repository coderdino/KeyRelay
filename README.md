# KeyRelay

One key for all your secrets — and every secret you share destroys itself.

KeyRelay is a personal secrets vault backed by SQLite. Store a secret once, fetch it with one master key from your server-side apps, or give a collaborator a one-time link without creating an account for them.

## Run locally

Use Node.js 20.19+ (see `.nvmrc`).

```sh
npm install
npm run build
npm start
```

Open <http://localhost:3000>. Create your free vault, copy your master key when it is first displayed, and use **Add secret**. Run `npm run dev` instead for Vite development on the same port. Local runs generate a persistent development key alongside the database and print a warning. Don’t use the local setup for real credentials on a shared host.

To run behind HTTPS, set `NODE_ENV=production` and a persistent `KEYRELAY_ENCRYPTION_KEY` (generate it with `openssl rand -hex 32`). Keep the key separate from database backups. If you lose the key, you can’t decrypt existing values. See `.env.example` for settings. Set `KEYRELAY_TRUST_PROXY` to the exact number of trusted proxy hops only when those proxies control the forwarding headers.

## Deploy (public)

This Docker image runs KeyRelay behind the host’s HTTPS proxy. Use **one replica** with a persistent volume mounted at `/data`; SQLite is not shared across machines. In your provider’s secret settings, set `KEYRELAY_ENCRYPTION_KEY` to a stable 64-character hex key. Use a new key for an empty vault, or use the existing key if migrating an existing database. The image defaults to `KEYRELAY_DB_PATH=/data/keyrelay.sqlite`, `PORT=3000`, and `KEYRELAY_TRUST_PROXY=1` for a single trusted proxy hop.

- **Fly.io:** An owner with a Fly organization and billing can create the app with `fly apps create keyrelay` (change `app` in `fly.toml` if the name is taken), then create its volume with `fly volumes create keyrelay_data --app keyrelay --region iad --size 1`. Set the key as a Fly secret before the first `fly deploy --ha=false`. Keep the service at one Machine in the volume’s region. The configuration keeps it awake and serves it over HTTPS at `https://<app>.fly.dev`.
- **Railway:** Connect the repo in an owner-managed project, use the Dockerfile and its default start command, attach a volume at `/data`, and add the same environment variables in the service’s settings. Keep one replica, leave serverless sleeping disabled, set the health check to `/`, and generate a public domain after approval.

For migration, create a consistent SQLite backup using SQLite’s backup API rather than copying a live database file. Restore it at the configured path before starting the container, ensure restored files are writable by UID 1000, and supply the original encryption key via the host’s secret store. Keep backups and the key separate. Existing share links use the old origin; send them again with the new HTTPS origin if needed.

## Unified REST API

Create a vault, save the master key when it’s shown, and add a secret (the examples use `STRIPE_KEY`; replace it with your exact, case-sensitive name). Set `KEYRELAY_URL` to your KeyRelay origin, such as `http://localhost:3000`, without a trailing slash. Set `KEYRELAY_KEY` to the same master key in each trusted server or deploy environment. Treat it like a password: don’t put it in frontend code, URLs, or committed files.

| Request | Response |
| --- | --- |
| `GET /api/v1/secrets` | `{"secrets":[{"name":"STRIPE_KEY","value":"…"}]}` |
| `GET /api/v1/secrets/:name` | `{"name":"STRIPE_KEY","value":"…"}` |
| `GET /api/v1/export.env` | Dotenv text (use JSON instead if a value cannot round-trip safely) |

Each endpoint expects `Authorization: Bearer <master key>`. Responses aren’t cacheable. Errors have a JSON `{"error":"…"}` body:

- `401`: Check that `KEYRELAY_KEY` is set to your current master key and that you’re sending the Bearer header.
- `404`: Check the secret name (including case) against the vault.
- `422` (dotenv export only): The response names the secret that cannot round-trip. No partial dotenv file is returned. Use one of the JSON endpoints to retrieve the original values.

### cURL

Use curl 7.76+ so HTTP errors exit nonzero without discarding KeyRelay’s error body.

```sh
curl --fail-with-body --silent --show-error \
  -H "Authorization: Bearer ${KEYRELAY_KEY}" \
  "${KEYRELAY_URL}/api/v1/secrets/STRIPE_KEY"
```

### Node.js

Save as an `.mjs` file and run it with Node.js 20.19+.

```js
const response = await fetch(process.env.KEYRELAY_URL + "/api/v1/secrets/STRIPE_KEY", {
  headers: { Authorization: "Bearer " + process.env.KEYRELAY_KEY },
});
if (!response.ok) {
  const error = await response.json().catch(() => null);
  throw new Error("KeyRelay HTTP " + response.status + ": " + (error?.error ?? response.statusText));
}
const { value } = await response.json();
```

### Python

Python 3, no packages required.

```python
import json
import os
from urllib.error import HTTPError
from urllib.request import Request, urlopen

request = Request(
    os.environ["KEYRELAY_URL"] + "/api/v1/secrets/STRIPE_KEY",
    headers={"Authorization": "Bearer " + os.environ["KEYRELAY_KEY"]},
)
try:
    with urlopen(request, timeout=10) as response:
        value = json.load(response)["value"]
except HTTPError as error:
    try:
        message = json.load(error).get("error", error.reason)
    except (AttributeError, ValueError):
        message = error.reason
    raise SystemExit(f"KeyRelay HTTP {error.code}: {message}") from None
```

### Shell deploy step: dotenv export

This downloads every secret in the vault. Use a single-secret JSON fetch if the app needs only one value. The example downloads to a private temporary file, starts the app only if the download succeeds, and removes the file when the command exits. Replace `app.mjs` with your entry point; the app reads from `process.env` and does not need to fetch again. Use a dotenv parser such as Node.js 20.19+ (shown here); don’t `source` the file as shell code.

```sh
(
  umask 077
  env_file=$(mktemp) || exit 1
  trap 'rm -f "$env_file"' EXIT
  curl --fail --silent --show-error \
    -H "Authorization: Bearer ${KEYRELAY_KEY}" \
    "${KEYRELAY_URL}/api/v1/export.env" -o "$env_file" || exit 1
  node --env-file="$env_file" app.mjs
)
```

You can rotate your master key in **API & master key**. The previous key stops working immediately.

## One-time shares

Use the link icon next to a secret and choose a 10-minute, 1-hour, 24-hour, or 7-day expiry. Send the resulting URL privately. Loading the URL does not burn it; pressing **Reveal secret** does. The first successful reveal invalidates the link, even if the recipient fails to save the result. This doesn’t delete the original vault secret or erase copies the recipient already made. Revoke active links in **Share links**; deleting a secret or changing its name or value also revokes its active links.

New links copied from the vault put the token after `#` so chat previews receive only a generic share page. Older `/s/:token` links still work. Send the entire link, including the part after `#`.

For programmatic use, the token (after `#` in a copied link or after `/s/` in a legacy link) scopes access to one secret. `GET /api/public/shares/:token` returns `204` without revealing or consuming an active share. `POST /api/public/shares/:token/reveal` with `Content-Type: application/json` and body `{}` consumes it and returns `{ "name": "...", "value": "..." }`. Both endpoints return `410` with a code of `viewed`, `expired`, or `revoked` for seven days after the link stops working. Unknown links and older inactive links return `404`. Do not log share URLs or tokens.

The free plan includes one vault, 50 secrets, 30 shares per UTC calendar month, and 7 days of access history (the Activity tab shows the latest 100 entries). Quota is used when a link is created. Planned flat-rate Pro features are multiple vaults, unlimited secrets and shares, longer history, and detailed share audits. Pro is not yet available; no payment details are collected.

Secret values are encrypted at rest with AES-256-GCM. Names and notes aren’t encrypted; never use them for secret material. Master keys, session IDs, and share tokens are stored only as hashes. The operator controls the encryption key, so this is not an end-to-end encrypted service.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

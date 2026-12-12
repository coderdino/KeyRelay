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

## Unified REST API

Always call from a trusted server. Treat the master key like a password and don’t embed it in frontend code, URLs, or committed files. In your server environment, set `KEYRELAY_URL` to the KeyRelay origin and `KEYRELAY_KEY` to your master key.

| Request | Response |
| --- | --- |
| `GET /api/v1/secrets` | `{"secrets":[{"name":"STRIPE_KEY","value":"…"}]}` |
| `GET /api/v1/secrets/:name` | `{"name":"STRIPE_KEY","value":"…"}` |
| `GET /api/v1/export.env` | Dotenv text (use JSON instead if a value cannot round-trip safely) |

Each endpoint expects `Authorization: Bearer <master key>`. Missing or invalid keys return `401`; unknown secret names return `404`; values unsupported by dotenv return `422`. Responses aren’t cacheable.

After saving a secret, the vault shows copyable examples with its real name and your KeyRelay URL. To try the examples below, replace `STRIPE_KEY` with your secret name and set these variables in a trusted shell:

```sh
export KEYRELAY_URL='http://localhost:3000'
export KEYRELAY_KEY='paste-your-master-key-here'
```

```sh
curl -fsS "${KEYRELAY_URL}/api/v1/secrets/STRIPE_KEY" \
  -H "Authorization: Bearer ${KEYRELAY_KEY}"
```

Save this as `fetch.mjs` and run `node fetch.mjs` in the same shell:

```js
const response = await fetch(process.env.KEYRELAY_URL + "/api/v1/secrets/STRIPE_KEY", {
  headers: { Authorization: "Bearer " + process.env.KEYRELAY_KEY },
});
if (!response.ok) throw new Error("KeyRelay request failed");
const { value } = await response.json();
console.log(value);
```

You can rotate your master key in **API & master key**. The previous key stops working immediately.

## One-time shares

Use the link icon next to a secret and choose a 10-minute, 1-hour, 24-hour, or 7-day expiry. Send the resulting URL privately. Loading the URL does not burn it; pressing **Reveal secret** does. The first successful reveal invalidates the link, even if the recipient fails to save the result. This doesn’t delete the original vault secret or erase copies the recipient already made. Revoke active links in **Share links**; deleting a secret or changing its name or value also revokes its active links.

For programmatic use, the token after `/s/` scopes access to one secret. `GET /api/public/shares/:token` returns `204` without revealing or consuming an active share. `POST /api/public/shares/:token/reveal` with `Content-Type: application/json` and body `{}` consumes it and returns `{ "name": "...", "value": "..." }`. Both endpoints return `410` for a used, expired, or revoked token. Do not log these URLs or tokens.

The free plan includes one vault, 50 secrets, 30 shares per UTC calendar month, and 7 days of access history (the Activity tab shows the latest 100 entries). Quota is used when a link is created. Planned flat-rate Pro features are multiple vaults, unlimited secrets and shares, longer history, and detailed share audits. Pro is not yet available; no payment details are collected.

Secret values are encrypted at rest with AES-256-GCM. Names and notes aren’t encrypted; never use them for secret material. Master keys, session IDs, and share tokens are stored only as hashes. The operator controls the encryption key, so this is not an end-to-end encrypted service.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

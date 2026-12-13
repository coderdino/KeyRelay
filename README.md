# KeyRelay

**One key for all your secrets — and every secret you share destroys itself.**

KeyRelay is a zero-friction personal secrets vault for hackathon teams, students and indie hackers:

- **One vault, one API.** Store each API key once. Every app you build reads it from the same REST endpoint.
- **One master key.** Signing up gives you a single `kr_…` bearer key that unlocks your whole vault. Only its SHA-256 hash is stored, and you can rotate it from the dashboard.
- **Self-destructing shares.** Send a secret to a teammate, collaborator or judge with a link that works **once**, then burns, or expires on a timer (1 minute to 7 days). The recipient doesn't need an account.

## Quick start

Requires Node.js 22+.

```bash
cp .env.example .env
# fill in KEYRELAY_ENCRYPTION_KEY, e.g. with: openssl rand -base64 32
npm install          # also runs `prisma generate`
npm run db:push      # creates the SQLite database (prisma/dev.db)
npm run dev          # http://localhost:3000
```

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | Prisma SQLite URL, e.g. `file:./dev.db` (relative to `prisma/`). |
| `KEYRELAY_ENCRYPTION_KEY` | yes | 32 random bytes, base64. Encrypts vault values at rest. **If you lose it, every stored secret is lost.** |
| `KEYRELAY_PUBLIC_URL` | no | Base URL used in share links. Defaults to the request origin. |

## Using the API

Every request sends `Authorization: Bearer <master key>`. The full reference is served at `/docs`.

```bash
# store
curl -X PUT -H "Authorization: Bearer $KEYRELAY_KEY" -H "Content-Type: application/json" \
  -d '{"value":"sk-…"}' http://localhost:3000/api/v1/secrets/OPENAI_API_KEY

# read one / read all (JSON or .env)
curl -H "Authorization: Bearer $KEYRELAY_KEY" http://localhost:3000/api/v1/secrets/OPENAI_API_KEY
curl -H "Authorization: Bearer $KEYRELAY_KEY" "http://localhost:3000/api/v1/env?format=dotenv"

# one-time share link (1 view or 10 minutes)
curl -X POST -H "Authorization: Bearer $KEYRELAY_KEY" -H "Content-Type: application/json" \
  -d '{"secret":"OPENAI_API_KEY","ttlSeconds":600}' http://localhost:3000/api/v1/shares
```

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/v1/secrets` | List names and metadata (no values) |
| GET / PUT / DELETE | `/api/v1/secrets/:name` | Read, create or update, delete a secret |
| GET | `/api/v1/env` | All secrets as JSON (`?format=dotenv` for a .env file) |
| POST / GET | `/api/v1/shares` | Create a one-time share or list your shares |
| DELETE | `/api/v1/shares/:id` | Revoke an active share |

## Security model

- **Vault values** are encrypted at rest with AES-256-GCM using `KEYRELAY_ENCRYPTION_KEY`. A fresh IV is used for every write, and each ciphertext is bound to its owner and name through the AAD.
- **Master keys** are 256-bit random tokens; only their SHA-256 hash is stored. **Passwords** are hashed with scrypt.
- **Shares** are end-to-end encrypted. Each share is AES-256-GCM encrypted with a one-off key that exists only in the link's `#fragment`, which browsers never send to the server. The dashboard encrypts in the browser, so KeyRelay never sees a decryptable share. When a share is created by vault-secret name through the API, the server encrypts it, returns the link and discards the key.
- **Burn after reading:** a share is revealed with a `POST` (so link previewers can't burn it) that carries a verifier derived from the fragment key, so someone who only sees the link's path (for example in proxy logs) can't burn it either. A conditional update guarantees that only one reveal ever succeeds, and the ciphertext is erased at that moment. It is also erased on revoke and on expiry.
- **Dashboard sessions** use an HttpOnly, `SameSite=Lax` cookie. Cookie-authenticated writes must also come from the same origin.
- Rate limiting is in-memory (per instance) and covers signup, login and share reveals.

## Upgrading from the Express version

Earlier builds of KeyRelay (Express + better-sqlite3) kept the vault in `data/keyrelay.sqlite`. Import it once into the new database:

```bash
npm run db:push
LEGACY_ENCRYPTION_KEY=<old 64-char hex KEYRELAY_ENCRYPTION_KEY> npm run import:legacy -- data/keyrelay.sqlite
```

For development installs the old key is read from `data/keyrelay.sqlite.dev-key` automatically. Accounts keep their email, password and `kr_live_…` master key; secrets are re-encrypted with the new `KEYRELAY_ENCRYPTION_KEY`. Accounts already present are skipped, so re-running is safe. Old share links and sessions are not carried over, and Node 22.13+ is required (`node:sqlite`).

## Development

```bash
npm test            # vitest: crypto + API integration tests (uses prisma/test.db)
npm run lint
npm run typecheck
npm run build
```

Stack: Next.js 16 (App Router, route handlers), React 19, TypeScript, Tailwind CSS 4, Prisma 6 + SQLite, Vitest.

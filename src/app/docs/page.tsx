import { Code } from "@/components/ui";

export const metadata = { title: "API docs — KeyRelay" };

const endpoints: [string, string, string][] = [
  ["GET", "/api/v1/secrets", "List secret names and metadata (no values)."],
  ["GET", "/api/v1/secrets/:name", "Read one secret: { name, value, description, … }."],
  ["PUT", "/api/v1/secrets/:name", "Create or update: { value, description? }. 201 on create, 200 on update."],
  ["DELETE", "/api/v1/secrets/:name", "Delete a secret. 204."],
  ["GET", "/api/v1/env", "All secrets as a JSON object. Add ?format=dotenv for a .env file."],
  ["POST", "/api/v1/shares", "Create a one-time share. See below."],
  ["GET", "/api/v1/shares", "List your share links and their status (active, viewed, expired, revoked)."],
  ["DELETE", "/api/v1/shares/:id", "Revoke an active share. 204."],
];

export default function DocsPage() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-12">
      <h1 className="text-3xl font-semibold tracking-tight">API reference</h1>
      <p className="mt-3 text-zinc-400">
        Every request authenticates with your master key: <code className="font-mono text-zinc-200">Authorization: Bearer kr_…</code>.
        Responses are JSON; errors look like <code className="font-mono text-zinc-200">{`{ "error": { "code", "message" } }`}</code>.
      </p>

      <h2 className="mt-10 text-xl font-semibold">Endpoints</h2>
      <div className="mt-4 overflow-hidden rounded-lg border border-white/10">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-white/5">
            {endpoints.map(([method, path, desc]) => (
              <tr key={method + path}>
                <td className="w-20 px-4 py-2.5 font-mono text-xs font-semibold text-emerald-400">{method}</td>
                <td className="px-4 py-2.5 font-mono text-xs text-zinc-200">{path}</td>
                <td className="px-4 py-2.5 text-zinc-400">{desc}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-zinc-500">
        Secret names: letters, digits, <code>_ . -</code>, starting with a letter or underscore (max 128). Values up to 64 KB.
      </p>

      <h2 className="mt-10 text-xl font-semibold">Load secrets at boot</h2>
      <p className="mt-2 text-sm text-zinc-400">Node.js — the only secret your app needs locally is <code>KEYRELAY_KEY</code>:</p>
      <div className="mt-3">
        <Code>{`const res = await fetch("https://your-keyrelay/api/v1/env", {
  headers: { Authorization: \`Bearer \${process.env.KEYRELAY_KEY}\` },
});
if (!res.ok) throw new Error("KeyRelay: " + res.status);
Object.assign(process.env, await res.json());`}</Code>
      </div>
      <p className="mt-4 text-sm text-zinc-400">Python:</p>
      <div className="mt-3">
        <Code>{`import os, requests
r = requests.get("https://your-keyrelay/api/v1/secrets/OPENAI_API_KEY",
                 headers={"Authorization": f"Bearer {os.environ['KEYRELAY_KEY']}"})
r.raise_for_status()
openai_key = r.json()["value"]`}</Code>
      </div>

      <h2 className="mt-10 text-xl font-semibold">One-time shares</h2>
      <p className="mt-2 text-sm text-zinc-400">
        A share burns after its first reveal or when <code>ttlSeconds</code> runs out (60 s – 7 days, default 1 hour). The
        recipient needs no account. The share payload is AES-256-GCM encrypted with a one-off key that only exists in the
        link&apos;s <code>#fragment</code>, which browsers never send to the server.
      </p>
      <p className="mt-4 text-sm text-zinc-400">Share a vault secret by name — the response contains the complete link:</p>
      <div className="mt-3">
        <Code>{`curl -X POST https://your-keyrelay/api/v1/shares \\
  -H "Authorization: Bearer $KEYRELAY_KEY" -H "Content-Type: application/json" \\
  -d '{"secret": "STRIPE_KEY", "ttlSeconds": 600}'

# 201 { "id": "…", "label": "STRIPE_KEY", "expiresAt": "…", "url": "https://…/s/<id>#<key>" }`}</Code>
      </div>
      <p className="mt-4 text-sm text-zinc-400">
        Or encrypt client-side so KeyRelay never sees the plaintext: send base64url <code>ciphertext</code>, a 12-byte{" "}
        <code>iv</code> (AES-256-GCM) and a <code>verifier</code>, plus an optional <code>label</code>. The verifier is the
        base64url SHA-256 of the bytes <code>keyrelay-share-verifier:</code> followed by the raw 32-byte key; the reveal page
        sends it back, so someone who only sees the link&apos;s path can&apos;t burn it. Append{" "}
        <code>#&lt;base64url key&gt;</code> to the returned <code>url</code> yourself. This is what the dashboard does.
      </p>

      <h2 className="mt-10 text-xl font-semibold">Errors</h2>
      <p className="mt-2 text-sm text-zinc-400">
        <code>400</code> invalid input · <code>401</code> missing/invalid master key · <code>403</code> wrong share key · <code>404</code> not found ·{" "}
        <code>409</code> email taken · <code>410</code> share already viewed, revoked or expired · <code>429</code> rate limited.
      </p>
    </main>
  );
}

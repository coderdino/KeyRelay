import Link from "next/link";
import { Code } from "@/components/ui";

const features = [
  {
    title: "One vault, one API",
    body: "Store every key once — OpenAI, Stripe, Supabase, Twilio, Mapbox. Every project reads from the same REST endpoint.",
  },
  {
    title: "One master key",
    body: "A single bearer key unlocks your whole vault from any app. Rotate it in one click; only a hash is ever stored.",
  },
  {
    title: "Self-destructing shares",
    body: "Hand a secret to a teammate or judge with a link that works once, then burns — or expires on a timer.",
  },
];

const steps = [
  ["Pick a secret", "Choose a vault secret or paste anything in Quick share."],
  ["Encrypted in your browser", "AES-256-GCM with a fresh key that only exists in the link after #."],
  ["Recipient opens it once", "No account needed. The ciphertext is deleted the instant it's revealed."],
];

export default function Home() {
  return (
    <main>
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-20 text-center">
        <p className="mx-auto mb-5 w-fit rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300">
          For hackathon teams, students and indie hackers
        </p>
        <h1 className="mx-auto max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">
          One key for all your secrets.
          <span className="block text-emerald-400">Every secret you share destroys itself.</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-zinc-400">
          Stop copying the same API keys into a dozen <code className="font-mono text-zinc-300">.env</code> files and
          pasting them into Discord. KeyRelay is a personal vault with one API — and one-time links for everything you share.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/signup" className="rounded-md bg-emerald-500 px-5 py-2.5 font-medium text-black hover:bg-emerald-400">
            Get your master key
          </Link>
          <Link href="/docs" className="rounded-md border border-white/10 px-5 py-2.5 font-medium hover:bg-white/5">
            Read the API
          </Link>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-6 px-4 pb-16 lg:grid-cols-2">
        <div>
          <p className="mb-2 text-sm font-medium text-zinc-400">Every app, same endpoint</p>
          <Code>{`# read one secret
curl -H "Authorization: Bearer $KEYRELAY_KEY" \\
  https://your-keyrelay/api/v1/secrets/OPENAI_API_KEY

# or load all of them at boot
curl -H "Authorization: Bearer $KEYRELAY_KEY" \\
  "https://your-keyrelay/api/v1/env?format=dotenv" > .env`}</Code>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium text-zinc-400">Share once, then it&apos;s gone</p>
          <Code>{`curl -X POST -H "Authorization: Bearer $KEYRELAY_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"secret":"STRIPE_KEY","ttlSeconds":3600}' \\
  https://your-keyrelay/api/v1/shares

{ "url": "https://your-keyrelay/s/Xk2…#9fQ…",
  "expiresAt": "…" }   # 1 view or 1 hour`}</Code>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-4 pb-16 md:grid-cols-3">
        {features.map((f) => (
          <div key={f.title} className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
            <h3 className="font-semibold">{f.title}</h3>
            <p className="mt-2 text-sm text-zinc-400">{f.body}</p>
          </div>
        ))}
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-24">
        <h2 className="text-center text-2xl font-semibold">How sharing works</h2>
        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          {steps.map(([title, body], i) => (
            <li key={title} className="rounded-xl border border-white/10 p-5">
              <span className="font-mono text-sm text-emerald-400">0{i + 1}</span>
              <h3 className="mt-1 font-semibold">{title}</h3>
              <p className="mt-2 text-sm text-zinc-400">{body}</p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}

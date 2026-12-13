"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, timeLeft, TTL_OPTIONS } from "@/lib/api-client";
import { encryptForShare } from "@/lib/share-crypto";
import { CopyButton } from "./copy-button";
import { MasterKeyReveal } from "./master-key-reveal";
import { Button, Card, Code, cx, ErrorText, Input, Label, Select, Textarea } from "./ui";

type Me = { email: string; masterKeyPrefix: string };
type SecretMeta = { name: string; description: string | null; updatedAt: string };
type ShareRow = { id: string; label: string | null; expiresAt: string; createdAt: string; status: "active" | "viewed" | "expired" | "revoked" };

async function createE2EShare(plaintext: string, ttlSeconds: number, label: string | null) {
  const { key, ...payload } = await encryptForShare(plaintext);
  const share = await api<{ url: string }>("/api/v1/shares", { method: "POST", body: { ...payload, ttlSeconds, label } });
  return `${share.url}#${key}`;
}

export function Dashboard() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [secrets, setSecrets] = useState<SecretMeta[]>([]);
  const [shares, setShares] = useState<ShareRow[]>([]);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const [meRes, secretsRes, sharesRes] = await Promise.all([
        api<Me>("/api/me"),
        api<{ secrets: SecretMeta[] }>("/api/v1/secrets"),
        api<{ shares: ShareRow[] }>("/api/v1/shares"),
      ]);
      setMe(meRes);
      setSecrets(secretsRes.secrets);
      setShares(sharesRes.shares);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.replace("/login");
      else setError((err as Error).message);
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial client-side load
    refresh();
  }, [refresh]);

  if (!me) {
    return <p className="py-20 text-center text-sm text-zinc-500">{error || "Loading your vault…"}</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Your vault</h1>
          <p className="text-sm text-zinc-500">{me.email}</p>
        </div>
        <Button
          variant="ghost"
          onClick={async () => {
            await api("/api/auth/logout", { method: "POST" });
            router.push("/");
          }}
        >
          Log out
        </Button>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <SecretsCard secrets={secrets} onChange={refresh} />
          <SharesCard shares={shares} onChange={refresh} />
        </div>
        <div className="space-y-6">
          <MasterKeyCard me={me} onRotated={refresh} />
          <QuickShareCard onCreated={refresh} />
          <QuickstartCard />
        </div>
      </div>
    </div>
  );
}

function MasterKeyCard({ me, onRotated }: { me: Me; onRotated: () => void }) {
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <h2 className="font-semibold">Master key</h2>
      <p className="mt-1 text-sm text-zinc-400">One key for every app. Only a hash is stored.</p>
      {newKey ? (
        <div className="mt-3">
          <p className="mb-2 text-xs text-amber-300">New key — shown once. The old key no longer works.</p>
          <MasterKeyReveal value={newKey} />
        </div>
      ) : (
        <code className="mt-3 block rounded-md bg-black/40 px-3 py-2 font-mono text-sm text-zinc-300">
          {me.masterKeyPrefix}••••••••••••
        </code>
      )}
      <Button
        variant="secondary"
        size="sm"
        className="mt-3"
        disabled={busy}
        onClick={async () => {
          if (!confirm("Rotate your master key? Every app using the current key will stop working until updated.")) return;
          setBusy(true);
          try {
            const res = await api<{ masterKey: string }>("/api/me/master-key", { method: "POST" });
            setNewKey(res.masterKey);
            onRotated();
          } finally {
            setBusy(false);
          }
        }}
      >
        Rotate key
      </Button>
    </Card>
  );
}

function SecretsCard({ secrets, onChange }: { secrets: SecretMeta[]; onChange: () => void }) {
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [showValue, setShowValue] = useState(false);
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/api/v1/secrets/${encodeURIComponent(name)}`, { method: "PUT", body: { value, description } });
      setName("");
      setValue("");
      setDescription("");
      onChange();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h2 className="font-semibold">Secrets</h2>
      <p className="mt-1 text-sm text-zinc-400">Stored once, encrypted at rest, readable by every app with your master key.</p>
      <form onSubmit={add} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1.4fr]">
        <div>
          <Label htmlFor="secret-name">Name</Label>
          <Input id="secret-name" placeholder="OPENAI_API_KEY" required value={name} onChange={(e) => setName(e.target.value)} className="font-mono" />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <Label htmlFor="secret-value">Value</Label>
            <button type="button" onClick={() => setShowValue((s) => !s)} className="text-xs text-zinc-500 hover:text-zinc-300">
              {showValue ? "Hide" : "Show"}
            </button>
          </div>
          <Textarea id="secret-value" rows={1} placeholder="sk-… (multiline values like PEM keys are kept)" required value={value} onChange={(e) => setValue(e.target.value)} className={`font-mono ${showValue ? "" : "[-webkit-text-security:disc]"}`} autoComplete="off" spellCheck={false} />
        </div>
        <div className="sm:col-span-2 flex gap-3">
          <Input placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
          <Button type="submit" disabled={busy} className="shrink-0">
            Save secret
          </Button>
        </div>
        <div className="sm:col-span-2"><ErrorText>{error}</ErrorText></div>
      </form>

      <div className="mt-5 divide-y divide-white/5 border-t border-white/5">
        {secrets.length === 0 && <p className="py-6 text-center text-sm text-zinc-500">No secrets yet. Add your first one above.</p>}
        {secrets.map((s) => (
          <SecretRow key={s.name} secret={s} onChange={onChange} />
        ))}
      </div>
    </Card>
  );
}

function SecretRow({ secret, onChange }: { secret: SecretMeta; onChange: () => void }) {
  const [value, setValue] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const path = `/api/v1/secrets/${encodeURIComponent(secret.name)}`;

  async function reveal() {
    if (value !== null) return setValue(null);
    setValue((await api<{ value: string }>(path)).value);
  }

  return (
    <div className="py-3" data-testid={`secret-${secret.name}`}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-sm text-zinc-100">{secret.name}</p>
          {secret.description && <p className="truncate text-xs text-zinc-500">{secret.description}</p>}
        </div>
        <Button variant="ghost" size="sm" onClick={reveal}>{value === null ? "Reveal" : "Hide"}</Button>
        <Button variant="ghost" size="sm" onClick={async () => navigator.clipboard.writeText((await api<{ value: string }>(path)).value)}>
          Copy
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setSharing((v) => !v)}>Share once</Button>
        <Button
          variant="danger"
          size="sm"
          onClick={async () => {
            if (!confirm(`Delete ${secret.name}? Apps reading it will get 404.`)) return;
            await api(path, { method: "DELETE" });
            onChange();
          }}
        >
          Delete
        </Button>
      </div>
      {value !== null && (
        <code className="mt-2 block break-all rounded-md bg-black/40 px-3 py-2 font-mono text-xs text-emerald-300">{value}</code>
      )}
      {sharing && (
        <ShareForm
          label={secret.name}
          getPlaintext={async () => (await api<{ value: string }>(path)).value}
          onCreated={onChange}
        />
      )}
    </div>
  );
}

function ShareForm({ label, getPlaintext, onCreated }: { label: string; getPlaintext: () => Promise<string>; onCreated: () => void }) {
  const [ttl, setTtl] = useState(3600);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (link) return <ShareLink link={link} />;

  return (
    <div className="mt-3 flex flex-wrap items-end gap-3 rounded-lg border border-white/10 bg-black/30 p-3">
      <div className="w-48">
        <Label>Burns after</Label>
        <Select value={ttl} onChange={(e) => setTtl(Number(e.target.value))}>
          {TTL_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>1 view or {o.label}</option>
          ))}
        </Select>
      </div>
      <Button
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            setLink(await createE2EShare(await getPlaintext(), ttl, label));
            onCreated();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Create one-time link
      </Button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

function ShareLink({ link }: { link: string }) {
  return (
    <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
      <div className="flex items-center gap-2">
        <code data-testid="share-link" className="flex-1 break-all font-mono text-xs text-emerald-300">{link}</code>
        <CopyButton value={link} />
      </div>
      <p className="mt-2 text-xs text-zinc-500">
        Works once, then it&apos;s destroyed. The decryption key lives only in the link after <code>#</code> — KeyRelay never sees it.
      </p>
    </div>
  );
}

function QuickShareCard({ onCreated }: { onCreated: () => void }) {
  const [text, setText] = useState("");
  const [key, setKey] = useState(0);
  return (
    <Card>
      <h2 className="font-semibold">Quick share</h2>
      <p className="mt-1 text-sm text-zinc-400">Send anything once — a password, a .env snippet — without saving it.</p>
      <Textarea
        className="mt-3"
        rows={3}
        placeholder="Paste a secret…"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setKey((k) => k + 1);
        }}
      />
      {text && <ShareForm key={key} label="Quick share" getPlaintext={async () => text} onCreated={onCreated} />}
    </Card>
  );
}

const statusStyle: Record<ShareRow["status"], string> = {
  active: "bg-emerald-500/15 text-emerald-300",
  viewed: "bg-sky-500/15 text-sky-300",
  expired: "bg-zinc-500/15 text-zinc-400",
  revoked: "bg-red-500/15 text-red-300",
};

function SharesCard({ shares, onChange }: { shares: ShareRow[]; onChange: () => void }) {
  return (
    <Card>
      <h2 className="font-semibold">Share links</h2>
      <p className="mt-1 text-sm text-zinc-400">Every link burns after one view or when its timer runs out.</p>
      <div className="mt-4 divide-y divide-white/5 border-t border-white/5">
        {shares.length === 0 && <p className="py-6 text-center text-sm text-zinc-500">Nothing shared yet.</p>}
        {shares.map((s) => (
          <div key={s.id} className="flex items-center gap-3 py-2.5 text-sm" data-testid="share-row">
            <span className="min-w-0 flex-1 truncate font-mono text-zinc-200">{s.label ?? "Untitled"}</span>
            <span className={cx("rounded-full px-2 py-0.5 text-xs", statusStyle[s.status])}>{s.status}</span>
            <span className="w-24 text-right text-xs text-zinc-500">
              {s.status === "active" ? `burns in ${timeLeft(s.expiresAt)}` : new Date(s.createdAt).toLocaleDateString()}
            </span>
            {s.status === "active" ? (
              <Button
                variant="danger"
                size="sm"
                onClick={async () => {
                  await api(`/api/v1/shares/${s.id}`, { method: "DELETE" });
                  onChange();
                }}
              >
                Revoke
              </Button>
            ) : (
              <span className="w-[58px]" />
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}

function QuickstartCard() {
  return (
    <Card>
      <h2 className="font-semibold">Use it from any app</h2>
      <div className="mt-3">
        <Code>{`const res = await fetch(
  "${typeof window === "undefined" ? "" : window.location.origin}/api/v1/env",
  { headers: { Authorization: \`Bearer \${process.env.KEYRELAY_KEY}\` } }
);
Object.assign(process.env, await res.json());`}</Code>
      </div>
      <a href="/docs" className="mt-3 inline-block text-sm text-emerald-400 hover:underline">Full API reference →</a>
    </Card>
  );
}

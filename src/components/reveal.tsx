"use client";

import { use, useEffect, useRef, useState } from "react";
import { api, ApiError, timeLeft } from "@/lib/api-client";
import { decryptShare, shareVerifier, type SharePayload } from "@/lib/share-crypto";
import { CopyButton } from "./copy-button";
import { Button, Card, ErrorText } from "./ui";

type Status = { status: "active"; label: string | null; expiresAt: string } | { status: "unavailable" };
type State =
  | { step: "loading" }
  | { step: "missing-key" }
  | { step: "gone" }
  | { step: "ready"; label: string | null; expiresAt: string }
  | { step: "revealed"; label: string | null; value: string };

export function Reveal({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [key, setKey] = useState<string | null>(null);
  const [state, setState] = useState<State>({ step: "loading" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fragmentRef = useRef<string | null>(null);

  useEffect(() => {
    // Remember the key across effect re-runs (Strict Mode), since we erase it from the URL below.
    fragmentRef.current ??= window.location.hash.slice(1);
    const fragment = fragmentRef.current;
    // Drop the key from the address bar and history as soon as we've read it.
    if (fragment) history.replaceState(null, "", window.location.pathname);
    setKey(fragment || null);
    if (!fragment) {
      setState({ step: "missing-key" });
      return;
    }
    api<Status>(`/api/shares/${id}`)
      .then((s) => setState(s.status === "active" ? { step: "ready", label: s.label, expiresAt: s.expiresAt } : { step: "gone" }))
      .catch(() => setState({ step: "gone" }));
  }, [id]);

  async function reveal() {
    if (!key) return;
    if (!window.isSecureContext || !crypto?.subtle) {
      setError("This page must be opened over HTTPS to decrypt the secret. The link has not been used.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const payload = await api<SharePayload & { label: string | null }>(`/api/shares/${id}/reveal`, {
        method: "POST",
        body: { verifier: await shareVerifier(key) },
      });
      let value: string;
      try {
        value = await decryptShare(payload, key);
      } catch {
        setError("The link's key doesn't match. The secret was destroyed anyway — ask the sender for a new link.");
        setState({ step: "gone" });
        return;
      }
      setState({ step: "revealed", label: payload.label, value });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 400)) {
        setError("The link's key is wrong or incomplete. The secret was not revealed — check you copied the whole link.");
        return;
      }
      setState({ step: "gone" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="w-full max-w-xl">
      {state.step === "loading" && <p className="text-sm text-zinc-500">Checking link…</p>}

      {state.step === "missing-key" && (
        <>
          <h1 className="text-xl font-semibold">This link is incomplete</h1>
          <p className="mt-2 text-sm text-zinc-400">
            The decryption key after the <code>#</code> is missing. Make sure you copied the whole link.
          </p>
        </>
      )}

      {state.step === "gone" && (
        <>
          <h1 className="text-xl font-semibold">This secret is gone</h1>
          <p className="mt-2 text-sm text-zinc-400">
            It was already viewed, revoked by the sender, or it expired. Secrets shared with KeyRelay can only be seen once.
          </p>
          <div className="mt-3"><ErrorText>{error}</ErrorText></div>
        </>
      )}

      {state.step === "ready" && (
        <>
          <p className="text-xs font-medium uppercase tracking-wide text-emerald-400">Someone shared a secret with you</p>
          <h1 className="mt-1 font-mono text-xl font-semibold">{state.label ?? "Secret"}</h1>
          <p className="mt-2 text-sm text-zinc-400">
            You can view it <strong>exactly once</strong>. After that it&apos;s permanently destroyed — copy it somewhere safe.
            Otherwise it burns in {timeLeft(state.expiresAt)}.
          </p>
          <Button className="mt-5 w-full" onClick={reveal} disabled={busy}>
            {busy ? "Decrypting…" : "Reveal secret"}
          </Button>
          <div className="mt-3"><ErrorText>{error}</ErrorText></div>
        </>
      )}

      {state.step === "revealed" && (
        <>
          <p className="text-xs font-medium uppercase tracking-wide text-emerald-400">{state.label ?? "Secret"}</p>
          <div className="mt-3 flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3">
            <pre data-testid="revealed-secret" className="flex-1 whitespace-pre-wrap break-all font-mono text-sm text-emerald-300">
              {state.value}
            </pre>
            <CopyButton value={state.value} />
          </div>
          <p className="mt-3 text-sm text-zinc-400">
            This secret has been destroyed on the server. Reloading this page won&apos;t show it again.
          </p>
        </>
      )}
    </Card>
  );
}

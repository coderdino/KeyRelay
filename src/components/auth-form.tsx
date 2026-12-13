"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api-client";
import { Button, Card, ErrorText, Input, Label } from "./ui";
import { MasterKeyReveal } from "./master-key-reveal";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [masterKey, setMasterKey] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api<{ masterKey?: string }>(`/api/auth/${mode}`, { method: "POST", body: { email, password } });
      if (mode === "signup" && res.masterKey) setMasterKey(res.masterKey);
      else router.push("/dashboard");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (masterKey) {
    return (
      <Card className="w-full max-w-lg">
        <h1 className="text-xl font-semibold">Your master key</h1>
        <p className="mt-1 text-sm text-zinc-400">
          This one key unlocks every secret in your vault from any app. It&apos;s shown <strong>only once</strong> — store it
          somewhere safe (a password manager, or your hosting provider&apos;s env settings).
        </p>
        <div className="mt-4">
          <MasterKeyReveal value={masterKey} />
        </div>
        <Button className="mt-5 w-full" onClick={() => router.push("/dashboard")}>
          I&apos;ve saved it — open my vault
        </Button>
      </Card>
    );
  }

  const isSignup = mode === "signup";
  return (
    <Card className="w-full max-w-sm">
      <h1 className="text-xl font-semibold">{isSignup ? "Create your vault" : "Welcome back"}</h1>
      <p className="mt-1 text-sm text-zinc-400">
        {isSignup ? "One account, one master key, every secret." : "Log in to manage your vault."}
      </p>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <div>
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div>
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            autoComplete={isSignup ? "new-password" : "current-password"}
            required
            minLength={isSignup ? 8 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <ErrorText>{error}</ErrorText>
        <Button type="submit" className="w-full" disabled={busy}>
          {busy ? "…" : isSignup ? "Create account" : "Log in"}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm text-zinc-500">
        {isSignup ? "Already have a vault? " : "New here? "}
        <Link href={isSignup ? "/login" : "/signup"} className="text-emerald-400 hover:underline">
          {isSignup ? "Log in" : "Create an account"}
        </Link>
      </p>
    </Card>
  );
}

"use client";

import { CopyButton } from "./copy-button";

export function MasterKeyReveal({ value }: { value: string }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3">
        <code data-testid="master-key" className="flex-1 break-all font-mono text-sm text-emerald-300">
          {value}
        </code>
        <CopyButton value={value} />
      </div>
      <p className="text-xs text-zinc-500">
        Use it as <code className="font-mono">Authorization: Bearer {value.slice(0, 9)}…</code> from any app.
      </p>
    </div>
  );
}

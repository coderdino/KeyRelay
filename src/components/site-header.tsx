import Link from "next/link";

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
      <span className="grid h-7 w-7 place-items-center rounded-md bg-emerald-500 font-mono text-sm font-bold text-black">
        kr
      </span>
      KeyRelay
    </Link>
  );
}

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-white/5 bg-background/80 backdrop-blur">
      <nav className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
        <Logo />
        <div className="flex items-center gap-1 text-sm">
          <Link href="/docs" className="rounded-md px-3 py-1.5 text-zinc-400 hover:text-white">
            API docs
          </Link>
          <Link href="/dashboard" className="rounded-md px-3 py-1.5 text-zinc-400 hover:text-white">
            Dashboard
          </Link>
          <Link href="/login" className="rounded-md px-3 py-1.5 text-zinc-400 hover:text-white">
            Log in
          </Link>
          <Link
            href="/signup"
            className="ml-1 rounded-md bg-emerald-500 px-3 py-1.5 font-medium text-black hover:bg-emerald-400"
          >
            Get your key
          </Link>
        </div>
      </nav>
    </header>
  );
}

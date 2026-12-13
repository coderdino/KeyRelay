import { Suspense } from "react";
import { Reveal } from "@/components/reveal";

export const metadata = { title: "A secret was shared with you — KeyRelay", robots: { index: false } };

export default function SharePage({ params }: PageProps<"/s/[id]">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Suspense fallback={<p className="text-sm text-zinc-500">Checking link…</p>}>
        <Reveal params={params} />
      </Suspense>
    </main>
  );
}

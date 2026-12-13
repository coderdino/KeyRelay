import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { SiteHeader } from "@/components/site-header";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "KeyRelay — one key for all your secrets",
  description:
    "A zero-friction personal secrets vault with one API and one master key. Share secrets with self-destructing, one-time links.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <SiteHeader />
        <div className="flex flex-1 flex-col">{children}</div>
        <footer className="border-t border-white/5 py-6 text-center text-xs text-zinc-500">
          KeyRelay · Apache-2.0 · Secrets you share destroy themselves.
        </footer>
      </body>
    </html>
  );
}

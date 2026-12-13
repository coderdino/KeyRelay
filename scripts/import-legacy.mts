import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import nextEnv from "@next/env";

// Load .env, .env.local, etc. with Next.js's own precedence, so secrets are encrypted
// with the same KEYRELAY_ENCRYPTION_KEY the app reads.
nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
const { db } = await import("../src/lib/db");
const { importLegacyVault } = await import("../src/lib/legacy-import");

// Usage: npm run import:legacy -- [path/to/keyrelay.sqlite]
// The legacy key comes from LEGACY_ENCRYPTION_KEY (the old app's hex KEYRELAY_ENCRYPTION_KEY)
// or, for development installs, the auto-generated <db>.dev-key file next to the database.
const dbPath = resolve(process.argv[2] ?? process.env.KEYRELAY_DB_PATH ?? "data/keyrelay.sqlite");
if (!existsSync(dbPath)) {
  console.error(`Legacy database not found: ${dbPath}`);
  process.exit(1);
}
const keyFile = `${dbPath}.dev-key`;
const keyHex = process.env.LEGACY_ENCRYPTION_KEY ?? (existsSync(keyFile) ? readFileSync(keyFile, "utf8").trim() : "");
if (!keyHex) {
  console.error("Set LEGACY_ENCRYPTION_KEY to the old app's hex KEYRELAY_ENCRYPTION_KEY.");
  process.exit(1);
}

try {
  const { accounts, secrets, skipped } = await importLegacyVault(dbPath, keyHex);
  console.log(`Imported ${accounts} account(s) and ${secrets} secret(s) from ${dbPath}.`);
  if (skipped.length) console.log(`Skipped (already in the new database): ${skipped.join(", ")}`);
} finally {
  await db.$disconnect();
}

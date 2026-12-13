import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  generateMasterKey,
  hashPassword,
  verifyPassword,
} from "@/lib/crypto";
import { decryptShare, encryptForShare } from "@/lib/share-crypto";

describe("vault encryption", () => {
  it("round-trips and produces a fresh IV each time", () => {
    const a = encryptSecret("sk-live-123", "user1:OPENAI_API_KEY");
    const b = encryptSecret("sk-live-123", "user1:OPENAI_API_KEY");
    expect(a).not.toEqual(b);
    expect(a).not.toContain("sk-live-123");
    expect(decryptSecret(a, "user1:OPENAI_API_KEY")).toBe("sk-live-123");
  });

  it("rejects ciphertext moved to another user or name", () => {
    const ct = encryptSecret("value", "user1:A");
    expect(() => decryptSecret(ct, "user2:A")).toThrow();
    expect(() => decryptSecret(ct, "user1:B")).toThrow();
  });

  it("rejects tampered ciphertext", () => {
    const [v, iv, tag, ct] = encryptSecret("value", "u:A").split(":");
    const flipped = Buffer.from(ct, "base64");
    flipped[0] ^= 1;
    expect(() => decryptSecret([v, iv, tag, flipped.toString("base64")].join(":"), "u:A")).toThrow();
  });
});

describe("passwords and keys", () => {
  it("verifies scrypt hashes", async () => {
    const hash = await hashPassword("correct horse");
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("wrong horse", hash)).toBe(false);
  });

  it("generates prefixed high-entropy master keys", () => {
    const key = generateMasterKey();
    expect(key).toMatch(/^kr_[A-Za-z0-9_-]{43}$/);
    expect(generateMasterKey()).not.toBe(key);
  });
});

describe("share encryption", () => {
  it("round-trips with the fragment key and fails with any other key", async () => {
    const { key, ...payload } = await encryptForShare("hello 👋 teammate");
    expect(await decryptShare(payload, key)).toBe("hello 👋 teammate");
    const other = await encryptForShare("x");
    await expect(decryptShare(payload, other.key)).rejects.toThrow();
  });
});

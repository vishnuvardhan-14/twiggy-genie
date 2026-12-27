import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeCartFingerprint,
  generateOpaqueToken,
  hashPassword,
  sha256Buffer,
  verifyPassword,
} from "../../src/utils/crypto";

describe("crypto utilities", () => {
  it("hashes and verifies passwords with scrypt", async () => {
    const hash = await hashPassword("StrongPass!123");
    assert.ok(hash.startsWith("pw:scrypt:"));
    assert.equal(await verifyPassword("StrongPass!123", hash), true);
    assert.equal(await verifyPassword("WrongPass!123", hash), false);
    assert.equal(await verifyPassword("StrongPass!123", null), false);
    assert.equal(await verifyPassword("StrongPass!123", "external|subject"), false);
  });

  it("generates distinct opaque tokens with 32-byte SHA-256 digests", () => {
    const t1 = generateOpaqueToken("tg");
    const t2 = generateOpaqueToken("tg");
    assert.notEqual(t1, t2);
    assert.ok(t1.startsWith("tg_"));

    const h1 = sha256Buffer(t1);
    const h2 = sha256Buffer(t2);
    assert.equal(h1.length, 32);
    assert.equal(h2.length, 32);
    assert.equal(h1.equals(h2), false);
  });

  it("computes deterministic cart fingerprint independent of item order", () => {
    const f1 = computeCartFingerprint("R001", [
      { dishId: "D0002", quantity: 1, unitPriceInr: 180 },
      { dishId: "D0001", quantity: 2, unitPriceInr: 150 },
    ]);
    const f2 = computeCartFingerprint("R001", [
      { dishId: "D0001", quantity: 2, unitPriceInr: 150 },
      { dishId: "D0002", quantity: 1, unitPriceInr: 180 },
    ]);
    const fChangedQty = computeCartFingerprint("R001", [
      { dishId: "D0001", quantity: 3, unitPriceInr: 150 },
      { dishId: "D0002", quantity: 1, unitPriceInr: 180 },
    ]);
    const fChangedPrice = computeCartFingerprint("R001", [
      { dishId: "D0001", quantity: 2, unitPriceInr: 160 },
      { dishId: "D0002", quantity: 1, unitPriceInr: 180 },
    ]);

    assert.equal(f1.length, 32);
    assert.equal(f1.equals(f2), true);
    assert.equal(f1.equals(fChangedQty), false);
    assert.equal(f1.equals(fChangedPrice), false);
  });
});

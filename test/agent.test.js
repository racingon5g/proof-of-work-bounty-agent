import { test } from "node:test";
import assert from "node:assert/strict";
import { sha256Hex, proofMemo } from "../src/agent.js";

test("sha256Hex is deterministic and 64 hex chars", () => {
  const a = sha256Hex("honest work");
  assert.equal(a, sha256Hex("honest work"));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, sha256Hex("different work"));
});

test("proofMemo fits Stellar 28-byte text memo limit", () => {
  const memo = proofMemo("any work product, however long ".repeat(50));
  assert.ok(Buffer.byteLength(memo, "utf8") <= 28);
  assert.ok(memo.startsWith("proof:"));
});

test("proofMemo changes when work changes (tamper-evident)", () => {
  assert.notEqual(proofMemo("payout $0"), proofMemo("payout $100"));
});

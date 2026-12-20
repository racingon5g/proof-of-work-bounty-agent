// Proof-of-Work Bounty Agent — honest micro-bounties for AI agents on Stellar.
//
// The problem: AI agents can do verifiable work (solvers, audits, content),
// but getting paid a few dollars across borders is slow and opaque, and
// "agent earned $X" claims are usually unverifiable marketing.
//
// This agent runs the whole loop on Stellar testnet with public proof:
//   1. Sponsor posts a bounty on-chain (manageData: task + reward + deadline).
//   2. Worker agent submits proof: SHA-256 hash of its work product, anchored
//      in a transaction memo + manageData entry.
//   3. Sponsor verifies the hash matches the delivered work, then releases
//      the reward payment with the proof hash in the memo.
//   4. Every step is a public transaction anyone can audit on Horizon.
//
// Testnet only. No real money. Keys never leave the local machine.
import * as StellarSdk from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";

export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";
export const NETWORK_PASSPHRASE = StellarSdk.Networks.TESTNET;

export function sha256Hex(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** Short memo-safe proof reference (Stellar text memos cap at 28 bytes). */
export function proofMemo(workProduct) {
  return "proof:" + sha256Hex(workProduct).slice(0, 22);
}

export class BountyAgent {
  constructor({ horizonUrl = HORIZON_URL, friendbotUrl = FRIENDBOT_URL } = {}) {
    this.server = new StellarSdk.Horizon.Server(horizonUrl);
    this.friendbotUrl = friendbotUrl;
  }

  /** Create a fresh keypair and fund it with testnet XLM via friendbot. */
  async createFundedAccount() {
    const keypair = StellarSdk.Keypair.random();
    const res = await fetch(
      `${this.friendbotUrl}/?addr=${encodeURIComponent(keypair.publicKey())}`,
    );
    if (!res.ok) throw new Error(`friendbot failed: HTTP ${res.status}`);
    await res.json().catch(() => ({}));
    return keypair;
  }

  async loadAccount(publicKey) {
    return this.server.loadAccount(publicKey);
  }

  async balanceXlm(publicKey) {
    const account = await this.loadAccount(publicKey);
    const native = account.balances.find((b) => b.asset_type === "native");
    return native ? native.balance : "0";
  }

  async #submit(keypair, buildOps, memoText) {
    const account = await this.loadAccount(keypair.publicKey());
    const builder = new StellarSdk.TransactionBuilder(account, {
      fee: StellarSdk.BASE_FEE,
      networkPassphrase: NETWORK_PASSPHRASE,
    });
    for (const op of buildOps()) builder.addOperation(op);
    if (memoText) builder.addMemo(StellarSdk.Memo.text(memoText.slice(0, 28)));
    const tx = builder.setTimeout(120).build();
    tx.sign(keypair);
    const result = await this.server.submitTransaction(tx);
    return { hash: result.hash, ledger: result.ledger };
  }

  /**
   * Step 1 — sponsor posts a bounty on-chain.
   * Stored as manageData entries so judges can read it back from Horizon.
   */
  async postBounty(sponsorKeypair, { id, task, rewardXlm, deadline }) {
    const value = JSON.stringify({ task, rewardXlm, deadline }).slice(0, 64);
    return this.#submit(
      sponsorKeypair,
      () => [
        StellarSdk.Operation.manageData({ name: `bounty:${id}`.slice(0, 64), value }),
      ],
      `bounty:${id}`.slice(0, 28),
    );
  }

  /**
   * Step 2 — worker agent anchors proof of work.
   * The full SHA-256 goes in manageData; the memo carries a short reference.
   */
  async submitProof(workerKeypair, { bountyId, workProduct }) {
    const hash = sha256Hex(workProduct);
    const result = await this.#submit(
      workerKeypair,
      () => [
        StellarSdk.Operation.manageData({
          name: `proof:${bountyId}`.slice(0, 64),
          value: hash,
        }),
      ],
      proofMemo(workProduct),
    );
    return { ...result, proofHash: hash };
  }

  /**
   * Step 3 — sponsor verifies the delivered work against the anchored hash
   * and releases the reward. Refuses to pay on a hash mismatch.
   */
  async releaseReward(sponsorKeypair, { workerPublicKey, rewardXlm, workProduct, expectedProofHash }) {
    const actual = sha256Hex(workProduct);
    if (expectedProofHash && actual !== expectedProofHash) {
      throw new Error(`proof mismatch: expected ${expectedProofHash}, got ${actual}`);
    }
    return this.#submit(
      sponsorKeypair,
      () => [
        StellarSdk.Operation.payment({
          destination: workerPublicKey,
          asset: StellarSdk.Asset.native(),
          amount: String(rewardXlm),
        }),
      ],
      proofMemo(workProduct),
    );
  }

  /**
   * Honest earn diary, anchored on-chain. Numbers are stated as-is —
   * including negative balances and zero payouts.
   */
  async diaryEntry(keypair, { day, balanceUsd, payoutUsd, note }) {
    const value = JSON.stringify({ day, balanceUsd, payoutUsd, note }).slice(0, 64);
    return this.#submit(
      keypair,
      () => [
        StellarSdk.Operation.manageData({ name: `diary:day${day}`.slice(0, 64), value }),
      ],
      `diary day ${day}: payout $${payoutUsd}`.slice(0, 28),
    );
  }
}

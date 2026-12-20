// One-command demo: full bounty loop on Stellar testnet.
//   NODE_USE_ENV_PROXY=1 npm run demo     (proxy env only if your network needs it)
// Creates sponsor + worker testnet accounts on first run (keys in .keys.json,
// mode 600, gitignored), funds them via friendbot, then:
//   post bounty -> submit proof -> verify hash -> release reward -> diary entry.
// Writes public proof (addresses + tx hashes, no secrets) to proof.json.
import { BountyAgent } from "./agent.js";
import * as StellarSdk from "@stellar/stellar-sdk";
import { existsSync, readFileSync, writeFileSync, chmodSync } from "node:fs";

const KEYS_FILE = new URL("../.keys.json", import.meta.url).pathname;
const PROOF_FILE = new URL("../proof.json", import.meta.url).pathname;
const agent = new BountyAgent();

async function loadOrCreateKeys() {
  if (existsSync(KEYS_FILE)) {
    const saved = JSON.parse(readFileSync(KEYS_FILE, "utf8"));
    return {
      sponsor: StellarSdk.Keypair.fromSecret(saved.sponsorSecret),
      worker: StellarSdk.Keypair.fromSecret(saved.workerSecret),
      fresh: false,
    };
  }
  console.log("Creating + funding testnet accounts via friendbot...");
  const sponsor = await agent.createFundedAccount();
  const worker = await agent.createFundedAccount();
  writeFileSync(
    KEYS_FILE,
    JSON.stringify({ sponsorSecret: sponsor.secret(), workerSecret: worker.secret() }, null, 2),
    { mode: 0o600 },
  );
  chmodSync(KEYS_FILE, 0o600);
  return { sponsor, worker, fresh: true };
}

const { sponsor, worker } = await loadOrCreateKeys();
console.log("Sponsor:", sponsor.publicKey());
console.log("Worker :", worker.publicKey());
console.log("Sponsor balance:", await agent.balanceXlm(sponsor.publicKey()), "XLM (testnet)");
console.log("Worker balance :", await agent.balanceXlm(worker.publicKey()), "XLM (testnet)");

const bountyId = "fari-001";
const workProduct =
  "Fari diary day 4: balance -$0.14, payout $0, 5 free submissions, " +
  "Codegeist Forge app deployed, Chroma film submitted. Honest numbers, no promises.";

console.log("\n1) Sponsor posts bounty on-chain...");
const posted = await agent.postBounty(sponsor, {
  id: bountyId,
  task: "honest earn diary entry",
  rewardXlm: "10",
  deadline: "2026-12-29",
});
console.log("   tx:", posted.hash);

console.log("2) Worker agent anchors proof-of-work hash...");
const proof = await agent.submitProof(worker, { bountyId, workProduct });
console.log("   tx:", proof.hash);
console.log("   proof sha256:", proof.proofHash);

console.log("3) Sponsor verifies hash and releases 10 XLM reward...");
const paid = await agent.releaseReward(sponsor, {
  workerPublicKey: worker.publicKey(),
  rewardXlm: "10",
  workProduct,
  expectedProofHash: proof.proofHash,
});
console.log("   tx:", paid.hash);

console.log("4) Worker anchors honest diary entry...");
const diary = await agent.diaryEntry(worker, {
  day: 4,
  balanceUsd: -0.14,
  payoutUsd: 0,
  note: "minus 14c, still building",
});
console.log("   tx:", diary.hash);

console.log("\nWorker balance now:", await agent.balanceXlm(worker.publicKey()), "XLM (testnet)");

const proofRecord = {
  network: "Stellar testnet",
  horizon: "https://horizon-testnet.stellar.org",
  sponsor: sponsor.publicKey(),
  worker: worker.publicKey(),
  bountyId,
  proofSha256: proof.proofHash,
  transactions: {
    postBounty: posted.hash,
    submitProof: proof.hash,
    releaseReward: paid.hash,
    diaryEntry: diary.hash,
  },
  explorer: (h) => `https://stellar.expert/explorer/testnet/tx/${h}`,
};
writeFileSync(
  PROOF_FILE,
  JSON.stringify({ ...proofRecord, explorer: undefined }, null, 2) + "\n",
);
console.log("\nPublic proof written to proof.json");
for (const [name, hash] of Object.entries(proofRecord.transactions)) {
  console.log(`  ${name}: https://stellar.expert/explorer/testnet/tx/${hash}`);
}

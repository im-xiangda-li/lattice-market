import assert from "node:assert/strict";
import { PQEnforcedPolicy, createLatticeMarketPlugin } from "../src/index.mjs";
import { MLDSA44_PARAMS, generateAgentPQIdentity } from "../../pq-crypto/src/index.mjs";

console.log("[hedera-plugin] Running Hedera Agent Kit v4 Plugin & PQEnforcedPolicy tests...");

const policy = new PQEnforcedPolicy({
  requirePQCounterparty: true,
  blockLegacySettlementAfterCutover: true,
  maxSpendHbar: 2.0,
  bilateralThresholdHbar: 1.0,
});

// 1. Blocks LEGACY_ECDSA seller
const legacyBlock = policy.shouldBlockPreToolCall("latticemarket_fund_escrow", {
  sellerAgentId: 3,
  sellerEns: "seller-legacy.latticemarket2026.eth",
  sellerAuthMode: "LEGACY_ECDSA",
  priceHbar: 0.12,
});
assert.equal(legacyBlock.blocked, true);
assert.equal(legacyBlock.code, "POLICY_LEGACY_COUNTERPARTY_REJECTED");

// 2. Allows PQ_ENFORCED seller within budget
const pqAllow = policy.shouldBlockPreToolCall("latticemarket_fund_escrow", {
  sellerAgentId: 2,
  sellerEns: "seller-pq.latticemarket2026.eth",
  sellerAuthMode: "PQ_ENFORCED",
  priceHbar: 0.1,
});
assert.equal(pqAllow.blocked, false);

// 3. Blocks over-budget spend
const overCap = policy.shouldBlockPreToolCall("latticemarket_fund_escrow", {
  sellerAgentId: 2,
  sellerEns: "seller-pq.latticemarket2026.eth",
  sellerAuthMode: "PQ_ENFORCED",
  priceHbar: 3.5,
});
assert.equal(overCap.blocked, true);
assert.equal(overCap.code, "POLICY_MAX_SPEND_EXCEEDED");

// 4. Blocks classical downgrade on PQ_ENFORCED verifier
const qdayDowngrade = policy.shouldBlockPreToolCall("latticemarket_settle_escrow", {
  settlementPath: "LEGACY_ECDSA",
  verifierAuthMode: "PQ_ENFORCED",
  priceHbar: 0.1,
  hasBuyerPqSignature: false,
});
assert.equal(qdayDowngrade.blocked, true);
assert.equal(qdayDowngrade.code, "POLICY_LEGACY_AUTHORITY_REVOKED");

// 5. Enforces bilateral threshold >= 1.0 HBAR
const bilateralBlock = policy.shouldBlockPreToolCall("latticemarket_settle_escrow", {
  settlementPath: "PQ_ENFORCED",
  verifierAuthMode: "PQ_ENFORCED",
  priceHbar: 1.25,
  hasBuyerPqSignature: false,
});
assert.equal(bilateralBlock.blocked, true);
assert.equal(bilateralBlock.code, "POLICY_BILATERAL_PQ_SIGNATURE_REQUIRED");

// 6. Blocks degenerate t1=0 ML-DSA-44 key at policy boundary
const validKey = generateAgentPQIdentity();
const degeneratePk = new Uint8Array(MLDSA44_PARAMS.PK_SIZE);
degeneratePk.set(validKey.publicKey.subarray(0, 32), 0);
const degBlock = policy.shouldBlockPreToolCall("latticemarket_register_pq_key", {
  publicKeyBytes: degeneratePk,
});
assert.equal(degBlock.blocked, true);
assert.equal(degBlock.code, "POLICY_DEGENERATE_PQ_KEY_REJECTED");

// 7. Plugin tool evaluation
const plugin = createLatticeMarketPlugin({ policy });
const tools = plugin.tools();
assert.equal(tools.length, 3);
const evalResult = await tools[0].execute({
  offers: [
    { agentId: 3, ensName: "seller-legacy.eth", authMode: "LEGACY_ECDSA", quotedPriceHbar: 0.12 },
    { agentId: 2, ensName: "seller-pq.eth", authMode: "PQ_ENFORCED", quotedPriceHbar: 0.15 },
  ],
});
assert.equal(evalResult.selected.ensName, "seller-pq.eth");
assert.equal(evalResult.rejected.length, 1);

console.log("[hedera-plugin] ALL 7 POLICY & PLUGIN CHECKS PASSED.");

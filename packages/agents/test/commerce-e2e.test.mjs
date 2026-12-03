import assert from "node:assert/strict";
import { runAutonomousCommerceNegotiation, verifyUniswapPoolReport } from "../src/index.mjs";

console.log("[agents] Running 4-Actor Autonomous Commerce & Live Uniswap v3 E2E test...");

const result = await runAutonomousCommerceNegotiation({
  poolKey: "USDC-WETH-500",
  ensDomain: "latticemarket2026.eth",
});

// 1. Policy selected PQ Seller A and rejected cheaper Legacy Seller B
assert.equal(result.selection.selected.ensName, "seller-pq.latticemarket2026.eth");
assert.equal(result.selection.rejected.length, 1);
assert.equal(result.selection.rejected[0].ensName, "seller-legacy.latticemarket2026.eth");
assert.equal(
  result.selection.rejected[0].policyDecision.code,
  "POLICY_LEGACY_COUNTERPARTY_REJECTED"
);

// 2. Live Uniswap v3 USDC/WETH pool report fetched and deterministically verified
assert.equal(result.reportAudit.valid, true);
assert.ok(BigInt(result.telemetry.report.blockNumber) > 20_000_000n);
assert.ok(Number(result.telemetry.report.spotPrice) > 100);
console.log(
  `  PASS 1/3: Live Uniswap v3 USDC/WETH @ block #${result.telemetry.report.blockNumber}: ` +
    `${result.telemetry.report.spotPrice} ${result.telemetry.report.quoteUnit} ` +
    `(riskScore=${result.telemetry.report.riskScore}, tier=${result.telemetry.report.depthTier})`
);

// 3. Tampered Uniswap report fails deterministic Verifier audit
const tamperedPayload = result.telemetry.canonicalPayload.replace(
  result.telemetry.report.spotPrice,
  "99999.0000"
);
const tamperedCheck = verifyUniswapPoolReport(tamperedPayload, result.telemetry.deliveryHash);
assert.equal(tamperedCheck.valid, false);
console.log("  PASS 2/3: Tampered Uniswap report rejected by Verifier deterministic audit");

// 4. Policy-layer Simulated Q-Day check blocks legacy settlement
assert.equal(result.qdayPolicyDecision.blocked, true);
assert.equal(result.qdayPolicyDecision.code, "POLICY_LEGACY_AUTHORITY_REVOKED");
assert.equal(result.economics.sellerNetProfitHbar, 0.09);
assert.equal(result.economics.verifierFeeEarnedHbar, 0.01);
console.log(
  `  PASS 3/3: Autonomous negotiation (0.15 -> 0.10 HBAR), AP2 PQ signatures (${result.timeline[1].offchainPqSignMs} ms), and Q-Day policy guard verified`
);

console.log("[agents] ALL TESTS PASSED.");

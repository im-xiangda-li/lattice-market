import { keccak256, toBytes } from "viem";
import {
  generateAgentPQIdentity,
  signMLDSA44,
  verifyMLDSA44,
} from "../../pq-crypto/src/index.mjs";
import {
  PQEnforcedPolicy,
  createLatticeMarketPlugin,
} from "../../hedera-plugin/src/index.mjs";
import {
  canonicalizeJson,
  fetchUniswapPoolIntelligence,
  verifyUniswapPoolReport,
} from "./uniswap-telemetry.mjs";

/**
 * Runs the off-chain 4-actor autonomous commerce negotiation, AP2 PQ mandate signing,
 * live Uniswap v3 intelligence delivery, Verifier audit, and policy-level Q-Day check.
 *
 * Returns all cryptographic artifacts needed for on-chain Hedera HSCS / Base Sepolia
 * settlement and Hedera HCS audit publishing.
 */
export async function runAutonomousCommerceNegotiation({
  buyer = null,
  sellerPq = null,
  sellerLegacy = null,
  verifier = null,
  poolKey = "USDC-WETH-500",
  ensDomain = "latticemarket2026.eth",
  offeredPriceHbar = 0.15,
  legacyUndercutHbar = 0.12,
  counterOfferHbar = 0.1,
  verifierFeeHbar = 0.01,
  rpcUrl = undefined,
} = {}) {
  const timeline = [];
  const policy = new PQEnforcedPolicy({
    requirePQCounterparty: true,
    blockLegacySettlementAfterCutover: true,
    maxSpendHbar: 5.0,
    bilateralThresholdHbar: 1.0,
  });
  const plugin = createLatticeMarketPlugin({ policy });
  const evaluateOffersTool = plugin
    .tools()
    .find((t) => t.method === "latticemarket_evaluate_offers");

  // Ensure PQ identities exist for PQ-enforced actors (pure JS, ~2ms each)
  const buyerAgent = buyer || {
    agentId: 1,
    role: "BUYER",
    ensName: `buyer.${ensDomain}`,
    authMode: "PQ_ENFORCED",
    pq: generateAgentPQIdentity(),
  };
  const sellerPqAgent = sellerPq || {
    agentId: 2,
    role: "SELLER",
    ensName: `seller-pq.${ensDomain}`,
    authMode: "PQ_ENFORCED",
    floorPriceHbar: 0.08,
    quotedPriceHbar: offeredPriceHbar,
    pq: generateAgentPQIdentity(),
  };
  const sellerLegacyAgent = sellerLegacy || {
    agentId: 3,
    role: "SELLER",
    ensName: `seller-legacy.${ensDomain}`,
    authMode: "LEGACY_ECDSA",
    quotedPriceHbar: legacyUndercutHbar,
    pq: null,
  };
  const verifierAgent = verifier || {
    agentId: 4,
    role: "VERIFIER",
    ensName: `verifier.${ensDomain}`,
    authMode: "PQ_ENFORCED",
    feeHbar: verifierFeeHbar,
    pq: generateAgentPQIdentity(),
  };

  // Phase 1: Discovery & Risk-Aware Provider Selection via PQEnforcedPolicy
  const selection = await evaluateOffersTool.execute({
    offers: [
      {
        agentId: sellerLegacyAgent.agentId,
        ensName: sellerLegacyAgent.ensName,
        authMode: sellerLegacyAgent.authMode,
        quotedPriceHbar: sellerLegacyAgent.quotedPriceHbar,
      },
      {
        agentId: sellerPqAgent.agentId,
        ensName: sellerPqAgent.ensName,
        authMode: sellerPqAgent.authMode,
        quotedPriceHbar: sellerPqAgent.quotedPriceHbar,
      },
    ],
  });

  if (!selection.selected || selection.selected.ensName !== sellerPqAgent.ensName) {
    throw new Error("Expected PQEnforcedPolicy to select Seller Agent A and reject legacy seller");
  }

  timeline.push({
    phase: "DISCOVERY_AND_POLICY_FILTER",
    selectedSeller: selection.selected.ensName,
    rejectedSellers: selection.rejected.map((r) => ({
      ensName: r.ensName,
      quotedPriceHbar: r.quotedPriceHbar,
      reason: r.policyDecision.reason,
    })),
  });

  // Phase 2: Autonomous Negotiation (0.15 -> 0.10 HBAR; Seller floor = 0.08 HBAR)
  const sellerFloor = sellerPqAgent.floorPriceHbar ?? 0.08;
  const accepted = counterOfferHbar >= sellerFloor;
  if (!accepted) {
    throw new Error(`Counter-offer ${counterOfferHbar} HBAR below Seller floor ${sellerFloor}`);
  }
  const sellerNetHbar = Number((counterOfferHbar - verifierFeeHbar).toFixed(6));

  const ap2Mandate = {
    standard: "AP2-PQ-MANDATE/v1",
    intent: {
      serviceType: "UNISWAP_V3_POOL_RISK_INTELLIGENCE",
      poolKey,
      requiredAuthMode: "PQ_ENFORCED",
      maxBudgetHbar: counterOfferHbar,
    },
    cart: {
      buyerEns: buyerAgent.ensName,
      sellerEns: sellerPqAgent.ensName,
      verifierEns: verifierAgent.ensName,
      initialQuoteHbar: offeredPriceHbar,
      negotiatedPriceHbar: counterOfferHbar,
      verifierFeeHbar,
      sellerNetRevenueHbar: sellerNetHbar,
    },
    payment: {
      settlementRail: "HEDERA_HSCS_PQ_ESCROW",
      releaseCondition: "ML_DSA_44_VERIFIER_ATTESTATION",
      nonce: Date.now(),
    },
  };

  const canonicalMandate = canonicalizeJson(ap2Mandate);
  const agreementHash = keccak256(toBytes(canonicalMandate));

  const tSign0 = performance.now();
  const buyerMandateSig = signMLDSA44(buyerAgent.pq.secretKey, agreementHash);
  const sellerCounterSig = signMLDSA44(sellerPqAgent.pq.secretKey, agreementHash);
  const offchainSignMs = Number((performance.now() - tSign0).toFixed(2));

  const buyerSigValid = verifyMLDSA44(
    buyerAgent.pq.publicKey,
    agreementHash,
    buyerMandateSig.signature
  );
  const sellerSigValid = verifyMLDSA44(
    sellerPqAgent.pq.publicKey,
    agreementHash,
    sellerCounterSig.signature
  );
  if (!buyerSigValid || !sellerSigValid) {
    throw new Error("Off-chain AP2 ML-DSA-44 bilateral mandate verification failed");
  }

  timeline.push({
    phase: "NEGOTIATION_AND_AP2_MANDATE",
    initialQuoteHbar: offeredPriceHbar,
    negotiatedPriceHbar: counterOfferHbar,
    sellerNetRevenueHbar: sellerNetHbar,
    verifierFeeHbar,
    agreementHash,
    offchainPqSignMs: offchainSignMs,
    onchainGasCost: 0,
  });

  // Phase 3: Seller A queries live Uniswap v3 pool state and signs PQ Delivery Receipt
  const telemetry = await fetchUniswapPoolIntelligence(poolKey, { rpcUrl });
  const deliveryReceipt = {
    schema: "latticemarket.delivery-receipt.v1",
    agreementHash,
    deliveryHash: telemetry.deliveryHash,
    sellerEns: sellerPqAgent.ensName,
    poolKey: telemetry.report.poolKey,
    blockNumber: telemetry.report.blockNumber,
    spotPrice: telemetry.report.spotPrice,
    riskScore: telemetry.report.riskScore,
  };
  const receiptDigest = keccak256(toBytes(canonicalizeJson(deliveryReceipt)));
  const sellerReceiptSig = signMLDSA44(sellerPqAgent.pq.secretKey, receiptDigest);

  timeline.push({
    phase: "UNISWAP_DELIVERY_AND_PQ_RECEIPT",
    poolLabel: telemetry.report.poolLabel,
    blockNumber: telemetry.report.blockNumber,
    spotPrice: telemetry.report.spotPrice,
    quoteUnit: telemetry.report.quoteUnit,
    depthTier: telemetry.report.depthTier,
    riskScore: telemetry.report.riskScore,
    deliveryHash: telemetry.deliveryHash,
    receiptDigest,
  });

  // Phase 4: Verifier Agent audits deliverable determinism + Buyer/Seller ML-DSA-44 signatures
  const reportAudit = verifyUniswapPoolReport(telemetry.canonicalPayload, telemetry.deliveryHash);
  const receiptSigValid = verifyMLDSA44(
    sellerPqAgent.pq.publicKey,
    receiptDigest,
    sellerReceiptSig.signature
  );

  if (!reportAudit.valid || !receiptSigValid) {
    throw new Error(
      `Verifier audit rejected delivery: report=${reportAudit.valid} (${reportAudit.reason || "ok"}), sig=${receiptSigValid}`
    );
  }

  // Phase 5: Policy-layer Simulated Q-Day check (classical ECDSA downgrade blocked pre-chain)
  const qdayPolicyDecision = policy.shouldBlockPreToolCall("latticemarket_settle_escrow", {
    settlementPath: "LEGACY_ECDSA",
    verifierAuthMode: verifierAgent.authMode,
    priceHbar: counterOfferHbar,
    hasBuyerPqSignature: false,
  });

  timeline.push({
    phase: "VERIFIER_AUDIT_PASSED",
    reportValid: reportAudit.valid,
    buyerMandatePqVerified: buyerSigValid,
    sellerReceiptPqVerified: receiptSigValid,
    qdayPolicyGuard: qdayPolicyDecision,
  });

  return {
    actors: {
      buyer: buyerAgent,
      sellerPq: sellerPqAgent,
      sellerLegacy: sellerLegacyAgent,
      verifier: verifierAgent,
    },
    selection,
    ap2Mandate,
    canonicalMandate,
    agreementHash,
    buyerMandateSig,
    sellerCounterSig,
    telemetry,
    deliveryReceipt,
    receiptDigest,
    sellerReceiptSig,
    reportAudit,
    qdayPolicyDecision,
    economics: {
      grossPriceHbar: counterOfferHbar,
      sellerExternalRevenueHbar: counterOfferHbar,
      sellerVerificationCostHbar: verifierFeeHbar,
      sellerNetProfitHbar: sellerNetHbar,
      verifierFeeEarnedHbar: verifierFeeHbar,
    },
    timeline,
  };
}

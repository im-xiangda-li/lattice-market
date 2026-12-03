import {
  Client,
  AccountId,
  PrivateKey,
  TopicCreateTransaction,
  TopicMessageSubmitTransaction,
  AccountCreateTransaction,
  Hbar,
} from "@hashgraph/sdk";
import { z } from "zod";
import { validateNonDegeneratePublicKey } from "../../pq-crypto/src/index.mjs";

export const DEFAULT_HEDERA_MIRROR_URL = "https://testnet.mirrornode.hedera.com";

function stripHexPrefix(hex) {
  return String(hex || "").replace(/^0x/i, "");
}

/**
 * Resolves a Hedera native Account ID (0.0.xxxxxx) and current tinybar balance
 * for any EVM 0x... address via the public Hedera Mirror Node REST API.
 */
export async function resolveHederaAccountFromEvm(
  evmAddress,
  mirrorBaseUrl = DEFAULT_HEDERA_MIRROR_URL
) {
  const cleanAddr = evmAddress.toLowerCase();
  const res = await fetch(`${mirrorBaseUrl}/api/v1/accounts/${cleanAddr}`);
  if (!res.ok) {
    throw new Error(
      `Mirror Node lookup failed for ${evmAddress}: HTTP ${res.status} ${res.statusText}`
    );
  }
  const data = await res.json();
  return {
    accountId: data.account,
    evmAddress: data.evm_address || cleanAddr,
    balanceTinybars: BigInt(data.balance?.balance ?? 0),
    balanceHbar: Number(data.balance?.balance ?? 0) / 1e8,
    keyType: data.key?._type || "UNKNOWN",
  };
}

/**
 * Fetches ordered consensus messages from a Hedera Consensus Service (HCS) topic
 * via the public Mirror Node REST API.
 */
export async function fetchHcsTopicMessages(
  topicId,
  mirrorBaseUrl = DEFAULT_HEDERA_MIRROR_URL,
  limit = 25
) {
  const res = await fetch(
    `${mirrorBaseUrl}/api/v1/topics/${encodeURIComponent(topicId)}/messages?limit=${limit}&order=asc`
  );
  if (!res.ok) {
    throw new Error(`Mirror Node HCS fetch failed for ${topicId}: HTTP ${res.status}`);
  }
  const data = await res.json();
  return (data.messages || []).map((m) => {
    const rawText = Buffer.from(m.message, "base64").toString("utf8");
    let parsed = rawText;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      // keep raw string if non-JSON
    }
    return {
      topicId: m.topic_id,
      sequenceNumber: Number(m.sequence_number),
      consensusTimestamp: m.consensus_timestamp,
      runningHash: m.running_hash,
      payload: parsed,
    };
  });
}

/**
 * Creates a Hedera Testnet SDK client using an ECDSA operator key and resolved Account ID.
 */
export function createHederaTestnetClient(operatorAccountId, ecdsaPrivateKeyHex) {
  const client = Client.forTestnet();
  const key = PrivateKey.fromStringECDSA(stripHexPrefix(ecdsaPrivateKeyHex));
  client.setOperator(AccountId.fromString(operatorAccountId), key);
  return client;
}

/**
 * Creates a fresh Hedera Consensus Service (HCS) topic for fair-ordered commercial audit logging.
 */
export async function createHederaHcsTopic(
  operatorAccountId,
  ecdsaPrivateKeyHex,
  topicMemo = "LatticeMarket Post-Quantum Agent Commerce Audit Log"
) {
  const client = createHederaTestnetClient(operatorAccountId, ecdsaPrivateKeyHex);
  try {
    const tx = await new TopicCreateTransaction().setTopicMemo(topicMemo).execute(client);
    const receipt = await tx.getReceipt(client);
    const topicId = receipt.topicId.toString();
    return {
      topicId,
      transactionId: tx.transactionId.toString(),
      hashscanUrl: `https://hashscan.io/testnet/topic/${topicId}`,
    };
  } finally {
    client.close();
  }
}

/**
 * Submits a JSON commercial artifact commitment (AP2 mandate, delivery receipt, settlement,
 * or Simulated Q-Day rejection proof) to an HCS topic and returns consensus sequence metadata.
 */
export async function submitHederaHcsMessage(
  operatorAccountId,
  ecdsaPrivateKeyHex,
  topicId,
  payloadObject
) {
  const client = createHederaTestnetClient(operatorAccountId, ecdsaPrivateKeyHex);
  try {
    const messageJson =
      typeof payloadObject === "string" ? payloadObject : JSON.stringify(payloadObject);
    const tx = await new TopicMessageSubmitTransaction()
      .setTopicId(topicId)
      .setMessage(messageJson)
      .execute(client);
    const receipt = await tx.getReceipt(client);
    const seq = Number(receipt.topicSequenceNumber.toString());
    return {
      topicId,
      sequenceNumber: seq,
      transactionId: tx.transactionId.toString(),
      status: receipt.status.toString(),
      hashscanTopicUrl: `https://hashscan.io/testnet/topic/${topicId}`,
    };
  } finally {
    client.close();
  }
}

/**
 * Creates an independent EVM-aliased Hedera Testnet account funded with initialHbar,
 * giving each autonomous agent its own distinct Hedera account ID & EVM address.
 */
export async function createFundedHederaAgentAccount(
  operatorAccountId,
  operatorEcdsaPrivateKeyHex,
  initialHbar = 1.0
) {
  const client = createHederaTestnetClient(operatorAccountId, operatorEcdsaPrivateKeyHex);
  try {
    const newKey = PrivateKey.generateECDSA();
    const evmAddress = `0x${newKey.publicKey.toEvmAddress()}`;
    const tx = await new AccountCreateTransaction()
      .setECDSAKeyWithAlias(newKey.publicKey)
      .setInitialBalance(new Hbar(initialHbar))
      .execute(client);
    const receipt = await tx.getReceipt(client);
    const accountId = receipt.accountId.toString();
    return {
      accountId,
      evmAddress,
      privateKeyHex: `0x${newKey.toStringRaw()}`,
      initialHbar,
      transactionId: tx.transactionId.toString(),
      hashscanAccountUrl: `https://hashscan.io/testnet/account/${accountId}`,
    };
  } finally {
    client.close();
  }
}

/**
 * Hedera Agent Kit v4 Policy — PQEnforcedPolicy
 *
 * Implements the Agent Kit v4 Policy contract (`name`, `description`, `relevantTools`,
 * `shouldBlockPreToolCall`) to enforce post-quantum commerce guardrails before any
 * autonomous agent executes an escrow funding, key registration, or settlement call.
 */
export class PQEnforcedPolicy {
  constructor({
    requirePQCounterparty = true,
    blockLegacySettlementAfterCutover = true,
    maxSpendHbar = 5.0,
    bilateralThresholdHbar = 1.0,
  } = {}) {
    this.name = "PQEnforcedPolicy";
    this.description =
      "Blocks classical-only counterparties, post-cutover legacy settlement attempts, degenerate ML-DSA-44 keys, and unapproved high-value spends.";
    this.relevantTools = [
      "latticemarket_fund_escrow",
      "latticemarket_settle_escrow",
      "latticemarket_register_pq_key",
      "latticemarket_publish_hcs_audit",
    ];
    this.config = {
      requirePQCounterparty,
      blockLegacySettlementAfterCutover,
      maxSpendHbar,
      bilateralThresholdHbar,
    };
  }

  /**
   * Pre-tool-call policy evaluation hook (Hedera Agent Kit v4 convention).
   * Returns `{ blocked: boolean, reason?: string, code?: string }`.
   */
  shouldBlockPreToolCall(toolName, params = {}) {
    if (!this.relevantTools.includes(toolName)) {
      return { blocked: false };
    }

    if (toolName === "latticemarket_fund_escrow") {
      if (this.config.requirePQCounterparty && params.sellerAuthMode !== "PQ_ENFORCED") {
        return {
          blocked: true,
          code: "POLICY_LEGACY_COUNTERPARTY_REJECTED",
          reason: `Rejected seller ${params.sellerEns || params.sellerAgentId}: authMode=${params.sellerAuthMode} does not satisfy PQ_ENFORCED policy`,
        };
      }
      if (Number(params.priceHbar) > this.config.maxSpendHbar) {
        return {
          blocked: true,
          code: "POLICY_MAX_SPEND_EXCEEDED",
          reason: `Requested spend ${params.priceHbar} HBAR exceeds policy cap of ${this.config.maxSpendHbar} HBAR`,
        };
      }
    }

    if (toolName === "latticemarket_settle_escrow") {
      if (
        this.config.blockLegacySettlementAfterCutover &&
        params.settlementPath === "LEGACY_ECDSA" &&
        params.verifierAuthMode === "PQ_ENFORCED"
      ) {
        return {
          blocked: true,
          code: "POLICY_LEGACY_AUTHORITY_REVOKED",
          reason:
            "Blocked classical ECDSA settlement call: verifier agent is irreversibly PQ_ENFORCED",
        };
      }
      if (
        Number(params.priceHbar) >= this.config.bilateralThresholdHbar &&
        !params.hasBuyerPqSignature
      ) {
        return {
          blocked: true,
          code: "POLICY_BILATERAL_PQ_SIGNATURE_REQUIRED",
          reason: `Escrow value ${params.priceHbar} HBAR >= ${this.config.bilateralThresholdHbar} HBAR threshold requires bilateral Buyer + Verifier ML-DSA-44 signatures`,
        };
      }
    }

    if (toolName === "latticemarket_register_pq_key" && params.publicKeyBytes) {
      const check = validateNonDegeneratePublicKey(params.publicKeyBytes);
      if (!check.valid) {
        return {
          blocked: true,
          code: "POLICY_DEGENERATE_PQ_KEY_REJECTED",
          reason: `Rejected degenerate ML-DSA-44 key (SAFETY.md §3.1): only ${check.strongCount}/1024 coefficients exceed gamma2`,
        };
      }
    }

    return { blocked: false };
  }
}

/**
 * Hedera Agent Kit v4 Plugin — LatticeMarketPlugin
 *
 * Packages LatticeMarket's post-quantum discovery, mandate verification, HCS audit publishing,
 * and Mirror Node economic ledger queries as reusable Hedera Agent Kit v4 tools.
 */
export function createLatticeMarketPlugin({
  mirrorBaseUrl = DEFAULT_HEDERA_MIRROR_URL,
  policy = new PQEnforcedPolicy(),
} = {}) {
  return {
    name: "lattice-market-pq-commerce-plugin",
    version: "0.1.0",
    description:
      "Post-Quantum Verifiable Agent-to-Agent Commerce plugin for Hedera HSCS, HCS, and Mirror Node.",
    policies: [policy],
    tools() {
      return [
        {
          method: "latticemarket_evaluate_offers",
          name: "Evaluate PQ Agent Offers",
          description:
            "Scores discovered seller offers against PQEnforcedPolicy and selects the lowest-cost PQ_ENFORCED provider.",
          parameters: z.object({
            offers: z.array(
              z.object({
                agentId: z.union([z.number(), z.string()]),
                ensName: z.string(),
                authMode: z.enum(["LEGACY_ECDSA", "PQ_ENFORCED"]),
                quotedPriceHbar: z.number().positive(),
              })
            ),
          }),
          async execute(params) {
            const evaluated = params.offers.map((offer) => {
              const decision = policy.shouldBlockPreToolCall("latticemarket_fund_escrow", {
                sellerAgentId: offer.agentId,
                sellerEns: offer.ensName,
                sellerAuthMode: offer.authMode,
                priceHbar: offer.quotedPriceHbar,
              });
              return { ...offer, eligible: !decision.blocked, policyDecision: decision };
            });
            const eligible = evaluated
              .filter((o) => o.eligible)
              .sort((a, b) => a.quotedPriceHbar - b.quotedPriceHbar);
            return {
              selected: eligible[0] || null,
              rejected: evaluated.filter((o) => !o.eligible),
              policy: policy.name,
            };
          },
        },
        {
          method: "latticemarket_publish_hcs_audit",
          name: "Publish HCS Commercial Audit Event",
          description:
            "Appends a canonical post-quantum commercial commitment (Mandate, Delivery, Settlement, or Q-Day Defense) to a Hedera Consensus Service topic.",
          parameters: z.object({
            operatorAccountId: z.string(),
            ecdsaPrivateKeyHex: z.string(),
            topicId: z.string(),
            eventType: z.enum([
              "AP2_PQ_MANDATE",
              "UNISWAP_DELIVERY_RECEIPT",
              "PQ_SETTLEMENT_FINALIZED",
              "SIMULATED_QDAY_BLOCKED",
            ]),
            payload: z.record(z.any()),
          }),
          async execute(params) {
            const check = policy.shouldBlockPreToolCall("latticemarket_publish_hcs_audit", params);
            if (check.blocked) return { ok: false, ...check };
            return submitHederaHcsMessage(
              params.operatorAccountId,
              params.ecdsaPrivateKeyHex,
              params.topicId,
              {
                protocol: "LatticeMarket/v1",
                eventType: params.eventType,
                timestamp: new Date().toISOString(),
                ...params.payload,
              }
            );
          },
        },
        {
          method: "latticemarket_verify_mirror_ledger",
          name: "Verify Agent Ledger on Hedera Mirror Node",
          description:
            "Reads live account balances and HCS consensus messages from the Hedera Mirror Node REST API.",
          parameters: z.object({
            evmAddresses: z.array(z.string()),
            topicId: z.string().optional(),
          }),
          async execute(params) {
            const accounts = await Promise.all(
              params.evmAddresses.map((addr) => resolveHederaAccountFromEvm(addr, mirrorBaseUrl))
            );
            const topicMessages = params.topicId
              ? await fetchHcsTopicMessages(params.topicId, mirrorBaseUrl)
              : [];
            return { accounts, topicMessages };
          },
        },
      ];
    },
  };
}

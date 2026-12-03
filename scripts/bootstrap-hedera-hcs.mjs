import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, http, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  createHederaHcsTopic,
  submitHederaHcsMessage,
  resolveHederaAccountFromEvm,
  fetchHcsTopicMessages,
} from "../packages/hedera-plugin/src/index.mjs";
import { REPO_ROOT } from "./deploy-evm-stack.mjs";

const HEDERA_RPC_URL = process.env.HEDERA_RPC_URL || "https://testnet.hashio.io/api";

function loadDeployerPrivateKey() {
  if (process.env.DEPLOYER_PRIVATE_KEY) return process.env.DEPLOYER_PRIVATE_KEY.trim();
  const envFile = process.env.DEPLOYER_ENV_FILE;
  if (!envFile) throw new Error("Set DEPLOYER_PRIVATE_KEY or DEPLOYER_ENV_FILE");
  const lines = readFileSync(envFile, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^(?:TESTNET_DEPLOYER_PRIVATE_KEY|DEPLOYER_PRIVATE_KEY)=(.+)$/);
    if (m) return m[1].trim();
  }
  throw new Error("Private key not found in DEPLOYER_ENV_FILE");
}

async function main() {
  const pk = loadDeployerPrivateKey();
  const account = privateKeyToAccount(pk);

  const hederaChain = {
    id: 296,
    name: "Hedera Testnet",
    nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 },
    rpcUrls: { default: { http: [HEDERA_RPC_URL] } },
  };
  const transport = http(HEDERA_RPC_URL, { timeout: 60_000, retryCount: 2 });
  const publicClient = createPublicClient({ chain: hederaChain, transport });
  const walletClient = createWalletClient({ account, chain: hederaChain, transport });

  let info = await resolveHederaAccountFromEvm(account.address);
  console.log("[hedera-hcs] Operator account:", JSON.stringify({
    accountId: info.accountId,
    evmAddress: info.evmAddress,
    balanceHbar: info.balanceHbar,
    keyType: info.keyType,
  }));

  // If the account is still a hollow EVM alias account, send a 0-HBAR self-tx to finalize its ECDSA key on-chain
  if (info.keyType === "UNKNOWN" || !info.keyType.includes("ECDSA")) {
    console.log("[hedera-hcs] Finalizing hollow EVM account via minimal EVM self-transaction...");
    const initTx = await walletClient.sendTransaction({
      to: account.address,
      value: 0n,
      gas: 25_000n,
    });
    await publicClient.waitForTransactionReceipt({ hash: initTx });
    console.log(`  Hollow account finalized: ${initTx}. Waiting 5s for Mirror Node sync...`);
    await new Promise((r) => setTimeout(r, 5000));
    info = await resolveHederaAccountFromEvm(account.address);
    console.log(`  Updated keyType=${info.keyType}, balanceHbar=${info.balanceHbar}`);
  }

  // Create live Hedera Consensus Service (HCS) topic for LatticeMarket commercial audit log
  console.log("[hedera-hcs] Creating real Hedera HCS Topic...");
  const topic = await createHederaHcsTopic(
    info.accountId,
    pk,
    "LatticeMarket Post-Quantum Agent Commerce Audit Log (ETHGlobal 2026)"
  );
  console.log("  Created HCS Topic:", JSON.stringify(topic));

  // Load Base Sepolia proof to anchor cross-chain reference + publish canonical audit sequence
  const baseProofPath = path.join(REPO_ROOT, "deployments/base-sepolia.json");
  const baseProof = JSON.parse(readFileSync(baseProofPath, "utf8"));

  const events = [
    {
      protocol: "LatticeMarket/v1",
      eventType: "AP2_PQ_MANDATE",
      network: "hedera-testnet-hcs",
      ensDomain: "latticemarket2026.eth",
      buyerEns: "buyer.latticemarket2026.eth",
      sellerEns: "seller-pq.latticemarket2026.eth",
      verifierEns: "verifier.latticemarket2026.eth",
      rejectedLegacySeller: "seller-legacy.latticemarket2026.eth",
      negotiatedPriceHbar: 0.1,
      sellerNetRevenueHbar: 0.09,
      verifierFeeHbar: 0.01,
      pqAlgorithm: "NIST-FIPS-204-ML-DSA-44",
    },
    {
      protocol: "LatticeMarket/v1",
      eventType: "UNISWAP_DELIVERY_RECEIPT",
      poolLabel: baseProof.uniswapReport.poolLabel,
      poolAddress: baseProof.uniswapReport.poolAddress,
      ethereumBlock: baseProof.uniswapReport.blockNumber,
      spotPrice: baseProof.uniswapReport.spotPrice,
      quoteUnit: baseProof.uniswapReport.quoteUnit,
      depthTier: baseProof.uniswapReport.depthTier,
      riskScore: baseProof.uniswapReport.riskScore,
    },
    {
      protocol: "LatticeMarket/v1",
      eventType: "PQ_SETTLEMENT_FINALIZED",
      standbyChain: "base-sepolia",
      settleWithPqTx: baseProof.liveTransactions.settleWithPQ.txHash,
      settleGasUsed: baseProof.gasBenchmarks.settleWithPQ,
      verifierPkBlob: baseProof.pkBlobs.verifierPq.address,
      verifierCodeHash: baseProof.pkBlobs.verifierPq.codeHash,
    },
    {
      protocol: "LatticeMarket/v1",
      eventType: "SIMULATED_QDAY_BLOCKED",
      disclaimer: "Simulated compromised classical secp256k1 key — not physical quantum cryptanalysis",
      classicalControlOutcome: "DRAINED",
      classicalDrainTx: baseProof.liveTransactions.classicalQDayDrain.txHash,
      pqEscrowOutcome: "BLOCKED_LEGACY_AUTHORITY_REVOKED",
      pqBlockedTx: baseProof.liveTransactions.pqQDayBlocked.txHash,
    },
  ];

  const submitted = [];
  for (const ev of events) {
    const res = await submitHederaHcsMessage(info.accountId, pk, topic.topicId, ev);
    submitted.push({ eventType: ev.eventType, ...res });
    console.log(`  HCS seq #${res.sequenceNumber} [${ev.eventType}] -> ${res.transactionId}`);
  }

  console.log("[hedera-hcs] Waiting 5s for Hedera Mirror Node indexing of HCS messages...");
  await new Promise((r) => setTimeout(r, 5000));
  const mirrorMessages = await fetchHcsTopicMessages(topic.topicId);
  console.log(`  Mirror Node verified ${mirrorMessages.length} consensus messages on topic ${topic.topicId}`);

  const afterBal = await publicClient.getBalance({ address: account.address });
  const hcsOutput = {
    network: "Hedera Testnet",
    chainId: 296,
    operatorAccountId: info.accountId,
    operatorEvmAddress: account.address,
    remainingBalanceHbar: formatEther(afterBal),
    topicId: topic.topicId,
    topicCreateTxId: topic.transactionId,
    hashscanTopicUrl: topic.hashscanUrl,
    mirrorNodeTopicApi: `https://testnet.mirrornode.hedera.com/api/v1/topics/${topic.topicId}/messages`,
    submittedMessages: submitted,
    mirrorVerifiedCount: mirrorMessages.length,
    createdAt: new Date().toISOString(),
  };

  mkdirSync(path.join(REPO_ROOT, "deployments"), { recursive: true });
  writeFileSync(path.join(REPO_ROOT, "deployments/hedera-hcs.json"), JSON.stringify(hcsOutput, null, 2));
  console.log(`[hedera-hcs] Saved live HCS audit proof (remaining HBAR: ${hcsOutput.remainingBalanceHbar})`);
}

main().catch((err) => {
  console.error("[hedera-hcs] ERROR:", err);
  process.exit(1);
});

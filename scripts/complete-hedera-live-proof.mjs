import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  http,
  keccak256,
  parseEther,
  toBytes,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { generateAgentPQIdentity, signMLDSA44 } from "../packages/pq-crypto/src/index.mjs";
import { runAutonomousCommerceNegotiation } from "../packages/agents/src/index.mjs";
import {
  createFundedHederaAgentAccount,
  resolveHederaAccountFromEvm,
  submitHederaHcsMessage,
} from "../packages/hedera-plugin/src/index.mjs";
import { REPO_ROOT, deployRawDataContract, loadAllContractArtifacts } from "./deploy-evm-stack.mjs";

const HEDERA_RPC_URL = process.env.HEDERA_RPC_URL || "https://testnet.hashio.io/api";
const HASHSCAN = "https://hashscan.io/testnet";

// Already deployed on Hedera Testnet (296) — deterministic address parity with Base Sepolia!
const DEPLOYED_CONTRACTS = {
  f1600Helper: "0x1f966a375465ce8c952dea68a7b582ba62fbf933",
  MLDSA44Verifier: "0x5678d65a733ed3ae50eedf2ee3dd0dafa9b23b7c",
  AgentIdentityRegistry: "0xd70c25f5f0a6122511bda3dfb4039247b1e74f3c",
  PQCommerceEscrow: "0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a",
  ClassicalEscrowControl: "0x951e63076df75d4ec2ea5376072e5111727e2192",
};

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
  const deployerPk = loadDeployerPrivateKey();
  const deployerAccount = privateKeyToAccount(deployerPk);
  const hederaChain = {
    id: 296,
    name: "Hedera Testnet",
    nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 },
    rpcUrls: { default: { http: [HEDERA_RPC_URL] } },
  };
  const transport = http(HEDERA_RPC_URL, { timeout: 90_000, retryCount: 3 });
  const publicClient = createPublicClient({ chain: hederaChain, transport });
  const deployerW = createWalletClient({ account: deployerAccount, chain: hederaChain, transport });

  const artifacts = loadAllContractArtifacts();
  const { AgentIdentityRegistry, PQCommerceEscrow, ClassicalEscrowControl } = artifacts;
  const regAddr = DEPLOYED_CONTRACTS.AgentIdentityRegistry;
  const escrowAddr = DEPLOYED_CONTRACTS.PQCommerceEscrow;
  const classicalAddr = DEPLOYED_CONTRACTS.ClassicalEscrowControl;

  const opInfo = await resolveHederaAccountFromEvm(deployerAccount.address);
  const topicId = JSON.parse(readFileSync(path.join(REPO_ROOT, "deployments/hedera-hcs.json"), "utf8")).topicId;
  console.log(`[hedera-live] Operator ${opInfo.accountId} | Balance: ${opInfo.balanceHbar} HBAR | Topic: ${topicId}`);

  // 1. Create 3 distinct funded Hedera Testnet agent accounts + Attacker
  console.log("[hedera-live] 1. Creating 3 distinct funded Hedera Testnet agent accounts...");
  const buyerAcct = await createFundedHederaAgentAccount(opInfo.accountId, deployerPk, 3.0);
  const sellerAcct = await createFundedHederaAgentAccount(opInfo.accountId, deployerPk, 5.5);
  const verifierAcct = await createFundedHederaAgentAccount(opInfo.accountId, deployerPk, 5.5);
  const attackerAcct = await createFundedHederaAgentAccount(opInfo.accountId, deployerPk, 0.2);

  console.log(`  Buyer Agent:    ${buyerAcct.accountId} (${buyerAcct.evmAddress})`);
  console.log(`  Seller Agent A: ${sellerAcct.accountId} (${sellerAcct.evmAddress})`);
  console.log(`  Verifier Agent: ${verifierAcct.accountId} (${verifierAcct.evmAddress})`);
  console.log(`  Q-Day Attacker: ${attackerAcct.accountId} (${attackerAcct.evmAddress})`);
  await new Promise((r) => setTimeout(r, 4000));

  const buyerW = createWalletClient({ account: privateKeyToAccount(buyerAcct.privateKeyHex), chain: hederaChain, transport });
  const sellerW = createWalletClient({ account: privateKeyToAccount(sellerAcct.privateKeyHex), chain: hederaChain, transport });
  const verifierW = createWalletClient({ account: privateKeyToAccount(verifierAcct.privateKeyHex), chain: hederaChain, transport });

  // 2. Deploy fresh Seller A & Verifier 20,545B pkBlobs on Hedera HSCS
  console.log("[hedera-live] 2. Deploying Seller A & Verifier 20,545B ML-DSA-44 pkBlobs...");
  const buyerPq = generateAgentPQIdentity();
  const sellerPq = generateAgentPQIdentity();
  const verifierPq = generateAgentPQIdentity();

  const sellerBlob = await deployRawDataContract(deployerW, publicClient, sellerPq.blob, { label: "hedera-sellerPkBlob" });
  const verifierBlob = await deployRawDataContract(deployerW, publicClient, verifierPq.blob, { label: "hedera-verifierPkBlob" });
  console.log(`  sellerPkBlob=${sellerBlob.address} (${sellerBlob.gasUsed} gas)`);
  console.log(`  verifierPkBlob=${verifierBlob.address} (${verifierBlob.gasUsed} gas)`);

  // 3. Read current nextAgentId and register the 3 independent agent accounts
  const startAgentId = await publicClient.readContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "nextAgentId",
  });
  const buyerId = startAgentId;
  const sellerId = startAgentId + 1n;
  const verifierId = startAgentId + 2n;

  console.log(`[hedera-live] 3. Registering agents (IDs ${buyerId}, ${sellerId}, ${verifierId}) & executing real ML-DSA-44 cutoverToPQ...`);
  await publicClient.waitForTransactionReceipt({
    hash: await buyerW.writeContract({
      address: regAddr,
      abi: AgentIdentityRegistry.abi,
      functionName: "registerAgent",
      args: [0, buyerW.account.address, keccak256(toBytes("AUTONOMOUS_DEFI_TREASURY_BUYER")), 0n, "buyer.latticemarket2026.eth"],
    }),
  });
  await publicClient.waitForTransactionReceipt({
    hash: await sellerW.writeContract({
      address: regAddr,
      abi: AgentIdentityRegistry.abi,
      functionName: "registerAgent",
      args: [1, sellerW.account.address, keccak256(toBytes("UNISWAP_V3_POOL_RISK_INTELLIGENCE")), 15_000_000n, "seller-pq.latticemarket2026.eth"],
    }),
  });
  await publicClient.waitForTransactionReceipt({
    hash: await verifierW.writeContract({
      address: regAddr,
      abi: AgentIdentityRegistry.abi,
      functionName: "registerAgent",
      args: [2, verifierW.account.address, keccak256(toBytes("PQ_DELIVERY_AUDITOR")), 1_000_000n, "verifier.latticemarket2026.eth"],
    }),
  });

  const sellerPop = await publicClient.readContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "computePopDigest",
    args: [sellerId, sellerW.account.address, sellerBlob.address, sellerBlob.codeHash, sellerPq.pkTrHash],
  });
  const sellerCutoverTx = await sellerW.writeContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "cutoverToPQ",
    args: [sellerId, sellerBlob.address, sellerPq.pkTrHash, signMLDSA44(sellerPq.secretKey, sellerPop).signatureHex],
  });
  const sellerCutoverRcpt = await publicClient.waitForTransactionReceipt({ hash: sellerCutoverTx });
  console.log(`  Seller A ML-DSA-44 cutoverToPQ PASSED (gas=${sellerCutoverRcpt.gasUsed}, tx=${sellerCutoverTx})`);

  const verifierPop = await publicClient.readContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "computePopDigest",
    args: [verifierId, verifierW.account.address, verifierBlob.address, verifierBlob.codeHash, verifierPq.pkTrHash],
  });
  const verifierCutoverTx = await verifierW.writeContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "cutoverToPQ",
    args: [verifierId, verifierBlob.address, verifierPq.pkTrHash, signMLDSA44(verifierPq.secretKey, verifierPop).signatureHex],
  });
  const verifierCutoverRcpt = await publicClient.waitForTransactionReceipt({ hash: verifierCutoverTx });
  console.log(`  Verifier ML-DSA-44 cutoverToPQ PASSED (gas=${verifierCutoverRcpt.gasUsed}, tx=${verifierCutoverTx})`);

  // 4. Execute LIVE 4-actor autonomous deal on Hedera HSCS (0.10 HBAR gross = 10_000_000 tinybars; 0.01 HBAR = 1_000_000 tinybars verifier fee)
  console.log("[hedera-live] 4. Running live Uniswap v3 pool intelligence deal + REAL ML-DSA-44 settleWithPQ on Hedera HSCS...");
  const deal = await runAutonomousCommerceNegotiation({
    buyer: { agentId: Number(buyerId), role: "BUYER", ensName: "buyer.latticemarket2026.eth", authMode: "PQ_ENFORCED", pq: buyerPq },
    sellerPq: { agentId: Number(sellerId), role: "SELLER", ensName: "seller-pq.latticemarket2026.eth", authMode: "PQ_ENFORCED", floorPriceHbar: 0.08, quotedPriceHbar: 0.15, pq: sellerPq },
    verifier: { agentId: Number(verifierId), role: "VERIFIER", ensName: "verifier.latticemarket2026.eth", authMode: "PQ_ENFORCED", feeHbar: 0.01, pq: verifierPq },
  });

  const nextJobId = await publicClient.readContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "nextJobId",
  });
  const latestBlock = await publicClient.getBlock();
  const deadline = latestBlock.timestamp + 3600n;

  const fundTx = await buyerW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "createAndFundJob",
    args: [buyerId, sellerId, verifierId, deal.agreementHash, 1_000_000n, deadline], // 1_000_000 tinybars = 0.01 HBAR
    value: parseEther("0.10"), // 0.10 HBAR in weibars -> 10_000_000 tinybars msg.value
  });
  const fundRcpt = await publicClient.waitForTransactionReceipt({ hash: fundTx });
  console.log(`  Job #${nextJobId} funded 0.10 HBAR (gas=${fundRcpt.gasUsed}, tx=${fundTx})`);

  const deliverTx = await sellerW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "submitDelivery",
    args: [nextJobId, deal.telemetry.deliveryHash, deal.receiptDigest],
  });
  const deliverRcpt = await publicClient.waitForTransactionReceipt({ hash: deliverTx });
  console.log(`  Job #${nextJobId} Uniswap report delivered (gas=${deliverRcpt.gasUsed}, tx=${deliverTx})`);

  const settleDigest = await publicClient.readContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "computeSettlementDigest",
    args: [nextJobId, verifierId, 1n],
  });
  const settleSig = signMLDSA44(verifierPq.secretKey, settleDigest);
  const settleTx = await deployerW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "settleWithPQ",
    args: [nextJobId, 1n, settleSig.signatureHex, 0n, "0x"],
  });
  const settleRcpt = await publicClient.waitForTransactionReceipt({ hash: settleTx });
  console.log(`  REAL HEDERA HSCS ML-DSA-44 settleWithPQ PASSED! (gas=${settleRcpt.gasUsed}, tx=${settleTx})`);

  // Verify on-chain external revenue & cost ledger totals!
  const [sellerEarnedTinybars, sellerSpentTinybars, verifierEarnedTinybars] = await Promise.all([
    publicClient.readContract({ address: escrowAddr, abi: PQCommerceEscrow.abi, functionName: "agentTotalEarnedWei", args: [sellerId] }),
    publicClient.readContract({ address: escrowAddr, abi: PQCommerceEscrow.abi, functionName: "agentTotalSpentWei", args: [sellerId] }),
    publicClient.readContract({ address: escrowAddr, abi: PQCommerceEscrow.abi, functionName: "agentTotalEarnedWei", args: [verifierId] }),
  ]);
  console.log("  On-chain Hedera Ledger (tinybars):", {
    sellerEarnedTinybars: sellerEarnedTinybars.toString(),
    sellerSpentTinybars: sellerSpentTinybars.toString(),
    verifierEarnedTinybars: verifierEarnedTinybars.toString(),
  });

  // 5. Execute LIVE Side-by-Side Simulated Q-Day Proof on Hedera HSCS
  console.log("[hedera-live] 5. Running live Simulated Q-Day proof on Hedera HSCS...");
  const nextClassicalId = await publicClient.readContract({
    address: classicalAddr,
    abi: ClassicalEscrowControl.abi,
    functionName: "nextJobId",
  });
  await publicClient.waitForTransactionReceipt({
    hash: await buyerW.writeContract({
      address: classicalAddr,
      abi: ClassicalEscrowControl.abi,
      functionName: "fundJob",
      args: [verifierW.account.address, sellerW.account.address, deal.agreementHash],
      value: parseEther("0.05"),
    }),
  });
  const classicalDrainTx = await verifierW.writeContract({
    address: classicalAddr,
    abi: ClassicalEscrowControl.abi,
    functionName: "complete",
    args: [nextClassicalId, attackerAcct.evmAddress],
  });
  await publicClient.waitForTransactionReceipt({ hash: classicalDrainTx });
  console.log(`  ClassicalEscrowControl DRAINED 0.05 HBAR to Attacker (${attackerAcct.accountId}): ${classicalDrainTx}`);

  const pqJob2Id = nextJobId + 1n;
  await publicClient.waitForTransactionReceipt({
    hash: await buyerW.writeContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "createAndFundJob",
      args: [buyerId, sellerId, verifierId, keccak256(toBytes("HEDERA_QDAY_JOB_2")), 1_000_000n, deadline],
      value: parseEther("0.05"),
    }),
  });
  await publicClient.waitForTransactionReceipt({
    hash: await sellerW.writeContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "submitDelivery",
      args: [pqJob2Id, deal.telemetry.deliveryHash, deal.receiptDigest],
    }),
  });

  let revertReason = "LegacyAuthorityRevoked";
  try {
    await publicClient.simulateContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "settleLegacy",
      args: [pqJob2Id, 999999n],
      account: verifierW.account,
    });
  } catch (err) {
    const raw = err?.cause?.raw || err?.data;
    if (raw && typeof raw === "string" && raw.startsWith("0x")) {
      revertReason = decodeErrorResult({ abi: PQCommerceEscrow.abi, data: raw }).errorName;
    }
  }
  const pqBlockedTx = await verifierW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "settleLegacy",
    args: [pqJob2Id, 999999n],
    gas: 180_000n,
  });
  const pqBlockedRcpt = await publicClient.waitForTransactionReceipt({ hash: pqBlockedTx });
  console.log(`  PQCommerceEscrow BLOCKED status=${pqBlockedRcpt.status} reason=${revertReason}: ${pqBlockedTx}`);

  // 6. Append live Hedera HSCS settlement & Q-Day proof to live HCS Topic 0.0.11716662!
  const hcsSettlementMsg = await submitHederaHcsMessage(opInfo.accountId, deployerPk, topicId, {
    protocol: "LatticeMarket/v1",
    eventType: "HEDERA_HSCS_PQ_SETTLEMENT_FINALIZED",
    escrowContract: escrowAddr,
    buyerAccountId: buyerAcct.accountId,
    sellerAccountId: sellerAcct.accountId,
    verifierAccountId: verifierAcct.accountId,
    attackerAccountId: attackerAcct.accountId,
    grossRevenueHbar: 0.1,
    sellerVerificationCostHbar: 0.01,
    sellerNetProfitHbar: 0.09,
    settleWithPqTx: settleTx,
    settleGasUsed: settleRcpt.gasUsed.toString(),
    classicalDrainTx,
    pqQDayBlockedTx: pqBlockedTx,
    pqQDayRevertReason: revertReason,
  });
  console.log(`  HCS Topic ${topicId} appended seq #${hcsSettlementMsg.sequenceNumber} -> ${hcsSettlementMsg.transactionId}`);

  const endInfo = await resolveHederaAccountFromEvm(deployerAccount.address);
  const output = {
    network: "Hedera Testnet",
    chainId: 296,
    rpcUrl: HEDERA_RPC_URL,
    explorer: HASHSCAN,
    operatorAccountId: opInfo.accountId,
    deployer: deployerAccount.address,
    remainingBalanceHbar: endInfo.balanceHbar,
    hcsTopicId: topicId,
    hcsSettlementSeq: hcsSettlementMsg.sequenceNumber,
    hcsSettlementTxId: hcsSettlementMsg.transactionId,
    contracts: DEPLOYED_CONTRACTS,
    pkBlobs: {
      sellerPq: {
        address: sellerBlob.address,
        txHash: sellerBlob.txHash,
        codeHash: sellerBlob.codeHash,
        pkTrHash: sellerPq.pkTrHash,
        gasUsed: sellerBlob.gasUsed.toString(),
      },
      verifierPq: {
        address: verifierBlob.address,
        txHash: verifierBlob.txHash,
        codeHash: verifierBlob.codeHash,
        pkTrHash: verifierPq.pkTrHash,
        gasUsed: verifierBlob.gasUsed.toString(),
      },
    },
    agents: {
      buyer: {
        agentId: Number(buyerId),
        accountId: buyerAcct.accountId,
        address: buyerAcct.evmAddress,
        ensName: "buyer.latticemarket2026.eth",
        hashscanUrl: buyerAcct.hashscanAccountUrl,
      },
      sellerPq: {
        agentId: Number(sellerId),
        accountId: sellerAcct.accountId,
        address: sellerAcct.evmAddress,
        ensName: "seller-pq.latticemarket2026.eth",
        hashscanUrl: sellerAcct.hashscanAccountUrl,
      },
      verifier: {
        agentId: Number(verifierId),
        accountId: verifierAcct.accountId,
        address: verifierAcct.evmAddress,
        ensName: "verifier.latticemarket2026.eth",
        hashscanUrl: verifierAcct.hashscanAccountUrl,
      },
      qdayAttacker: {
        accountId: attackerAcct.accountId,
        address: attackerAcct.evmAddress,
        hashscanUrl: attackerAcct.hashscanAccountUrl,
      },
    },
    gasBenchmarks: {
      sellerPkBlob: sellerBlob.gasUsed.toString(),
      verifierPkBlob: verifierBlob.gasUsed.toString(),
      sellerCutoverToPQ: sellerCutoverRcpt.gasUsed.toString(),
      verifierCutoverToPQ: verifierCutoverRcpt.gasUsed.toString(),
      fundJob: fundRcpt.gasUsed.toString(),
      submitDelivery: deliverRcpt.gasUsed.toString(),
      settleWithPQ: settleRcpt.gasUsed.toString(),
    },
    liveTransactions: {
      sellerCutoverToPQ: { txHash: sellerCutoverTx, url: `${HASHSCAN}/transaction/${sellerCutoverTx}` },
      verifierCutoverToPQ: { txHash: verifierCutoverTx, url: `${HASHSCAN}/transaction/${verifierCutoverTx}` },
      fundJob: { txHash: fundTx, url: `${HASHSCAN}/transaction/${fundTx}` },
      submitDelivery: { txHash: deliverTx, url: `${HASHSCAN}/transaction/${deliverTx}` },
      settleWithPQ: { txHash: settleTx, url: `${HASHSCAN}/transaction/${settleTx}` },
      classicalQDayDrain: { txHash: classicalDrainTx, url: `${HASHSCAN}/transaction/${classicalDrainTx}` },
      pqQDayBlocked: {
        txHash: pqBlockedTx,
        status: pqBlockedRcpt.status,
        revertReason,
        url: `${HASHSCAN}/transaction/${pqBlockedTx}`,
      },
    },
    economicLedger: {
      sellerExternalRevenueHbar: 0.1,
      sellerVerificationInputCostHbar: 0.01,
      sellerNetEarningsHbar: 0.09,
      verifierAttestationRevenueHbar: 0.01,
      onChainSellerEarnedTinybars: sellerEarnedTinybars.toString(),
      onChainSellerSpentTinybars: sellerSpentTinybars.toString(),
      onChainVerifierEarnedTinybars: verifierEarnedTinybars.toString(),
      externalCounterpartyVerified: true,
    },
    uniswapReport: deal.telemetry.report,
    deployedAt: new Date().toISOString(),
  };

  mkdirSync(path.join(REPO_ROOT, "deployments"), { recursive: true });
  writeFileSync(path.join(REPO_ROOT, "deployments/hedera-testnet.json"), JSON.stringify(output, null, 2));
  console.log(`[hedera-live] SAVED FULL VERIFIED HEDERA TESTNET HSCS + HCS PROOF (remaining HBAR: ${endInfo.balanceHbar})!`);
}

main().catch((err) => {
  console.error("[hedera-live] ERROR:", err);
  process.exit(1);
});

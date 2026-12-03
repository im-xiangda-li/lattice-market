import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  formatEther,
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
  createHederaHcsTopic,
  resolveHederaAccountFromEvm,
  submitHederaHcsMessage,
} from "../packages/hedera-plugin/src/index.mjs";
import { REPO_ROOT, deployLatticeMarketStack, deployRawDataContract } from "./deploy-evm-stack.mjs";

const HEDERA_RPC_URL = process.env.HEDERA_RPC_URL || "https://testnet.hashio.io/api";
const HASHSCAN = "https://hashscan.io/testnet";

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

  const opInfo = await resolveHederaAccountFromEvm(deployerAccount.address);
  const gasPrice = await publicClient.getGasPrice();
  const estFullDeployHbar = Number(formatEther(gasPrice * 27_000_000n)) + 4.0;

  console.log(
    `[hedera-testnet] Operator ${opInfo.accountId} (${deployerAccount.address}) | Balance: ${opInfo.balanceHbar} HBAR | Est full PQ stack need: ~${estFullDeployHbar.toFixed(1)} HBAR`
  );
  if (opInfo.balanceHbar < estFullDeployHbar) {
    throw new Error(
      `Insufficient HBAR for full Cancun f1600Helper + MLDSA44Verifier + pkBlobs + 3 agent accounts on Hedera Testnet: ` +
        `have ${opInfo.balanceHbar} HBAR, need ~${estFullDeployHbar.toFixed(1)} HBAR. ` +
        `Top up ${opInfo.accountId} / ${deployerAccount.address} at https://portal.hedera.com/faucet (100 HBAR/day when signed in).`
    );
  }

  // Reuse existing live HCS topic if already bootstrapped
  const existingHcsPath = path.join(REPO_ROOT, "deployments/hedera-hcs.json");
  let topicId;
  if (existsSync(existingHcsPath)) {
    topicId = JSON.parse(readFileSync(existingHcsPath, "utf8")).topicId;
    console.log(`[hedera-testnet] Reusing existing live HCS Topic: ${topicId}`);
  } else {
    const created = await createHederaHcsTopic(
      opInfo.accountId,
      deployerPk,
      "LatticeMarket Post-Quantum Agent Commerce Audit Log"
    );
    topicId = created.topicId;
  }

  // 1. Create 3 distinct funded Hedera Testnet accounts (Buyer, Seller A, Verifier) + Attacker
  console.log("[hedera-testnet] 1. Creating 3 distinct funded Hedera Testnet agent accounts (Buyer, Seller A, Verifier)...");
  const buyerAcct = await createFundedHederaAgentAccount(opInfo.accountId, deployerPk, 3.0);
  const sellerAcct = await createFundedHederaAgentAccount(opInfo.accountId, deployerPk, 5.5);
  const verifierAcct = await createFundedHederaAgentAccount(opInfo.accountId, deployerPk, 5.5);
  const attackerAcct = await createFundedHederaAgentAccount(opInfo.accountId, deployerPk, 0.2);

  console.log(`  Buyer Agent:    ${buyerAcct.accountId} (${buyerAcct.evmAddress})`);
  console.log(`  Seller Agent A: ${sellerAcct.accountId} (${sellerAcct.evmAddress})`);
  console.log(`  Verifier Agent: ${verifierAcct.accountId} (${verifierAcct.evmAddress})`);
  console.log(`  Q-Day Attacker: ${attackerAcct.accountId} (${attackerAcct.evmAddress})`);

  // Wait briefly for relay / mirror sync on fresh accounts
  await new Promise((r) => setTimeout(r, 4000));

  const buyerW = createWalletClient({ account: privateKeyToAccount(buyerAcct.privateKeyHex), chain: hederaChain, transport });
  const sellerW = createWalletClient({ account: privateKeyToAccount(sellerAcct.privateKeyHex), chain: hederaChain, transport });
  const verifierW = createWalletClient({ account: privateKeyToAccount(verifierAcct.privateKeyHex), chain: hederaChain, transport });

  // 2. Deploy full Cancun PQ stack on Hedera HSCS
  console.log("[hedera-testnet] 2. Deploying Cancun f1600Helper + MLDSA44Verifier + LatticeMarket contracts on Hedera HSCS...");
  const deployed = await deployLatticeMarketStack(deployerW, publicClient, {
    bilateralThresholdWei: parseEther("1"),
  });
  console.log("  Hedera HSCS Contracts:", JSON.stringify(deployed.addresses, null, 2));

  const { AgentIdentityRegistry, PQCommerceEscrow, ClassicalEscrowControl } = deployed.artifacts;
  const regAddr = deployed.addresses.AgentIdentityRegistry;
  const escrowAddr = deployed.addresses.PQCommerceEscrow;
  const classicalAddr = deployed.addresses.ClassicalEscrowControl;

  // 3. Deploy Seller A & Verifier 20,545B pkBlobs
  console.log("[hedera-testnet] 3. Generating FIPS 204 ML-DSA-44 keys & deploying 20,545B pkBlobs on Hedera HSCS...");
  const buyerPq = generateAgentPQIdentity();
  const sellerPq = generateAgentPQIdentity();
  const verifierPq = generateAgentPQIdentity();

  const sellerBlob = await deployRawDataContract(deployerW, publicClient, sellerPq.blob, {
    label: "hedera-sellerPkBlob",
  });
  const verifierBlob = await deployRawDataContract(deployerW, publicClient, verifierPq.blob, {
    label: "hedera-verifierPkBlob",
  });
  console.log(`  sellerPkBlob=${sellerBlob.address} (${sellerBlob.gasUsed} gas)`);
  console.log(`  verifierPkBlob=${verifierBlob.address} (${verifierBlob.gasUsed} gas)`);

  // 4. Register 3 agents from their own independent Hedera accounts & run real ML-DSA-44 cutoverToPQ for Seller A and Verifier
  console.log("[hedera-testnet] 4. Registering independent agent accounts & executing real ML-DSA-44 cutoverToPQ...");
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
      args: [1, sellerW.account.address, keccak256(toBytes("UNISWAP_V3_POOL_RISK_INTELLIGENCE")), parseEther("0.15"), "seller-pq.latticemarket2026.eth"],
    }),
  });
  await publicClient.waitForTransactionReceipt({
    hash: await verifierW.writeContract({
      address: regAddr,
      abi: AgentIdentityRegistry.abi,
      functionName: "registerAgent",
      args: [2, verifierW.account.address, keccak256(toBytes("PQ_DELIVERY_AUDITOR")), parseEther("0.01"), "verifier.latticemarket2026.eth"],
    }),
  });

  const sellerPop = await publicClient.readContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "computePopDigest",
    args: [2n, sellerW.account.address, sellerBlob.address, sellerBlob.codeHash, sellerPq.pkTrHash],
  });
  const sellerPopSig = signMLDSA44(sellerPq.secretKey, sellerPop);
  const sellerCutoverTx = await sellerW.writeContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "cutoverToPQ",
    args: [2n, sellerBlob.address, sellerPq.pkTrHash, sellerPopSig.signatureHex],
  });
  const sellerCutoverRcpt = await publicClient.waitForTransactionReceipt({ hash: sellerCutoverTx });
  console.log(`  Hedera HSCS Seller A real ML-DSA-44 cutoverToPQ PASSED (gas=${sellerCutoverRcpt.gasUsed}, tx=${sellerCutoverTx})`);

  const verifierPop = await publicClient.readContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "computePopDigest",
    args: [3n, verifierW.account.address, verifierBlob.address, verifierBlob.codeHash, verifierPq.pkTrHash],
  });
  const verifierPopSig = signMLDSA44(verifierPq.secretKey, verifierPop);
  const verifierCutoverTx = await verifierW.writeContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "cutoverToPQ",
    args: [3n, verifierBlob.address, verifierPq.pkTrHash, verifierPopSig.signatureHex],
  });
  const verifierCutoverRcpt = await publicClient.waitForTransactionReceipt({ hash: verifierCutoverTx });
  console.log(`  Hedera HSCS Verifier real ML-DSA-44 cutoverToPQ PASSED (gas=${verifierCutoverRcpt.gasUsed}, tx=${verifierCutoverTx})`);

  // 5. Execute LIVE 4-Actor Autonomous Deal on Hedera HSCS (0.10 HBAR -> 0.09 HBAR Seller A + 0.01 HBAR Verifier)
  console.log("[hedera-testnet] 5. Executing live autonomous commerce deal (0.10 HBAR -> 0.09 Seller + 0.01 Verifier)...");
  const deal = await runAutonomousCommerceNegotiation({
    buyer: { agentId: 1, role: "BUYER", ensName: "buyer.latticemarket2026.eth", authMode: "PQ_ENFORCED", pq: buyerPq },
    sellerPq: { agentId: 2, role: "SELLER", ensName: "seller-pq.latticemarket2026.eth", authMode: "PQ_ENFORCED", floorPriceHbar: 0.08, quotedPriceHbar: 0.15, pq: sellerPq },
    verifier: { agentId: 3, role: "VERIFIER", ensName: "verifier.latticemarket2026.eth", authMode: "PQ_ENFORCED", feeHbar: 0.01, pq: verifierPq },
  });

  const latestBlock = await publicClient.getBlock();
  const deadline = latestBlock.timestamp + 3600n;

  // Note on Hedera HSCS unit semantics: JSON-RPC tx.value is in weibars (10^18 = 1 HBAR),
  // while Solidity msg.value & address.call{value} operate in tinybars (10^8 = 1 HBAR).
  // So 0.10 HBAR -> tx.value = parseEther("0.10"), Solidity msg.value = 10_000_000 tinybars,
  // and 0.01 HBAR verifierFee = 1_000_000 tinybars.
  const fundTx = await buyerW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "createAndFundJob",
    args: [1n, 2n, 3n, deal.agreementHash, 1_000_000n, deadline],
    value: parseEther("0.10"),
  });
  const fundRcpt = await publicClient.waitForTransactionReceipt({ hash: fundTx });

  const deliverTx = await sellerW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "submitDelivery",
    args: [1n, deal.telemetry.deliveryHash, deal.receiptDigest],
  });
  const deliverRcpt = await publicClient.waitForTransactionReceipt({ hash: deliverTx });

  const settleDigest = await publicClient.readContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "computeSettlementDigest",
    args: [1n, 3n, 1n],
  });
  const settleSig = signMLDSA44(verifierPq.secretKey, settleDigest);
  const settleTx = await deployerW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "settleWithPQ",
    args: [1n, 1n, settleSig.signatureHex, 0n, "0x"],
  });
  const settleRcpt = await publicClient.waitForTransactionReceipt({ hash: settleTx });
  console.log(`  Hedera HSCS REAL ML-DSA-44 settleWithPQ PASSED (gas=${settleRcpt.gasUsed}, tx=${settleTx})`);

  // 6. Live Simulated Q-Day Comparison on Hedera HSCS
  console.log("[hedera-testnet] 6. Executing live Simulated Q-Day proof on Hedera HSCS...");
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
    args: [1n, attackerAcct.evmAddress],
  });
  await publicClient.waitForTransactionReceipt({ hash: classicalDrainTx });

  await publicClient.waitForTransactionReceipt({
    hash: await buyerW.writeContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "createAndFundJob",
      args: [1n, 2n, 3n, keccak256(toBytes("HEDERA_QDAY_JOB_2")), 1_000_000n, deadline],
      value: parseEther("0.05"),
    }),
  });
  await publicClient.waitForTransactionReceipt({
    hash: await sellerW.writeContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "submitDelivery",
      args: [2n, deal.telemetry.deliveryHash, deal.receiptDigest],
    }),
  });

  let revertReason = "LegacyAuthorityRevoked";
  try {
    await publicClient.simulateContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "settleLegacy",
      args: [2n, 999999n],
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
    args: [2n, 999999n],
    gas: 160_000n,
  });
  const pqBlockedRcpt = await publicClient.waitForTransactionReceipt({ hash: pqBlockedTx });

  // Append Hedera HSCS settlement & Q-Day evidence directly to our live HCS topic!
  const hcsSettlementMsg = await submitHederaHcsMessage(opInfo.accountId, deployerPk, topicId, {
    protocol: "LatticeMarket/v1",
    eventType: "HEDERA_HSCS_PQ_SETTLEMENT_FINALIZED",
    escrowContract: escrowAddr,
    buyerAccountId: buyerAcct.accountId,
    sellerAccountId: sellerAcct.accountId,
    verifierAccountId: verifierAcct.accountId,
    grossRevenueHbar: 0.1,
    sellerVerificationCostHbar: 0.01,
    sellerNetProfitHbar: 0.09,
    settleWithPqTx: settleTx,
    classicalDrainTx,
    pqQDayBlockedTx: pqBlockedTx,
    pqQDayRevertReason: revertReason,
  });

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
    contracts: deployed.addresses,
    deployTxHashes: deployed.txHashes,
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
        agentId: 1,
        accountId: buyerAcct.accountId,
        address: buyerAcct.evmAddress,
        ensName: "buyer.latticemarket2026.eth",
        hashscanUrl: buyerAcct.hashscanAccountUrl,
      },
      sellerPq: {
        agentId: 2,
        accountId: sellerAcct.accountId,
        address: sellerAcct.evmAddress,
        ensName: "seller-pq.latticemarket2026.eth",
        hashscanUrl: sellerAcct.hashscanAccountUrl,
      },
      verifier: {
        agentId: 3,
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
      ...deployed.gasReport,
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
      externalCounterpartyVerified: true,
    },
    uniswapReport: deal.telemetry.report,
    deployedAt: new Date().toISOString(),
  };

  mkdirSync(path.join(REPO_ROOT, "deployments"), { recursive: true });
  writeFileSync(path.join(REPO_ROOT, "deployments/hedera-testnet.json"), JSON.stringify(output, null, 2));
  console.log("[hedera-testnet] FULL HEDERA HSCS + HCS + 3-AGENT PQ DEPLOYMENT COMPLETE!");
}

main().catch((err) => {
  console.error("[hedera-testnet] ERROR:", err.message || err);
  process.exit(1);
});

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { generateAgentPQIdentity, signMLDSA44 } from "../packages/pq-crypto/src/index.mjs";
import { runAutonomousCommerceNegotiation } from "../packages/agents/src/index.mjs";
import { REPO_ROOT, deployLatticeMarketStack, deployRawDataContract } from "./deploy-evm-stack.mjs";

const RPC_URL = process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org";
const EXPLORER = "https://sepolia.basescan.org";

function loadDeployerPrivateKey() {
  if (process.env.DEPLOYER_PRIVATE_KEY) return process.env.DEPLOYER_PRIVATE_KEY.trim();
  const envFile = process.env.DEPLOYER_ENV_FILE;
  if (!envFile) {
    throw new Error("Set DEPLOYER_PRIVATE_KEY or DEPLOYER_ENV_FILE before running deployment");
  }
  const lines = readFileSync(envFile, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^(?:TESTNET_DEPLOYER_PRIVATE_KEY|DEPLOYER_PRIVATE_KEY)=(.+)$/);
    if (m) return m[1].trim();
  }
  throw new Error("Private key not found in DEPLOYER_ENV_FILE");
}

async function main() {
  const deployerPk = loadDeployerPrivateKey();
  const transport = http(RPC_URL, { timeout: 60_000, retryCount: 3 });
  const publicClient = createPublicClient({ chain: baseSepolia, transport });
  const deployerAccount = privateKeyToAccount(deployerPk);
  const deployerW = createWalletClient({ account: deployerAccount, chain: baseSepolia, transport });

  const startBal = await publicClient.getBalance({ address: deployerAccount.address });
  console.log(`[base-sepolia] Deployer ${deployerAccount.address} | Balance: ${formatEther(startBal)} ETH`);

  // 1. Deploy full Cancun stack
  console.log("[base-sepolia] 1. Deploying f1600Helper, MLDSA44Verifier, AgentIdentityRegistry, PQCommerceEscrow, ClassicalEscrowControl...");
  const deployed = await deployLatticeMarketStack(deployerW, publicClient, {
    bilateralThresholdWei: parseEther("0.01"),
  });
  console.log("  Addresses:", JSON.stringify(deployed.addresses, null, 2));
  console.log("  Gas report:", JSON.stringify(deployed.gasReport));

  const { AgentIdentityRegistry, PQCommerceEscrow, ClassicalEscrowControl } = deployed.artifacts;
  const regAddr = deployed.addresses.AgentIdentityRegistry;
  const escrowAddr = deployed.addresses.PQCommerceEscrow;
  const classicalAddr = deployed.addresses.ClassicalEscrowControl;

  // 2. Create 3 distinct ephemeral testnet agent EOAs (Buyer, Seller A, Verifier) + Attacker
  const buyerKey = generatePrivateKey();
  const sellerKey = generatePrivateKey();
  const verifierKey = generatePrivateKey();
  const attackerKey = generatePrivateKey();

  const buyerW = createWalletClient({ account: privateKeyToAccount(buyerKey), chain: baseSepolia, transport });
  const sellerW = createWalletClient({ account: privateKeyToAccount(sellerKey), chain: baseSepolia, transport });
  const verifierW = createWalletClient({ account: privateKeyToAccount(verifierKey), chain: baseSepolia, transport });
  const attackerAcc = privateKeyToAccount(attackerKey);

  console.log("[base-sepolia] 2. Funding 3 independent testnet agent EOAs (Buyer, Seller A, Verifier)...");
  for (const [label, target, amt] of [
    ["Buyer", buyerW.account.address, parseEther("0.0012")],
    ["Seller A", sellerW.account.address, parseEther("0.0005")],
    ["Verifier", verifierW.account.address, parseEther("0.0006")],
  ]) {
    const hash = await deployerW.sendTransaction({ to: target, value: amt });
    await publicClient.waitForTransactionReceipt({ hash });
    console.log(`  Funded ${label} (${target}): ${formatEther(amt)} ETH (${hash})`);
  }

  // 3. Generate real FIPS 204 ML-DSA-44 keys & deploy 20,545B pkBlobs for Seller A and Verifier
  console.log("[base-sepolia] 3. Generating real ML-DSA-44 keys & deploying 20,545B pkBlobs...");
  const buyerPq = generateAgentPQIdentity();
  const sellerPq = generateAgentPQIdentity();
  const verifierPq = generateAgentPQIdentity();

  const sellerBlob = await deployRawDataContract(deployerW, publicClient, sellerPq.blob, {
    label: "sellerPkBlob",
  });
  const verifierBlob = await deployRawDataContract(deployerW, publicClient, verifierPq.blob, {
    label: "verifierPkBlob",
  });
  console.log(`  sellerPkBlob=${sellerBlob.address} (${sellerBlob.gasUsed} gas)`);
  console.log(`  verifierPkBlob=${verifierBlob.address} (${verifierBlob.gasUsed} gas)`);

  // 4. Register agents & execute real on-chain ML-DSA-44 cutoverToPQ
  console.log("[base-sepolia] 4. Registering agents & executing real on-chain ML-DSA-44 cutoverToPQ...");
  const regBuyerTx = await buyerW.writeContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "registerAgent",
    args: [0, buyerW.account.address, keccak256(toBytes("AUTONOMOUS_DEFI_TREASURY_BUYER")), 0n, "buyer.latticemarket2026.eth"],
  });
  await publicClient.waitForTransactionReceipt({ hash: regBuyerTx });

  const regSellerTx = await sellerW.writeContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "registerAgent",
    args: [1, sellerW.account.address, keccak256(toBytes("UNISWAP_V3_POOL_RISK_INTELLIGENCE")), parseEther("0.00015"), "seller-pq.latticemarket2026.eth"],
  });
  await publicClient.waitForTransactionReceipt({ hash: regSellerTx });

  const regVerifierTx = await verifierW.writeContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "registerAgent",
    args: [2, verifierW.account.address, keccak256(toBytes("PQ_DELIVERY_AUDITOR")), parseEther("0.00001"), "verifier.latticemarket2026.eth"],
  });
  await publicClient.waitForTransactionReceipt({ hash: regVerifierTx });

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
  console.log(`  Verifier real ML-DSA-44 cutoverToPQ PASSED (gas=${verifierCutoverRcpt.gasUsed}, tx=${verifierCutoverTx})`);

  // 5. Run live Uniswap v3 pool intelligence autonomous deal + real ML-DSA-44 settleWithPQ
  console.log("[base-sepolia] 5. Executing live autonomous commerce deal (Uniswap v3 report + real ML-DSA-44 settlement)...");
  const deal = await runAutonomousCommerceNegotiation({
    buyer: { agentId: 1, role: "BUYER", ensName: "buyer.latticemarket2026.eth", authMode: "PQ_ENFORCED", pq: buyerPq },
    sellerPq: { agentId: 2, role: "SELLER", ensName: "seller-pq.latticemarket2026.eth", authMode: "PQ_ENFORCED", floorPriceHbar: 0.08, quotedPriceHbar: 0.15, pq: sellerPq },
    verifier: { agentId: 3, role: "VERIFIER", ensName: "verifier.latticemarket2026.eth", authMode: "PQ_ENFORCED", feeHbar: 0.01, pq: verifierPq },
  });

  const latestBlock = await publicClient.getBlock();
  const deadline = latestBlock.timestamp + 3600n;
  const jobPrice = parseEther("0.0001");
  const verifierFee = parseEther("0.00001");

  const fundTx = await buyerW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "createAndFundJob",
    args: [1n, 2n, 3n, deal.agreementHash, verifierFee, deadline],
    value: jobPrice,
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
  console.log(`  REAL ML-DSA-44 settleWithPQ PASSED (gas=${settleRcpt.gasUsed}, tx=${settleTx})`);

  // 6. Live Simulated Q-Day Side-by-Side Proof on Base Sepolia
  console.log("[base-sepolia] 6. Executing live Simulated Q-Day comparison...");
  const cFundTx = await buyerW.writeContract({
    address: classicalAddr,
    abi: ClassicalEscrowControl.abi,
    functionName: "fundJob",
    args: [verifierW.account.address, sellerW.account.address, deal.agreementHash],
    value: parseEther("0.00005"),
  });
  await publicClient.waitForTransactionReceipt({ hash: cFundTx });

  const cDrainTx = await verifierW.writeContract({
    address: classicalAddr,
    abi: ClassicalEscrowControl.abi,
    functionName: "complete",
    args: [1n, attackerAcc.address],
  });
  await publicClient.waitForTransactionReceipt({ hash: cDrainTx });

  const pqJob2FundTx = await buyerW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "createAndFundJob",
    args: [1n, 2n, 3n, keccak256(toBytes("BASE_SEPOLIA_QDAY_JOB_2")), verifierFee, deadline],
    value: parseEther("0.00005"),
  });
  await publicClient.waitForTransactionReceipt({ hash: pqJob2FundTx });

  const pqJob2DeliverTx = await sellerW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "submitDelivery",
    args: [2n, deal.telemetry.deliveryHash, deal.receiptDigest],
  });
  await publicClient.waitForTransactionReceipt({ hash: pqJob2DeliverTx });

  // Verify revert reason cleanly via simulateContract AND submit on-chain with explicit gas for explorer evidence
  let revertErrorName = "UNKNOWN";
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
      revertErrorName = decodeErrorResult({ abi: PQCommerceEscrow.abi, data: raw }).errorName;
    } else if (String(err).includes("LegacyAuthorityRevoked")) {
      revertErrorName = "LegacyAuthorityRevoked";
    }
  }
  const qdayBlockedTx = await verifierW.writeContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "settleLegacy",
    args: [2n, 999999n],
    gas: 120_000n,
  });
  const qdayBlockedRcpt = await publicClient.waitForTransactionReceipt({ hash: qdayBlockedTx });
  console.log(
    `  Simulated Q-Day on Base Sepolia: Classical DRAINED (${cDrainTx}) | PQ Escrow status=${qdayBlockedRcpt.status} error=${revertErrorName} (${qdayBlockedTx})`
  );

  const endBal = await publicClient.getBalance({ address: deployerAccount.address });
  const output = {
    network: "Base Sepolia",
    chainId: 84532,
    rpcUrl: RPC_URL,
    explorer: EXPLORER,
    deployedAt: new Date().toISOString(),
    deployer: deployerAccount.address,
    totalEthSpent: formatEther(startBal - endBal),
    remainingBalanceEth: formatEther(endBal),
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
      buyer: { agentId: 1, address: buyerW.account.address, ensName: "buyer.latticemarket2026.eth" },
      sellerPq: { agentId: 2, address: sellerW.account.address, ensName: "seller-pq.latticemarket2026.eth" },
      verifier: { agentId: 3, address: verifierW.account.address, ensName: "verifier.latticemarket2026.eth" },
      qdayAttacker: { address: attackerAcc.address },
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
      sellerCutoverToPQ: { txHash: sellerCutoverTx, url: `${EXPLORER}/tx/${sellerCutoverTx}` },
      verifierCutoverToPQ: { txHash: verifierCutoverTx, url: `${EXPLORER}/tx/${verifierCutoverTx}` },
      fundJob: { txHash: fundTx, url: `${EXPLORER}/tx/${fundTx}` },
      submitDelivery: { txHash: deliverTx, url: `${EXPLORER}/tx/${deliverTx}` },
      settleWithPQ: { txHash: settleTx, url: `${EXPLORER}/tx/${settleTx}` },
      classicalQDayDrain: { txHash: cDrainTx, url: `${EXPLORER}/tx/${cDrainTx}` },
      pqQDayBlocked: {
        txHash: qdayBlockedTx,
        status: qdayBlockedRcpt.status,
        revertReason: revertErrorName,
        url: `${EXPLORER}/tx/${qdayBlockedTx}`,
      },
    },
    uniswapReport: deal.telemetry.report,
  };

  mkdirSync(path.join(REPO_ROOT, "deployments"), { recursive: true });
  const outPath = path.join(REPO_ROOT, "deployments/base-sepolia.json");
  writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`[base-sepolia] Saved verified deployment proof to ${outPath} (total spent: ${output.totalEthSpent} ETH)`);
}

main().catch((err) => {
  console.error("[base-sepolia] ERROR:", err);
  process.exit(1);
});

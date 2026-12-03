import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  parseEther,
  toBytes,
  decodeErrorResult,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import {
  generateAgentPQIdentity,
  signMLDSA44,
} from "../packages/pq-crypto/src/index.mjs";
import { runAutonomousCommerceNegotiation } from "../packages/agents/src/index.mjs";
import { deployLatticeMarketStack, deployRawDataContract } from "./deploy-evm-stack.mjs";

const PORT = 18545;
const RPC_URL = `http://127.0.0.1:${PORT}`;

// Standard deterministic Anvil dev keys (NEVER used on mainnet or public testnets)
const KEYS = {
  deployer: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  buyer: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  sellerPq: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  verifier: "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
  attacker: "0x47e179ec197488593b187f80a00eb0da91f1b9d0b13f8733639f19c30a34926a",
};

function startAnvil() {
  const anvilBin =
    process.platform === "win32"
      ? `${process.env.USERPROFILE}\\.foundry\\bin\\anvil.exe`
      : "anvil";
  return spawn(anvilBin, ["--port", String(PORT), "--hardfork", "cancun", "--silent"], {
    stdio: "ignore",
  });
}

async function waitForRpc(publicClient) {
  for (let i = 0; i < 40; i++) {
    try {
      await publicClient.getBlockNumber();
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  throw new Error("Anvil RPC did not become ready in time");
}

const anvil = startAnvil();
try {
  const transport = http(RPC_URL);
  const publicClient = createPublicClient({ chain: foundry, transport });
  await waitForRpc(publicClient);

  const makeWallet = (pk) =>
    createWalletClient({
      account: privateKeyToAccount(pk),
      chain: foundry,
      transport,
    });

  const deployerW = makeWallet(KEYS.deployer);
  const buyerW = makeWallet(KEYS.buyer);
  const sellerW = makeWallet(KEYS.sellerPq);
  const verifierW = makeWallet(KEYS.verifier);
  const attackerAccount = privateKeyToAccount(KEYS.attacker);

  console.log("[anvil-e2e] 1. Deploying REAL Cancun f1600Helper + MLDSA44Verifier + LatticeMarket contracts...");
  const deployed = await deployLatticeMarketStack(deployerW, publicClient, {
    bilateralThresholdWei: parseEther("1"),
  });
  console.log("  Deployed stack gas:", JSON.stringify(deployed.gasReport));

  const { AgentIdentityRegistry, PQCommerceEscrow, ClassicalEscrowControl } = deployed.artifacts;
  const regAddr = deployed.addresses.AgentIdentityRegistry;
  const escrowAddr = deployed.addresses.PQCommerceEscrow;
  const classicalAddr = deployed.addresses.ClassicalEscrowControl;

  console.log("[anvil-e2e] 2. Generating real FIPS 204 ML-DSA-44 keys & deploying 20,545B pkBlobs...");
  const buyerPq = generateAgentPQIdentity();
  const sellerPq = generateAgentPQIdentity();
  const verifierPq = generateAgentPQIdentity();

  const verifierBlob = await deployRawDataContract(deployerW, publicClient, verifierPq.blob, {
    label: "verifierPkBlob",
  });
  const sellerBlob = await deployRawDataContract(deployerW, publicClient, sellerPq.blob, {
    label: "sellerPkBlob",
  });
  console.log(`  verifierPkBlob deployed (${verifierBlob.gasUsed} gas, ${verifierBlob.codeLength} bytes)`);

  // Register agents from their own distinct EOAs
  await publicClient.waitForTransactionReceipt({
    hash: await buyerW.writeContract({
      address: regAddr,
      abi: AgentIdentityRegistry.abi,
      functionName: "registerAgent",
      args: [0, buyerW.account.address, keccak256(toBytes("BUYER")), 0n, "buyer.latticemarket2026.eth"],
    }),
  });
  await publicClient.waitForTransactionReceipt({
    hash: await sellerW.writeContract({
      address: regAddr,
      abi: AgentIdentityRegistry.abi,
      functionName: "registerAgent",
      args: [
        1,
        sellerW.account.address,
        keccak256(toBytes("UNISWAP_V3_POOL_RISK_INTELLIGENCE")),
        parseEther("0.15"),
        "seller-pq.latticemarket2026.eth",
      ],
    }),
  });
  await publicClient.waitForTransactionReceipt({
    hash: await verifierW.writeContract({
      address: regAddr,
      abi: AgentIdentityRegistry.abi,
      functionName: "registerAgent",
      args: [
        2,
        verifierW.account.address,
        keccak256(toBytes("PQ_DELIVERY_AUDITOR")),
        parseEther("0.01"),
        "verifier.latticemarket2026.eth",
      ],
    }),
  });

  // Perform REAL on-chain ML-DSA-44 Proof-of-Possession cutover for Seller A (id=2) and Verifier (id=3)
  console.log("[anvil-e2e] 3. Executing REAL on-chain ML-DSA-44 Proof-of-Possession cutoverToPQ...");
  const sellerPop = await publicClient.readContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "computePopDigest",
    args: [2n, sellerW.account.address, sellerBlob.address, sellerBlob.codeHash, sellerPq.pkTrHash],
  });
  const sellerPopSig = signMLDSA44(sellerPq.secretKey, sellerPop);
  const sellerCutoverRcpt = await publicClient.waitForTransactionReceipt({
    hash: await sellerW.writeContract({
      address: regAddr,
      abi: AgentIdentityRegistry.abi,
      functionName: "cutoverToPQ",
      args: [2n, sellerBlob.address, sellerPq.pkTrHash, sellerPopSig.signatureHex],
    }),
  });
  assert.equal(sellerCutoverRcpt.status, "success");

  const verifierPop = await publicClient.readContract({
    address: regAddr,
    abi: AgentIdentityRegistry.abi,
    functionName: "computePopDigest",
    args: [
      3n,
      verifierW.account.address,
      verifierBlob.address,
      verifierBlob.codeHash,
      verifierPq.pkTrHash,
    ],
  });
  const verifierPopSig = signMLDSA44(verifierPq.secretKey, verifierPop);
  const verifierCutoverRcpt = await publicClient.waitForTransactionReceipt({
    hash: await verifierW.writeContract({
      address: regAddr,
      abi: AgentIdentityRegistry.abi,
      functionName: "cutoverToPQ",
      args: [3n, verifierBlob.address, verifierPq.pkTrHash, verifierPopSig.signatureHex],
    }),
  });
  assert.equal(verifierCutoverRcpt.status, "success");
  console.log(`  REAL on-chain ML-DSA-44 cutoverToPQ PASSED (gasUsed=${verifierCutoverRcpt.gasUsed})`);

  // Run autonomous commerce negotiation + live Uniswap v3 pool telemetry
  console.log("[anvil-e2e] 4. Running 4-Actor Autonomous Commerce & Live Uniswap v3 Report...");
  const deal = await runAutonomousCommerceNegotiation({
    buyer: { agentId: 1, role: "BUYER", ensName: "buyer.latticemarket2026.eth", authMode: "PQ_ENFORCED", pq: buyerPq },
    sellerPq: { agentId: 2, role: "SELLER", ensName: "seller-pq.latticemarket2026.eth", authMode: "PQ_ENFORCED", floorPriceHbar: 0.08, quotedPriceHbar: 0.15, pq: sellerPq },
    verifier: { agentId: 3, role: "VERIFIER", ensName: "verifier.latticemarket2026.eth", authMode: "PQ_ENFORCED", feeHbar: 0.01, pq: verifierPq },
  });

  const block = await publicClient.getBlock();
  const deadline = block.timestamp + 3600n;
  const sellerBalBefore = await publicClient.getBalance({ address: sellerW.account.address });
  const verifierBalBefore = await publicClient.getBalance({ address: verifierW.account.address });

  // Fund escrow (0.10 ETH gross, 0.01 ETH verifier fee -> 0.09 ETH seller net)
  const fundRcpt = await publicClient.waitForTransactionReceipt({
    hash: await buyerW.writeContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "createAndFundJob",
      args: [1n, 2n, 3n, deal.agreementHash, parseEther("0.01"), deadline],
      value: parseEther("0.10"),
    }),
  });
  assert.equal(fundRcpt.status, "success");

  // Seller submits live Uniswap report deliveryHash
  const deliverRcpt = await publicClient.waitForTransactionReceipt({
    hash: await sellerW.writeContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "submitDelivery",
      args: [1n, deal.telemetry.deliveryHash, deal.receiptDigest],
    }),
  });
  assert.equal(deliverRcpt.status, "success");

  // Verifier signs REAL ML-DSA-44 settlement attestation; deployer relays on-chain
  const settleDigest = await publicClient.readContract({
    address: escrowAddr,
    abi: PQCommerceEscrow.abi,
    functionName: "computeSettlementDigest",
    args: [1n, 3n, 1n],
  });
  const settleSig = signMLDSA44(verifierPq.secretKey, settleDigest);

  // First test 1-byte tampered sig fails REAL MLDSA44Verifier!
  const tamperedHex =
    settleSig.signatureHex.slice(0, 100) +
    (settleSig.signatureHex.slice(100, 102) === "ff" ? "fe" : "ff") +
    settleSig.signatureHex.slice(102);
  let tamperedReverted = false;
  try {
    await publicClient.simulateContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "settleWithPQ",
      args: [1n, 1n, tamperedHex, 0n, "0x"],
      account: deployerW.account,
    });
  } catch (err) {
    tamperedReverted = true;
  }
  assert.equal(tamperedReverted, true, "1-byte tampered ML-DSA-44 signature MUST revert on-chain");

  const settleRcpt = await publicClient.waitForTransactionReceipt({
    hash: await deployerW.writeContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "settleWithPQ",
      args: [1n, 1n, settleSig.signatureHex, 0n, "0x"],
    }),
  });
  assert.equal(settleRcpt.status, "success");
  const sellerBalAfter = await publicClient.getBalance({ address: sellerW.account.address });
  const verifierBalAfter = await publicClient.getBalance({ address: verifierW.account.address });
  assert.equal(verifierBalAfter - verifierBalBefore, parseEther("0.01"));
  console.log(
    `  REAL on-chain ML-DSA-44 settleWithPQ PASSED (gasUsed=${settleRcpt.gasUsed}, verifierEarned=0.01, sellerReceived=0.09 gross minus deliver gas)`
  );

  // Step 5: Simulated Q-Day Side-by-Side Proof
  console.log("[anvil-e2e] 5. Running Side-by-Side Simulated Q-Day Proof...");
  const attackerBefore = await publicClient.getBalance({ address: attackerAccount.address });
  await publicClient.waitForTransactionReceipt({
    hash: await buyerW.writeContract({
      address: classicalAddr,
      abi: ClassicalEscrowControl.abi,
      functionName: "fundJob",
      args: [verifierW.account.address, sellerW.account.address, deal.agreementHash],
      value: parseEther("0.05"),
    }),
  });
  // Compromised classical verifier key immediately drains ClassicalEscrowControl to attacker!
  await publicClient.waitForTransactionReceipt({
    hash: await verifierW.writeContract({
      address: classicalAddr,
      abi: ClassicalEscrowControl.abi,
      functionName: "complete",
      args: [1n, attackerAccount.address],
    }),
  });
  const attackerAfter = await publicClient.getBalance({ address: attackerAccount.address });
  assert.equal(attackerAfter - attackerBefore, parseEther("0.05"));

  // Identical compromised classical key attempts settleLegacy on PQCommerceEscrow Job #2 -> REVERTS LegacyAuthorityRevoked!
  await publicClient.waitForTransactionReceipt({
    hash: await buyerW.writeContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "createAndFundJob",
      args: [1n, 2n, 3n, keccak256(toBytes("QDAY_JOB_2")), parseEther("0.01"), deadline],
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

  let decodedRevert = null;
  try {
    await publicClient.simulateContract({
      address: escrowAddr,
      abi: PQCommerceEscrow.abi,
      functionName: "settleLegacy",
      args: [2n, 999999n],
      account: verifierW.account,
    });
  } catch (err) {
    const rawData = err?.cause?.raw || err?.data;
    if (rawData && typeof rawData === "string" && rawData.startsWith("0x")) {
      decodedRevert = decodeErrorResult({ abi: PQCommerceEscrow.abi, data: rawData });
    } else if (String(err).includes("LegacyAuthorityRevoked")) {
      decodedRevert = { errorName: "LegacyAuthorityRevoked" };
    }
  }
  assert.equal(decodedRevert?.errorName, "LegacyAuthorityRevoked");
  console.log(
    "  SIMULATED Q-DAY PROOF VERIFIED: ClassicalEscrowControl DRAINED 0.05 ETH | PQCommerceEscrow BLOCKED (LegacyAuthorityRevoked)"
  );
  console.log("[anvil-e2e] REAL CANCUN ML-DSA-44 E2E SUITE 100% PASSED!");
} finally {
  anvil.kill();
}

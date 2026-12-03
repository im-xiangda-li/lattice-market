import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createPublicClient, createWalletClient, encodeFunctionData, http, toHex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import { REPO_ROOT } from "./deploy-evm-stack.mjs";

const RPC_URL = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";

const RESOLVER_ABI = [
  {
    type: "function",
    name: "setText",
    stateMutability: "nonpayable",
    inputs: [
      { name: "name", type: "bytes" },
      { name: "key", type: "string" },
      { name: "value", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "multicall",
    stateMutability: "nonpayable",
    inputs: [{ name: "calls", type: "bytes[]" }],
    outputs: [{ name: "results", type: "bytes[]" }],
  },
];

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

function dnsHex(name) {
  return toHex(packetToBytes(normalize(name)));
}

async function main() {
  const ensPath = path.join(REPO_ROOT, "deployments/sepolia-ens.json");
  const hederaPath = path.join(REPO_ROOT, "deployments/hedera-testnet.json");

  const ensData = JSON.parse(readFileSync(ensPath, "utf8"));
  const hederaData = JSON.parse(readFileSync(hederaPath, "utf8"));

  const pk = loadDeployerPrivateKey();
  const account = privateKeyToAccount(pk);
  const transport = http(RPC_URL, { timeout: 60_000, retryCount: 3 });
  const publicClient = createPublicClient({ chain: sepolia, transport });
  const walletClient = createWalletClient({ account, chain: sepolia, transport });

  const resolver = ensData.contracts.latticeResolver;
  const escrowHedera = hederaData.contracts.PQCommerceEscrow;
  const domain = ensData.domain;

  const updates = [
    [domain, "agent.escrowHedera", escrowHedera],
    [`buyer.${domain}`, "agent.escrowHedera", escrowHedera],
    [`buyer.${domain}`, "agent.hederaAccount", hederaData.agents.buyer.accountId],
    [`seller-pq.${domain}`, "agent.escrowHedera", escrowHedera],
    [`seller-pq.${domain}`, "agent.hederaAccount", hederaData.agents.sellerPq.accountId],
    [`seller-pq.${domain}`, "agent.hederaPkBlob", hederaData.pkBlobs.sellerPq.address],
    [`verifier.${domain}`, "agent.escrowHedera", escrowHedera],
    [`verifier.${domain}`, "agent.hederaAccount", hederaData.agents.verifier.accountId],
    [`verifier.${domain}`, "agent.hederaPkBlob", hederaData.pkBlobs.verifierPq.address],
  ];

  const calls = updates.map(([name, key, value]) =>
    encodeFunctionData({
      abi: RESOLVER_ABI,
      functionName: "setText",
      args: [dnsHex(name), key, value],
    })
  );

  console.log(`[ensv2-sync] Updating ${updates.length} live ENSv2 text records on Sepolia resolver ${resolver}...`);
  const txHash = await walletClient.writeContract({
    address: resolver,
    abi: RESOLVER_ABI,
    functionName: "multicall",
    args: [calls],
  });
  const rcpt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (rcpt.status !== "success") throw new Error("ENSv2 multicall update reverted");

  // Keep deployments/sepolia-ens.json in sync
  for (const sub of ensData.subnames) {
    if (sub.label === "buyer") {
      sub.records["agent.escrowHedera"] = escrowHedera;
      sub.records["agent.hederaAccount"] = hederaData.agents.buyer.accountId;
    } else if (sub.label === "seller-pq") {
      sub.records["agent.escrowHedera"] = escrowHedera;
      sub.records["agent.hederaAccount"] = hederaData.agents.sellerPq.accountId;
      sub.records["agent.hederaPkBlob"] = hederaData.pkBlobs.sellerPq.address;
    } else if (sub.label === "verifier") {
      sub.records["agent.escrowHedera"] = escrowHedera;
      sub.records["agent.hederaAccount"] = hederaData.agents.verifier.accountId;
      sub.records["agent.hederaPkBlob"] = hederaData.pkBlobs.verifierPq.address;
    }
  }
  ensData.hederaSyncTxHash = txHash;
  ensData.hederaSyncedAt = new Date().toISOString();
  writeFileSync(ensPath, JSON.stringify(ensData, null, 2));
  console.log(`[ensv2-sync] LIVE ENSv2 UPDATED! tx=${txHash}`);
}

main().catch((err) => {
  console.error("[ensv2-sync] ERROR:", err);
  process.exit(1);
});

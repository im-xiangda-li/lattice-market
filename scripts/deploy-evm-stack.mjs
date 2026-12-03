import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hexToBytes } from "@noble/hashes/utils";
import { keccak256 } from "viem";
import { buildRawRuntimeDeployBytecode } from "../packages/pq-crypto/src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "..");

export const EXPECTED_F1600_CODEHASH =
  "0x4afb4435879cdf8e50474c7aab2bc3a679caed432550ad6dba64f509309a817b";

export function loadFoundryArtifact(relativePath) {
  const fullPath = path.join(REPO_ROOT, relativePath);
  const raw = JSON.parse(readFileSync(fullPath, "utf8"));
  return {
    abi: raw.abi,
    bytecode: raw.bytecode.object.startsWith("0x")
      ? raw.bytecode.object
      : `0x${raw.bytecode.object}`,
  };
}

export function loadF1600RuntimeBytes() {
  const hexPath = path.join(
    REPO_ROOT,
    "contracts/lib/evm-ml-dsa-verifier/helpers/f1600_170.hex"
  );
  const cleaned = readFileSync(hexPath, "utf8").replace(/\s+/g, "").replace(/^0x/i, "");
  return hexToBytes(cleaned);
}

export function loadAllContractArtifacts() {
  return {
    f1600RuntimeBytes: loadF1600RuntimeBytes(),
    MLDSA44Verifier: loadFoundryArtifact(
      "contracts/lib/evm-ml-dsa-verifier/out-cancun/MLDSA44Verifier.sol/MLDSA44Verifier.json"
    ),
    AgentIdentityRegistry: loadFoundryArtifact(
      "contracts/out/AgentIdentityRegistry.sol/AgentIdentityRegistry.json"
    ),
    PQCommerceEscrow: loadFoundryArtifact(
      "contracts/out/PQCommerceEscrow.sol/PQCommerceEscrow.json"
    ),
    ClassicalEscrowControl: loadFoundryArtifact(
      "contracts/out/ClassicalEscrowControl.sol/ClassicalEscrowControl.json"
    ),
  };
}

/**
 * Deploys raw immutable runtime bytecode (f1600Helper or 20,545-byte pkBlob)
 * using our 12-byte CODECOPY/RETURN initcode wrapper.
 */
export async function deployRawDataContract(
  walletClient,
  publicClient,
  runtimeBytes,
  { gas = undefined, label = "raw-data" } = {}
) {
  const deployData = buildRawRuntimeDeployBytecode(runtimeBytes);
  const txHash = await walletClient.sendTransaction({
    data: deployData,
    ...(gas ? { gas } : {}),
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== "success" || !receipt.contractAddress) {
    throw new Error(`Failed to deploy ${label}: status=${receipt.status}, tx=${txHash}`);
  }
  const deployedCode = await publicClient.getCode({ address: receipt.contractAddress });
  const deployedLen = deployedCode ? (deployedCode.length - 2) / 2 : 0;
  if (deployedLen !== runtimeBytes.length) {
    throw new Error(
      `${label} bytecode length mismatch: expected ${runtimeBytes.length}, got ${deployedLen}`
    );
  }
  const codeHash = keccak256(deployedCode);
  return {
    address: receipt.contractAddress,
    txHash,
    gasUsed: receipt.gasUsed,
    codeLength: deployedLen,
    codeHash,
  };
}

/**
 * Deploys the complete LatticeMarket Cancun EVM contract stack:
 *   1. f1600Helper (Keccak-f[1600] 21,622B helper, verified against EXPECTED_F1600_CODEHASH)
 *   2. MLDSA44Verifier(f1600Helper)
 *   3. AgentIdentityRegistry(verifier)
 *   4. PQCommerceEscrow(registry, verifier, bilateralThresholdWei)
 *   5. ClassicalEscrowControl()
 */
export async function deployLatticeMarketStack(
  walletClient,
  publicClient,
  { bilateralThresholdWei = 10n ** 18n, existingF1600Helper = null, existingVerifier = null } = {}
) {
  const artifacts = loadAllContractArtifacts();
  const gasReport = {};

  let f1600;
  if (existingF1600Helper) {
    const code = await publicClient.getCode({ address: existingF1600Helper });
    const codeHash = keccak256(code);
    if (codeHash.toLowerCase() !== EXPECTED_F1600_CODEHASH.toLowerCase()) {
      throw new Error(`Existing f1600Helper codehash mismatch: ${codeHash}`);
    }
    f1600 = { address: existingF1600Helper, txHash: null, gasUsed: 0n, codeHash };
  } else {
    f1600 = await deployRawDataContract(walletClient, publicClient, artifacts.f1600RuntimeBytes, {
      label: "f1600Helper",
    });
    if (f1600.codeHash.toLowerCase() !== EXPECTED_F1600_CODEHASH.toLowerCase()) {
      throw new Error(
        `f1600Helper codehash mismatch: got ${f1600.codeHash}, expected ${EXPECTED_F1600_CODEHASH}`
      );
    }
  }
  gasReport.f1600Helper = f1600.gasUsed.toString();

  let verifierAddr = existingVerifier;
  let verifierTx = null;
  if (!verifierAddr) {
    verifierTx = await walletClient.deployContract({
      abi: artifacts.MLDSA44Verifier.abi,
      bytecode: artifacts.MLDSA44Verifier.bytecode,
      args: [f1600.address],
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: verifierTx });
    if (receipt.status !== "success") throw new Error("MLDSA44Verifier deploy reverted");
    verifierAddr = receipt.contractAddress;
    gasReport.MLDSA44Verifier = receipt.gasUsed.toString();
  } else {
    gasReport.MLDSA44Verifier = "0";
  }

  const registryTx = await walletClient.deployContract({
    abi: artifacts.AgentIdentityRegistry.abi,
    bytecode: artifacts.AgentIdentityRegistry.bytecode,
    args: [verifierAddr],
  });
  const registryReceipt = await publicClient.waitForTransactionReceipt({ hash: registryTx });
  if (registryReceipt.status !== "success") throw new Error("AgentIdentityRegistry deploy reverted");
  gasReport.AgentIdentityRegistry = registryReceipt.gasUsed.toString();

  const escrowTx = await walletClient.deployContract({
    abi: artifacts.PQCommerceEscrow.abi,
    bytecode: artifacts.PQCommerceEscrow.bytecode,
    args: [registryReceipt.contractAddress, verifierAddr, bilateralThresholdWei],
  });
  const escrowReceipt = await publicClient.waitForTransactionReceipt({ hash: escrowTx });
  if (escrowReceipt.status !== "success") throw new Error("PQCommerceEscrow deploy reverted");
  gasReport.PQCommerceEscrow = escrowReceipt.gasUsed.toString();

  const classicalTx = await walletClient.deployContract({
    abi: artifacts.ClassicalEscrowControl.abi,
    bytecode: artifacts.ClassicalEscrowControl.bytecode,
    args: [],
  });
  const classicalReceipt = await publicClient.waitForTransactionReceipt({ hash: classicalTx });
  if (classicalReceipt.status !== "success") {
    throw new Error("ClassicalEscrowControl deploy reverted");
  }
  gasReport.ClassicalEscrowControl = classicalReceipt.gasUsed.toString();

  return {
    artifacts,
    addresses: {
      f1600Helper: f1600.address,
      MLDSA44Verifier: verifierAddr,
      AgentIdentityRegistry: registryReceipt.contractAddress,
      PQCommerceEscrow: escrowReceipt.contractAddress,
      ClassicalEscrowControl: classicalReceipt.contractAddress,
    },
    txHashes: {
      f1600Helper: f1600.txHash,
      MLDSA44Verifier: verifierTx,
      AgentIdentityRegistry: registryTx,
      PQCommerceEscrow: escrowTx,
      ClassicalEscrowControl: classicalTx,
    },
    gasReport,
  };
}

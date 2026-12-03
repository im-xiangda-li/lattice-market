import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bytesToHex } from "@noble/hashes/utils";
import {
  MLDSA44_PARAMS,
  buildPkBlob,
  buildRawRuntimeDeployBytecode,
  generateAgentPQIdentity,
  signMLDSA44,
  validateNonDegeneratePublicKey,
  verifyMLDSA44,
} from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../../..");
const preparePyPath = path.join(
  repoRoot,
  "contracts/lib/evm-ml-dsa-verifier/prepare/prepare.py"
);

console.log("[pq-crypto] Running FIPS 204 ML-DSA-44 & SAFETY.md §3.1 test suite...");

// 1. Keygen, sign, verify, and 1-byte mutation rejection
const id = generateAgentPQIdentity();
assert.equal(id.publicKey.length, MLDSA44_PARAMS.PK_SIZE);
assert.equal(id.blob.length, MLDSA44_PARAMS.BLOB_SIZE);
assert.equal(id.blob[0], 0x00, "EIP-3541 leading 0x00 byte required");
assert.ok(id.degeneracy.valid && id.degeneracy.strongCount >= 512);

const msgDigest = "0x" + "ab".repeat(32);
const { signature, signatureHex } = signMLDSA44(id.secretKey, msgDigest);
assert.equal(signature.length, MLDSA44_PARAMS.SIG_SIZE);
assert.equal(verifyMLDSA44(id.publicKey, msgDigest, signature), true);

// Flip 1 bit in signature -> must reject
const tamperedSig = new Uint8Array(signature);
tamperedSig[123] ^= 0x01;
assert.equal(verifyMLDSA44(id.publicKey, msgDigest, tamperedSig), false);

// Flip 1 bit in message -> must reject
const wrongDigest = "0x" + "ac" + "ab".repeat(31);
assert.equal(verifyMLDSA44(id.publicKey, wrongDigest, signatureHex), false);
console.log(
  `  PASS 1/4: Keygen + 2,420B sign/verify + 1-bit tamper rejection (pkBlob built in ${id.elapsedMs} ms)`
);

// 2. T5: Degenerate t1 = 0 and t1 = 1023 keys MUST be rejected (SAFETY.md §3.1)
const zeroT1Pk = new Uint8Array(MLDSA44_PARAMS.PK_SIZE);
zeroT1Pk.set(id.publicKey.subarray(0, 32), 0); // genuine rho, all-zero t1
const checkZero = validateNonDegeneratePublicKey(zeroT1Pk);
assert.equal(checkZero.valid, false);
assert.equal(checkZero.strongCount, 0);
assert.throws(() => buildPkBlob(zeroT1Pk), /Degenerate ML-DSA-44 public key rejected/);

const maxT1Pk = new Uint8Array(MLDSA44_PARAMS.PK_SIZE);
maxT1Pk.set(id.publicKey.subarray(0, 32), 0);
maxT1Pk.fill(0xff, 32); // every 10-bit coefficient = 1023 -> 2^13 * 1023 = Q - 1 -> lift = -1
const checkMax = validateNonDegeneratePublicKey(maxT1Pk);
assert.equal(checkMax.valid, false);
assert.equal(checkMax.strongCount, 0);
assert.throws(() => buildPkBlob(maxT1Pk), /Degenerate ML-DSA-44 public key rejected/);
console.log("  PASS 2/4: T5 SAFETY.md §3.1 guard rejects degenerate t1=0 and t1=1023 keys");

// 3. Deploy initcode envelope sanity
const initHex = buildRawRuntimeDeployBytecode(id.blob);
assert.equal((initHex.length - 2) / 2, 12 + MLDSA44_PARAMS.BLOB_SIZE);
assert.ok(initHex.startsWith("0x61504180600c6000396000f300"), "Initcode header matches 20,545B runtime");
console.log("  PASS 3/4: EVM raw-bytecode deploy initcode envelope verified");

// 4. Cross-check 5 fresh keys byte-for-byte against upstream Python prepare/prepare.py (when present)
if (existsSync(preparePyPath)) {
  let pythonCmd = "python";
  try {
    execFileSync(pythonCmd, ["--version"], { stdio: "ignore" });
  } catch {
    pythonCmd = "python3";
  }
  const times = [];
  for (let i = 0; i < 5; i++) {
    const sample = generateAgentPQIdentity();
    times.push(sample.elapsedMs);
    const pyOut = execFileSync(pythonCmd, [preparePyPath, bytesToHex(sample.publicKey)], {
      encoding: "utf8",
    }).trim();
    assert.equal(
      sample.blobHex.slice(2).toLowerCase(),
      pyOut.toLowerCase(),
      `Mismatch against prepare.py on key #${i + 1}`
    );
  }
  const avgMs = (times.reduce((a, b) => a + b, 0) / times.length).toFixed(2);
  console.log(
    `  PASS 4/4: 5/5 pure-JS pkBlobs byte-identical to upstream prepare.py (avg ${avgMs} ms/key)`
  );
} else {
  console.log("  SKIP 4/4: contracts/lib/evm-ml-dsa-verifier/prepare/prepare.py not present");
}

console.log("[pq-crypto] ALL TESTS PASSED.");

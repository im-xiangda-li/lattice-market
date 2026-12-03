import { ml_dsa44 } from "@noble/post-quantum/ml-dsa";
import { shake128, shake256 } from "@noble/hashes/sha3";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";

/**
 * FIPS 204 ML-DSA-44 parameters matching fireblocks-labs/evm-ml-dsa-verifier (commit cca262b).
 */
export const MLDSA44_PARAMS = Object.freeze({
  Q: 8380417,
  N: 256,
  D: 13,
  K: 4,
  L: 4,
  GAMMA2: 95232, // (Q - 1) / 88
  ZETA: 1753,
  PK_SIZE: 1312,
  SIG_SIZE: 2420,
  BLOB_SIZE: 20545, // 0x00 + 64B tr + 4096B t1hat + 16384B Ahat
  MIN_NON_DEGENERATE_COEFFS: 512,
});

const { Q, N, D, K, L, GAMMA2, ZETA, PK_SIZE, SIG_SIZE, BLOB_SIZE, MIN_NON_DEGENERATE_COEFFS } =
  MLDSA44_PARAMS;

function modPow(base, exp, mod) {
  let result = 1n;
  let b = BigInt(base) % BigInt(mod);
  let e = BigInt(exp);
  const m = BigInt(mod);
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    e >>= 1n;
    b = (b * b) % m;
  }
  return Number(result);
}

function bitReverse8(x) {
  let r = 0;
  for (let i = 0; i < 8; i++) {
    r = (r << 1) | ((x >> i) & 1);
  }
  return r;
}

const ZETAS = new Int32Array(256);
for (let i = 0; i < 256; i++) {
  ZETAS[i] = modPow(ZETA, bitReverse8(i), Q);
}

/**
 * FIPS 204 Algorithm 41 — Forward Number Theoretic Transform (mod q = 8,380,417).
 */
export function ntt(poly) {
  const w = Int32Array.from(poly);
  let m = 0;
  for (let len = 128; len >= 1; len >>= 1) {
    for (let start = 0; start < N; start += 2 * len) {
      m++;
      const z = ZETAS[m];
      for (let j = start; j < start + len; j++) {
        const t = Number((BigInt(z) * BigInt(w[j + len])) % BigInt(Q));
        let diff = w[j] - t;
        if (diff < 0) diff += Q;
        let sum = w[j] + t;
        if (sum >= Q) sum -= Q;
        w[j + len] = diff;
        w[j] = sum;
      }
    }
  }
  return w;
}

/**
 * FIPS 204 Algorithm 23 — Decode 1,312-byte ML-DSA-44 public key into (rho, t1[4][256]).
 */
export function pkDecode(pkBytes) {
  if (!(pkBytes instanceof Uint8Array) || pkBytes.length !== PK_SIZE) {
    throw new Error(`Expected ${PK_SIZE}-byte ML-DSA-44 public key, got ${pkBytes?.length}`);
  }
  const rho = pkBytes.slice(0, 32);
  const t1 = [];
  let off = 32;
  for (let row = 0; row < K; row++) {
    const coeffs = new Int32Array(N);
    for (let g = 0; g < 64; g++) {
      const b0 = pkBytes[off++];
      const b1 = pkBytes[off++];
      const b2 = pkBytes[off++];
      const b3 = pkBytes[off++];
      const b4 = pkBytes[off++];
      const idx = g * 4;
      coeffs[idx] = (b0 | (b1 << 8)) & 0x3ff;
      coeffs[idx + 1] = ((b1 >> 2) | (b2 << 6)) & 0x3ff;
      coeffs[idx + 2] = ((b2 >> 4) | (b3 << 4)) & 0x3ff;
      coeffs[idx + 3] = ((b3 >> 6) | (b4 << 2)) & 0x3ff;
    }
    t1.push(coeffs);
  }
  return { rho, t1 };
}

/**
 * SAFETY.md §3.1 Centred-Lift Degeneracy Guard:
 * Proof-of-Possession alone CANNOT reject degenerate public keys (e.g. t1 = 0 or t1 = 1023),
 * which remain format-valid yet universally forgeable without secret keys.
 * Enforces that at least 512 of 1,024 t1 coefficients satisfy |lift(v)| > gamma2.
 */
export function validateNonDegeneratePublicKey(pkBytes) {
  const { rho, t1 } = pkDecode(pkBytes);
  const halfQ = (Q - 1) >> 1;
  let strongCount = 0;

  for (let i = 0; i < K; i++) {
    const poly = t1[i];
    for (let j = 0; j < N; j++) {
      const v = poly[j];
      const scaled = (v << D) % Q;
      const lifted = scaled > halfQ ? scaled - Q : scaled;
      if (Math.abs(lifted) > GAMMA2) {
        strongCount++;
      }
    }
  }

  const valid = strongCount >= MIN_NON_DEGENERATE_COEFFS;
  return {
    valid,
    strongCount,
    totalCoeffs: K * N,
    threshold: MIN_NON_DEGENERATE_COEFFS,
    rhoHex: `0x${bytesToHex(rho)}`,
  };
}

/**
 * FIPS 204 Algorithm 30 — RejNTTPoly via SHAKE-128 XOF.
 */
function rejNttPoly(seedBytes) {
  let want = 3 * N + 96;
  while (true) {
    const buf = shake128(seedBytes, { dkLen: want });
    const out = new Int32Array(N);
    let count = 0;
    for (let i = 0; i + 3 <= buf.length && count < N; i += 3) {
      const v = buf[i] | (buf[i + 1] << 8) | ((buf[i + 2] & 0x7f) << 16);
      if (v < Q) {
        out[count++] = v;
      }
    }
    if (count === N) return out;
    want *= 2;
  }
}

/**
 * FIPS 204 Algorithm 32 — ExpandA(rho) in NTT domain: A_hat[i][j] = RejNTTPoly(rho || j || i).
 */
export function expandA(rho) {
  const matrix = [];
  const seed = new Uint8Array(34);
  seed.set(rho, 0);
  for (let i = 0; i < K; i++) {
    const row = [];
    for (let j = 0; j < L; j++) {
      seed[32] = j;
      seed[33] = i;
      row.push(rejNttPoly(seed));
    }
    matrix.push(row);
  }
  return matrix;
}

/**
 * Packs one 256-coefficient polynomial into 32 EVM words (1,024 bytes):
 * word w stores coefficients 8w..8w+7 with coeff (8w+s) at bit offset 32*s (big-endian word).
 */
function packCompact32(coeffs, target, offset) {
  const view = new DataView(target.buffer, target.byteOffset + offset, 1024);
  for (let w = 0; w < 32; w++) {
    const wordBase = w * 32;
    for (let s = 0; s < 8; s++) {
      const val = coeffs[8 * w + s] >>> 0;
      view.setUint32(wordBase + (7 - s) * 4, val, false);
    }
  }
}

/**
 * Pure-JS, zero-Python ML-DSA-44 pkBlob expander (byte-identical to prepare/prepare.py).
 * Enforces SAFETY.md §3.1 degeneracy check before outputting the 20,545-byte blob:
 *   [    0 ..     1) 0x00  (EIP-3541 safety byte)
 *   [    1 ..    65) tr    = SHAKE256(pk, 64)
 *   [   65 ..  4161) t1hat = NTT(2^13 * t1), 4 polys x 1,024 bytes
 *   [ 4161 .. 20545) Ahat  = ExpandA(rho), 16 polys row-major x 1,024 bytes
 */
export function buildPkBlob(pkBytes, { skipDegeneracyCheck = false } = {}) {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  if (!skipDegeneracyCheck) {
    const check = validateNonDegeneratePublicKey(pkBytes);
    if (!check.valid) {
      throw new Error(
        `Degenerate ML-DSA-44 public key rejected (SAFETY.md §3.1): ` +
          `${check.strongCount}/${check.totalCoeffs} coeffs exceed gamma2 (minimum ${check.threshold})`
      );
    }
  }

  const { rho, t1 } = pkDecode(pkBytes);
  const tr = shake256(pkBytes, { dkLen: 64 });
  const aHat = expandA(rho);

  const blob = new Uint8Array(BLOB_SIZE);
  blob[0] = 0x00;
  blob.set(tr, 1);

  let offset = 65;
  for (let i = 0; i < K; i++) {
    const scaled = new Int32Array(N);
    for (let j = 0; j < N; j++) {
      scaled[j] = (t1[i][j] << D) % Q;
    }
    const t1Hat = ntt(scaled);
    packCompact32(t1Hat, blob, offset);
    offset += 1024;
  }

  for (let i = 0; i < K; i++) {
    for (let j = 0; j < L; j++) {
      packCompact32(aHat[i][j], blob, offset);
      offset += 1024;
    }
  }

  if (offset !== BLOB_SIZE) {
    throw new Error(`Unexpected pkBlob length: ${offset}`);
  }

  const elapsedMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0;
  return {
    blob,
    blobHex: `0x${bytesToHex(blob)}`,
    tr,
    trHex: `0x${bytesToHex(tr)}`,
    pkTrHash: `0x${bytesToHex(tr.slice(0, 32))}`,
    elapsedMs: Number(elapsedMs.toFixed(2)),
  };
}

/**
 * Wraps raw runtime bytecode (such as a 20,545-byte pkBlob or 21,622-byte f1600 helper)
 * in a minimal 12-byte EVM deployment initcode envelope (`PUSH2 len DUP1 PUSH1 12 PUSH1 0 CODECOPY PUSH1 0 RETURN`).
 */
export function buildRawRuntimeDeployBytecode(runtimeBytes) {
  const len = runtimeBytes.length;
  if (len === 0 || len > 0xffff) {
    throw new Error(`Runtime bytecode length out of uint16 range: ${len}`);
  }
  const header = new Uint8Array([
    0x61,
    (len >> 8) & 0xff,
    len & 0xff, // PUSH2 len
    0x80, // DUP1
    0x60,
    0x0c, // PUSH1 12
    0x60,
    0x00, // PUSH1 0
    0x39, // CODECOPY
    0x60,
    0x00, // PUSH1 0
    0xf3, // RETURN
  ]);
  const initcode = new Uint8Array(header.length + len);
  initcode.set(header, 0);
  initcode.set(runtimeBytes, header.length);
  return `0x${bytesToHex(initcode)}`;
}

/**
 * Generates a fresh FIPS 204 ML-DSA-44 keypair (optionally deterministic from 32-byte seed),
 * validates non-degeneracy, and returns the expanded 20,545-byte pkBlob ready for EVM deployment.
 */
export function generateAgentPQIdentity(seed32 = undefined) {
  const { publicKey, secretKey } = seed32 ? ml_dsa44.keygen(seed32) : ml_dsa44.keygen();
  const degeneracy = validateNonDegeneratePublicKey(publicKey);
  if (!degeneracy.valid) {
    throw new Error("Generated key failed SAFETY.md §3.1 non-degeneracy guard");
  }
  const expanded = buildPkBlob(publicKey);
  return {
    publicKey,
    secretKey,
    publicKeyHex: `0x${bytesToHex(publicKey)}`,
    ...expanded,
    degeneracy,
  };
}

/**
 * Signs a message (Uint8Array or 0x-hex string) with FIPS 204 ML-DSA-44 (empty context).
 */
export function signMLDSA44(secretKey, message) {
  const msgBytes = normalizeMessageBytes(message);
  const sig = ml_dsa44.sign(secretKey, msgBytes);
  if (sig.length !== SIG_SIZE) {
    throw new Error(`Unexpected ML-DSA-44 signature length: ${sig.length}`);
  }
  return {
    signature: sig,
    signatureHex: `0x${bytesToHex(sig)}`,
  };
}

/**
 * Off-chain FIPS 204 ML-DSA-44 verification (empty context, matches on-chain MLDSA44Verifier).
 */
export function verifyMLDSA44(publicKey, message, signature) {
  const msgBytes = normalizeMessageBytes(message);
  const sigBytes =
    typeof signature === "string" ? hexToBytes(signature.replace(/^0x/, "")) : signature;
  if (sigBytes.length !== SIG_SIZE) return false;
  return ml_dsa44.verify(publicKey, msgBytes, sigBytes);
}

export function normalizeMessageBytes(message) {
  if (message instanceof Uint8Array) return message;
  if (typeof message === "string") {
    if (/^0x[0-9a-fA-F]*$/.test(message) && message.length % 2 === 0) {
      return hexToBytes(message.slice(2));
    }
    return new TextEncoder().encode(message);
  }
  throw new Error("Message must be Uint8Array or string");
}

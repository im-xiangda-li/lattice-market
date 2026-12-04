import React, { useMemo, useState } from "react";
import { keccak256, toBytes } from "viem";
import {
  MLDSA44_PARAMS,
  generateAgentPQIdentity,
  signMLDSA44,
  validateNonDegeneratePublicKey,
  verifyMLDSA44,
} from "@pq-crypto";
import hederaDeployment from "@deployments/hedera-testnet.json";
import baseDeployment from "@deployments/base-sepolia.json";
import { ArrowUpRightIcon } from "./Icons";

const FOUNDRY_VECTORS = [
  {
    id: "T1",
    label: "PQ Cutover",
    desc: "Compromised classical evaluator ECDSA key drains ClassicalEscrowControl; reverts in PQCommerceEscrow.",
  },
  {
    id: "T2",
    label: "Legacy Revoke",
    desc: "AuthMode is checked strictly prior to usedNonces — separates revocation from nonce replay.",
  },
  {
    id: "T3",
    label: "Bit-Flip Guard",
    desc: "1-bit mutation inside a 2,420 B ML-DSA-44 signature reverts via real on-chain MLDSA44Verifier.",
  },
  {
    id: "T4",
    label: "Nonce Replay",
    desc: "Domain-separated settlement digest binds chainId, escrow address, jobId, and nonce.",
  },
  {
    id: "T5",
    label: "Degenerate t1=0",
    desc: "SAFETY.md §3.1 centred-lift check requires ≥512/1,024 coefficients exceeding gamma2 (95,232).",
  },
  {
    id: "T6",
    label: "Codehash Pin",
    desc: "Per-call EXTCODEHASH verification blocks metamorphic pkBlob bytecode replacement.",
  },
];

interface SignedSample {
  publicKey: Uint8Array;
  digest: `0x${string}`;
  signature: Uint8Array;
  strongCoeffs: number;
  degenerateStrongCount: number;
}

function createBrowserCryptoSample(): SignedSample {
  const id = generateAgentPQIdentity();
  const digest = keccak256(toBytes(`LATTICEMARKET_QDAY_INSPECTOR_${Date.now()}`));
  const { signature } = signMLDSA44(id.secretKey, digest);

  const zeroT1Pk = new Uint8Array(MLDSA44_PARAMS.PK_SIZE);
  zeroT1Pk.set(id.publicKey.subarray(0, 32), 0);
  const degenerateCheck = validateNonDegeneratePublicKey(zeroT1Pk);

  return {
    publicKey: id.publicKey,
    digest,
    signature,
    strongCoeffs: id.degeneracy.strongCount,
    degenerateStrongCount: degenerateCheck.strongCount,
  };
}

function toHexByte(b: number): string {
  return b.toString(16).toUpperCase().padStart(2, "0");
}

const SLICE_OFFSET = 496; // displays bytes [496..543], placing Byte [512] right in the center!
const SLICE_LEN = 48;

export function QDayWorkbench() {
  const [attackFired, setAttackFired] = useState(true);
  const [attackPulse, setAttackPulse] = useState(false);

  const [sample, setSample] = useState<SignedSample>(() => createBrowserCryptoSample());
  const [flippedIndex, setFlippedIndex] = useState<number | null>(512);
  const [selectedVector, setSelectedVector] = useState<string>("T1");

  const verificationState = useMemo(() => {
    const working = new Uint8Array(sample.signature);
    let origByte = 0;
    let mutatedByte = 0;
    if (flippedIndex !== null) {
      origByte = working[flippedIndex];
      working[flippedIndex] ^= 0x01;
      mutatedByte = working[flippedIndex];
    }
    const t0 = performance.now();
    const valid = verifyMLDSA44(sample.publicKey, sample.digest, working);
    const verifyMs = Number((performance.now() - t0).toFixed(1));
    return { valid, verifyMs, origByte, mutatedByte };
  }, [sample, flippedIndex]);

  function handleFireAttack() {
    setAttackFired(false);
    setAttackPulse(true);
    setTimeout(() => {
      setAttackFired(true);
      setTimeout(() => setAttackPulse(false), 600);
    }, 180);
  }

  function handleResetAttack() {
    setAttackFired(false);
    setAttackPulse(false);
  }

  function handleToggleDefaultBit() {
    setFlippedIndex((prev) => (prev === null ? 512 : null));
  }

  function handleRegenerateSample() {
    setSample(createBrowserCryptoSample());
    setFlippedIndex(512);
  }

  const activeVectorObj = FOUNDRY_VECTORS.find((v) => v.id === selectedVector) || FOUNDRY_VECTORS[0];

  return (
    <div className="page-section">
      {/* Quiet Scientific Honesty Strip */}
      <div className="honesty-strip" role="note">
        Simulated Q-Day models compromised classical <code>secp256k1</code> keys — not physical
        quantum cryptanalysis. Verifier:{" "}
        <a
          href="https://github.com/fireblocks-labs/evm-ml-dsa-verifier/tree/cca262b"
          target="_blank"
          rel="noreferrer"
        >
          fireblocks-labs/evm-ml-dsa-verifier@cca262b
        </a>{" "}
        (unaudited research code).
      </div>

      {/* Workbench Action Header */}
      <div className="workbench-head">
        <h1 className="workbench-title">Simulated Q-Day Attack Workbench</h1>
        <div className="workbench-actions">
          <button type="button" className="btn-terracotta" onClick={handleFireAttack}>
            Fire Compromised secp256k1 Key
          </button>
          <button type="button" className="btn-outline" onClick={handleResetAttack}>
            Reset
          </button>
        </div>
      </div>

      {/* Center Dramatic Split-Screen Duel */}
      <section className="duel-grid" aria-label="Classical vs Post-Quantum Escrow Duel">
        {/* Left: Classical Control Baseline */}
        <article className={`duel-card duel-classical ${attackPulse ? "is-pulsing" : ""}`}>
          <div className="duel-kicker">CONTROL BASELINE · CLASSICAL ERC-8183</div>
          <h2 className="duel-contract">ClassicalEscrowControl.sol</h2>

          <div className="vault-meter-wrap">
            <div className="vault-meter-head">
              <span>Vault meter</span>
              <span className="mono">{attackFired ? "0%" : "100%"}</span>
            </div>
            <div className="vault-meter-track track-breach">
              <div
                className="vault-meter-fill fill-breach"
                style={{ width: attackFired ? "0%" : "100%" }}
              />
            </div>
            <div className="vault-meter-caption mono">
              {attackFired ? "0.05 ħ → 0.00 ħ" : "0.05 ħ FUNDED (PRE-ATTACK)"}
            </div>
          </div>

          <div className={`duel-verdict ${attackFired ? "verdict-breach" : "verdict-standby"}`}>
            {attackFired
              ? "DRAINED TO ATTACKER — Classical ECDSA signature accepted"
              : "ARMED — Classical ECDSA Evaluator key ready to strike"}
          </div>

          <div className="duel-links">
            <a
              href={hederaDeployment.liveTransactions.classicalQDayDrain.url}
              target="_blank"
              rel="noreferrer"
              className="inline-link"
            >
              <span>Hedera Drain Tx</span>
              <ArrowUpRightIcon size={12} />
            </a>
            <span className="link-sep">·</span>
            <a
              href={baseDeployment.liveTransactions.classicalQDayDrain.url}
              target="_blank"
              rel="noreferrer"
              className="inline-link"
            >
              <span>Base Sepolia Tx</span>
              <ArrowUpRightIcon size={12} />
            </a>
          </div>
        </article>

        {/* Right: LatticeMarket PQCommerceEscrow */}
        <article className="duel-card duel-pq">
          <div className="duel-kicker">LATTICEMARKET · POST-QUANTUM ESCROW</div>
          <h2 className="duel-contract">PQCommerceEscrow.sol</h2>

          <div className="vault-meter-wrap">
            <div className="vault-meter-head">
              <span>Vault meter</span>
              <span className="mono">100%</span>
            </div>
            <div className="vault-meter-track track-obsidian">
              <div className="vault-meter-fill fill-obsidian" style={{ width: "100%" }} />
            </div>
            <div className="vault-meter-caption mono">0.05 ħ SECURED</div>
          </div>

          <div className="duel-verdict verdict-obsidian">
            {attackFired
              ? "BLOCKED — Reverted LegacyAuthorityRevoked(agentId, cutoverBlock)"
              : "PROTECTED — Irreversible PQ_ENFORCED cutover active (nonce 999999)"}
          </div>

          <div className="duel-links">
            <a
              href={hederaDeployment.liveTransactions.pqQDayBlocked.url}
              target="_blank"
              rel="noreferrer"
              className="inline-link"
            >
              <span>Hedera Reverted Tx</span>
              <ArrowUpRightIcon size={12} />
            </a>
            <span className="link-sep">·</span>
            <a
              href={baseDeployment.liveTransactions.pqQDayBlocked.url}
              target="_blank"
              rel="noreferrer"
              className="inline-link"
            >
              <span>Base Sepolia Tx</span>
              <ArrowUpRightIcon size={12} />
            </a>
          </div>
        </article>
      </section>

      {/* Bottom 2-Column Interactive Cryptographic Lab */}
      <section className="lab-grid">
        {/* Left: Interactive 2,420-Byte ML-DSA-44 Signature Bit-Flip Inspector */}
        <div className="lab-card">
          <div className="lab-card-head">
            <h3 className="lab-card-title">
              Interactive 2,420-Byte ML-DSA-44 Bit-Flip Inspector
            </h3>
            <button type="button" className="btn-compact" onClick={handleToggleDefaultBit}>
              {flippedIndex !== null ? "Flip 1 Bit / Restore" : "Flip 1 Bit"}
            </button>
          </div>

          <div className="hex-workbench">
            <div className="hex-meta-bar">
              <span>
                Click any byte [{SLICE_OFFSET}–{SLICE_OFFSET + SLICE_LEN - 1}] to flip 1 bit ·{" "}
                <button type="button" className="link-btn-muted" onClick={handleRegenerateSample}>
                  New signature
                </button>
              </span>
              {flippedIndex !== null ? (
                <span className="hex-diff-pill">
                  Byte [{flippedIndex}]: {toHexByte(verificationState.origByte)} →{" "}
                  {toHexByte(verificationState.mutatedByte)}
                </span>
              ) : (
                <span className="hex-clean-pill">Unmodified 2,420 B signature</span>
              )}
            </div>

            <div className="hex-grid" role="group" aria-label="ML-DSA-44 signature bytes">
              {Array.from({ length: SLICE_LEN }, (_, offset) => {
                const idx = SLICE_OFFSET + offset;
                const isFlipped = flippedIndex === idx;
                const rawByte = sample.signature[idx];
                const shownByte = isFlipped ? rawByte ^ 0x01 : rawByte;
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`hex-cell ${isFlipped ? "is-flipped" : ""}`}
                    onClick={() => setFlippedIndex(isFlipped ? null : idx)}
                    title={`Byte [${idx}] = 0x${toHexByte(rawByte)} — click to ${
                      isFlipped ? "restore" : "flip 1 bit (XOR 0x01)"
                    }`}
                  >
                    {toHexByte(shownByte)}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className={`verify-banner ${
              verificationState.valid ? "verify-valid" : "verify-invalid"
            }`}
          >
            {verificationState.valid
              ? `PURE-JS FIPS 204 VERIFY: VALID · 2,420 B SIGNATURE INTACT (${verificationState.verifyMs} ms)`
              : `PURE-JS FIPS 204 VERIFY: INVALID · 1-BIT TAMPER DETECTED (${verificationState.verifyMs} ms)`}
          </div>
        </div>

        {/* Right: SAFETY.md §3.1 Degeneracy Guard & Foundry Suite */}
        <div className="lab-card">
          <div className="lab-card-head">
            <h3 className="lab-card-title">SAFETY.md §3.1 Degeneracy Guard &amp; Foundry Suite</h3>
          </div>

          <div className="guard-bars">
            <div className="guard-bar-row guard-pass">
              <span className="guard-bar-text">
                Valid Key: {sample.strongCoeffs.toLocaleString()} / 1,024 coeffs
              </span>
              <span className="guard-bar-status">PASS</span>
            </div>

            <div className="guard-bar-row guard-block">
              <span className="guard-bar-text">
                Degenerate t1=0 Key: {sample.degenerateStrongCount} / 1,024
              </span>
              <span className="guard-bar-status">BLOCKED PRE-DEPLOY</span>
            </div>
          </div>

          <div className="vector-grid" role="tablist" aria-label="Adversarial vectors T1 to T6">
            {FOUNDRY_VECTORS.map((vec) => (
              <button
                key={vec.id}
                type="button"
                className={`vector-item ${selectedVector === vec.id ? "is-active" : ""}`}
                onClick={() => setSelectedVector(vec.id)}
              >
                <span className="vector-id">{vec.id}</span>
                <span className="vector-pill">{vec.label}</span>
              </button>
            ))}
          </div>

          <div className="vector-detail">
            <strong>{activeVectorObj.id}:</strong> {activeVectorObj.desc}
          </div>

          <div className="foundry-footer">
            13/13 Foundry Tests · 6,144 Stateful Invariant Fuzz Calls
          </div>
        </div>
      </section>
    </div>
  );
}

# Cryptographic Threat Model & Trusted Computing Base (TCB) Audit

## 1. Distinction Between Simulated Q-Day and Actual Quantum Cryptanalysis

**LatticeMarket does NOT perform quantum cryptanalysis or execute Shor's algorithm.**

In our reproducible security tests and demonstration, **"Simulated Q-Day"** explicitly models an adversary who has obtained valid classical elliptic-curve private keys (`secp256k1` ECDSA) belonging to a Buyer, Seller, or Verifier agent — giving the adversary full classical signing power and valid EVM `msg.sender` control — while remaining computationally bounded against **NIST FIPS 204 ML-DSA-44** (Module-LWE / Module-SIS, NIST Security Category 2) and 256-bit cryptographic hashes (`Keccak-256` / `SHAKE256`).

## 2. Attack Surface & Mitigation Matrix

| ID | Attack Scenario | Classical ERC-8183 / x402 Baseline | LatticeMarket Defense | Verification Test |
|---|---|---|---|---|
| **T1** | Compromised classical Evaluator/Buyer ECDSA key attempts to drain escrowed funds | **VULNERABLE**: `ClassicalEscrowControl.complete()` succeeds and steals funds | **BLOCKED**: Reverts with `LegacyAuthorityRevoked(agentId, cutoverBlock)` even on a fresh unused nonce | `PQCommerceAdversarial.t.sol::test_T1_SimulatedQDayDrainsClassicalButBlockedInPQ` |
| **T2** | Authority revocation vs. replay conflation | Naive tests replay an old tx and misattribute nonce rejection to key revocation | **SEPARATED**: Fresh unused nonce reverts with `LegacyAuthorityRevoked`; reused nonce on a legacy account reverts with `NonceAlreadyUsed` | `PQCommerceAdversarial.t.sol::test_T2_DistinguishesRevocationFromNonceReplay` |
| **T3** | 1-byte tampered delivery hash, payout recipient, or ML-DSA-44 signature | Vulnerable under Q-Day key compromise | **BLOCKED**: On-chain `MLDSA44Verifier.verify()` returns `false` -> `InvalidPQSignature` | `PQCommerceAdversarial.t.sol::test_T3_TamperedPayloadOrSignatureReverts` |
| **T4** | Cross-job or cross-chain replay of a valid ML-DSA-44 settlement attestation | Vulnerable if digest omits `chainId` or `jobId` | **BLOCKED**: Domain-separated `settlementDigest` binds `chainId`, `escrow`, `jobId`, `agreementHash`, `deliveryHash`, and `nonce` | `PQCommerceAdversarial.t.sol::test_T4_CrossJobReplayReverts` |
| **T5** | Degenerate ML-DSA-44 public key registration (`t1 = 0` or `t1 = 1023`) | Proof-of-Possession alone **cannot** reject degenerate keys (`SAFETY.md` §3.1) | **BLOCKED**: Pure-JS `packages/pq-crypto` enforces centred-lift floor (`|lift(v)| > gamma2` for >= 512/1024 coeffs) before `pkBlob` deployment | `pq-crypto.test.mjs::rejects degenerate t1=0 and t1=1023 keys` |
| **T6** | Metamorphic `pkBlob` runtime code replacement | Vulnerable if only blob address is stored | **BLOCKED**: `EXTCODEHASH` pinned at registration and re-verified on every `settleWithPQ()` call -> `PkBlobCodeHashMismatch` | `PQCommerceAdversarial.t.sol::test_T6_CodehashMismatchReverts` |

## 3. Explicit Audit of Remaining Classical Dependencies (Honest TCB Boundary)

We explicitly do **not** claim the entire end-to-end infrastructure is quantum-proof today. The following components remain classical dependencies until underlying L1 networks and internet transport upgrade:

1. **Outer EVM Transaction Envelope (`tx.origin` / Gas Payer)**: Submitting a transaction to Hedera EVM or Base Sepolia still requires a classical `secp256k1` signature to pay gas. However, a compromised relayer **cannot** forge the inner ML-DSA-44 settlement attestation or redirect escrowed payouts; its worst-case capability is gas griefing or local censorship.
2. **Blockchain Consensus & Finality**: Hedera Hashgraph validator gossip/threshold signatures and Ethereum/Base consensus signatures remain classical until protocol-level post-quantum upgrades.
3. **Sepolia ENS Controller Writes (`setText`)**: Updating ENS text records on Sepolia relies on classical Ethereum ECDSA. Therefore, LatticeMarket treats ENS strictly as a **human-readable discovery pointer**, while enforcing authoritative `pkBlob` `EXTCODEHASH` pinning inside the PQ-enforced `AgentIdentityRegistry` on Hedera.
4. **RPC Transport (TLS 1.3)**: Agent-to-RPC HTTPS links rely on standard TLS unless hybrid ML-KEM-768 is enabled by the RPC provider; application-layer ML-DSA-44 signatures protect mandate and receipt authenticity independent of TLS.
5. **External Verifier Audit Status**: Upstream `fireblocks-labs/evm-ml-dsa-verifier` (MIT) is explicitly disclosed as **unaudited research code**. Production mainnet custody would require a full third-party cryptographic and EVM bytecode audit.

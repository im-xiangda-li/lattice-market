# LatticeMarket Architecture Specification

## 1. Core Architectural Thesis: Amortized Post-Quantum Commerce

Direct on-chain verification of NIST FIPS 204 ML-DSA-44 signatures costs approximately **1.29M gas** per signature (plus 2,420 bytes of calldata and a one-time ~4.4M–5.0M gas deployment for the 20,545-byte expanded `pkBlob`). Naively placing every discovery quote, negotiation counter-offer, delivery receipt, and verification attestation on-chain would burn **~3.87M gas per job**, making autonomous agent commerce economically infeasible.

**LatticeMarket resolves this paradox via Amortized Post-Quantum Commerce**:
1. **Off-Chain PQ Commercial Layer (`~2 ms`, 0 gas)**: Buyer, Seller, and Verifier agents sign and cross-verify AP2-style Commercial Mandates (`Intent`, `Cart`, `Payment`) and Delivery Receipts off-chain using pure JavaScript FIPS 204 ML-DSA-44 (`@noble/post-quantum`). Every off-chain artifact hash is optionally anchored to a Hedera Consensus Service (HCS) topic for sub-cent fair-ordered auditability.
2. **On-Chain PQ Settlement Boundary (`1` verify ≈ `1.29M` gas, 67% gas savings)**: An ERC-8183-aligned conditional escrow (`PQCommerceEscrow.sol`) enforces **real on-chain FIPS 204 ML-DSA-44 verification** strictly at the irreversible fund-release boundary (with an optional bilateral `2-of-2` mode for high-value escrows exceeding `bilateralThreshold`).

## 2. Four-Actor Autonomous Economic Model

- **Buyer Agent (`buyer.latticemarket.eth`)**: Resolves candidate sellers via Sepolia ENS subnames and `AgentIdentityRegistry.sol`, compares quoted price against required cryptographic trust tier (`PQ_ENFORCED` vs. `LEGACY_ECDSA`), rejects legacy-only sellers, negotiates price down (`0.15 -> 0.10 HBAR`), signs an AP2-style PQ Payment Mandate, and funds conditional escrow.
- **Seller Agent A (`seller-pq.latticemarket.eth`, `PQ_ENFORCED`)**: Advertises a deterministic *DeFi Pool Risk & Liquidity Intelligence Report* (backed by live Uniswap pool telemetry), countersigns the bilateral agreement with ML-DSA-44, delivers the payload + PQ Delivery Receipt, **earns `0.09 HBAR` net revenue from an external counterparty**, and **pays `0.01 HBAR` verification fee to the Verifier Agent** (forming a self-funding earn-and-spend agent ledger verifiable on HashScan).
- **Seller Agent B (`seller-legacy.latticemarket.eth`, `LEGACY_ECDSA`)**: Undercuts on price (`0.12 HBAR`) but lacks post-quantum enforcement; autonomously rejected by Buyer Agent's risk policy.
- **Verifier Agent (`verifier.latticemarket.eth`, `PQ_ENFORCED`)**: Audits deliverable schema, deterministic `keccak256(payload) == deliveryHash`, Seller's ML-DSA-44 receipt signature, and Buyer's ML-DSA-44 mandate signature; signs a domain-separated ML-DSA-44 Settlement Attestation and triggers `PQCommerceEscrow.settleWithPQ()`.

## 3. On-Chain Contract Modules (`contracts/src/`)

1. **`AgentIdentityRegistry.sol`** (ERC-8004-aligned):
   - Stores per-agent service capability hash, base price, ENS handle, classical controller, payout address, `AuthMode { LEGACY_ECDSA, PQ_ENFORCED }`, pinned `pkBlob` address, `EXTCODEHASH`, and canonical `pkTrHash`.
   - Enforces irreversible classical-to-PQ authority migration (`cutoverToPQ`) gated by live on-chain ML-DSA-44 Proof-of-Possession to prevent self-bricking.
2. **`PQCommerceEscrow.sol`** (ERC-8183-aligned):
   - Strict job FSM: `NONE -> FUNDED -> DELIVERED -> SETTLED | REJECTED | EXPIRED`.
   - Automatic revenue & cost split on settlement: Seller receives `price - verifierFee` and Verifier receives `verifierFee`, emitting structured `AgentLedgerEntry` events for HashScan auditing.
   - Re-verifies `pkBlob.codehash == pinnedCodeHash` (`SAFETY.md` §3.2) on every settlement call and enforces explicit forensic errors (`LegacyAuthorityRevoked` checked prior to nonce consumption, contrasted against `NonceAlreadyUsed`, `InvalidPQSignature`, and `PkBlobCodeHashMismatch`).
3. **`ClassicalEscrowControl.sol`**:
   - Minimal 60-line classical ERC-8183 control contract authorizing settlement strictly via classical `msg.sender == job.evaluator`, used solely for reproducible side-by-side Simulated Q-Day experiments.

## 4. Multi-Chain & Hedera Native Architecture

- **Hedera Testnet (`chainId 296`) — Primary Execution & Consensus**:
  - **HSCS (Cancun EVM)**: Hosts `f1600Helper`, `MLDSA44Verifier`, agent `pkBlob`s, `AgentIdentityRegistry`, `PQCommerceEscrow`, and `ClassicalEscrowControl`.
  - **HCS (Hedera Consensus Service)**: Fair-ordered immutable audit topic recording off-chain mandate hashes, delivery hashes, and Q-Day attack rejections.
  - **Hedera Agent Kit v4 Plugin & Policy (`packages/hedera-plugin/`)**: Exposes discovery, mandate signing, escrow settlement, and `PQEnforcedPolicy` guardrails via Hedera Agent Kit v4 interfaces.
  - **Hedera Mirror Node API**: Supplies independent balance, transaction, and HCS topic proofs to the browser console.
- **Ethereum Sepolia (`chainId 11155111`) — Lightweight ENS Discovery**:
  - Avoids Sepolia's ~33.7M gas state-creation cost for 21KB PQ bytecode; registers live Sepolia ENS names & text records mapping human-readable agent identities to Hedera contract addresses and PQ trust tiers.
- **Base Sepolia (`chainId 84532`) — Hot Standby EVM Deployment**:
  - Mirrors the full Cancun EVM contract suite as an independent L2 verification deployment.

# LatticeMarket Product Requirements Document (PRD) & Hedera Network Impact

## 1. Problem Statement

Autonomous AI agents are rapidly evolving into independent economic actors that discover services, negotiate prices, and settle payments across protocols (x402, AP2, ERC-8004, ERC-8183). Yet the entire 2026 agentic commerce stack inherits two structural fragilities:
1. **Pay-First Trust Gap**: Stateless micropayment rails like x402 pay upfront without cryptographic proof that the delivered digital service matches agreed specifications.
2. **Classical Key Mortality**: Long-lived agent identities, reputations, and escrow evaluators rely exclusively on classical ECDSA keys. Under a classical credential compromise or future cryptographically relevant quantum adversary, an attacker can hijack an agent's identity or forge escrow release instructions.

## 2. Solution Overview

**LatticeMarket** provides a four-actor post-quantum verifiable agent-to-agent commerce protocol deployed primarily on **Hedera Testnet** with live **Sepolia ENS** discovery and **Uniswap** pool telemetry:
- Agents register verifiable ML-DSA-44 public keys (`pkBlob` + `EXTCODEHASH`) and advertise services via ENS subnames.
- Off-chain negotiation and delivery receipts execute in pure JavaScript (`~2 ms`, 0 gas) and log immutable hashes to **Hedera Consensus Service (HCS)**.
- Conditional funds release through an ERC-8183-aligned **Hedera Smart Contract Service (HSCS)** escrow gated by real on-chain **FIPS 204 ML-DSA-44** signature verification, automatically recording an external-counterparty **Agent Revenue & Cost Ledger** (Seller earns from Buyer and pays Verifier).

## 3. Hedera Integration Architecture (Multi-Service Depth)

| Hedera Service / Tool | Concrete Role in LatticeMarket | Why Hedera? |
|---|---|---|
| **HSCS (Cancun EVM)** | Runs `f1600Helper`, `MLDSA44Verifier`, `AgentIdentityRegistry`, `PQCommerceEscrow`, and `ClassicalEscrowControl` | Supports Cancun `MCOPY` and 24KB contracts cleanly at ~5.3M setup gas (vs. ~33.7M gas spike on Ethereum Sepolia L1) with predictable sub-cent HBAR fees. |
| **HCS (Consensus Service)** | Immutable, fair-ordered audit topic recording off-chain PQ Mandate hashes, Delivery Receipt hashes, and Simulated Q-Day attack rejections | $0.0001/message consensus ordering solves off-chain commercial dispute auditability without bloating EVM gas. |
| **Hedera Agent Kit v4 Plugin & Policy** | `packages/hedera-plugin/` packages LatticeMarket discovery, mandate signing, settlement tools, and `PQEnforcedPolicy` using v4 `Plugin`/`Policy` conventions | Makes post-quantum commerce guardrails drop-in reusable for any Hedera AI agent. |
| **Hedera Mirror Node API** | Independent client-side verification of live agent balances, contract receipts, and HCS audit messages | Gives judges frictionless HashScan + Mirror Node transparency without a centralized backend. |

## 4. Hedera Network Impact Projection

- **New Account Creation**: Every Buyer, Seller, and Verifier agent operates an independent Hedera account (3 distinct accounts created in the live MVP alone; scales linearly with multi-agent fleets).
- **Monthly Active Accounts (MAA)**: Autonomous earn-and-spend agents continuously receive external Buyer payouts and pay Verifier attestation fees on every completed job.
- **Transactions Per Second (TPS)**: Each commercial job generates `2–3` HCS consensus messages (Mandate, Delivery, Audit) plus `2` HSCS contract transactions (Fund/Deliver + PQ Settle), driving sustained recurring Hedera TPS.

## 5. Lean Business Model Canvas & Go-To-Market (GTM)

- **Customer Segments**: Autonomous DeFi research/trading agents, institutional AI treasury operators, enterprise API marketplaces requiring post-quantum compliance.
- **Value Proposition**: Drop-in conditional escrow + NIST FIPS 204 post-quantum settlement with 67% lower gas cost than naive all-on-chain PQ designs.
- **Revenue Model**: Minimal protocol settlement fee (e.g., `10–25 bps` on escrowed volume) + Verifier agent attestation marketplace fees (`10%` of job value in MVP).
- **Go-To-Market Roadmap**:
  - *Phase 1 (Hackathon MVP)*: Open-source Hedera Testnet + Sepolia ENS + Hedera Agent Kit v4 plugin + reproducible Q-Day security suite.
  - *Phase 2 (Q1 2027)*: Third-party cryptographic audit of ML-DSA verifier wrapper, HTS USDC settlement rails, and HCS-10 OpenConvAI native transport adapter.
  - *Phase 3 (Q2 2027)*: Production mainnet deployment for high-value institutional agent treasuries and multi-verifier quorum slashing.

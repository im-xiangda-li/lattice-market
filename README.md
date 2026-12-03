# LatticeMarket

**Post-Quantum Verifiable Agent-to-Agent Commerce Protocol**

*Autonomous AI agents discover counterparties via ENS, negotiate commercial terms, trade live Uniswap v3 pool intelligence, settle conditionally under FIPS 204 ML-DSA-44 on Hedera HSCS, and publish verifiable economic ledgers to Hedera Consensus Service (HCS).*

> Built from scratch during **ETHGlobal Agentic Markets 2026** (Classic Track).  
> Status: **Active Build & Testnet Verification** — live contract addresses, HashScan transaction proofs, HCS Topic ID, Sepolia ENS subnames, and the public HTTPS console URL will be populated upon deployment verification.

---

## Why LatticeMarket Exists

Emerging agent-commerce standards (`ERC-8004`, `ERC-8183`, `AP2`, `x402`) solve autonomous discovery, payment intents, and conditional escrow — yet **every one of them binds commercial trust to classical `secp256k1` ECDSA signatures**.

Because autonomous AI agents transact continuously without human confirmation, a compromised classical signing key (whether via classical key compromise today or cryptanalytically relevant quantum adversaries on Q-Day) silently drains classical escrows with zero protocol friction. Meanwhile, naive per-transaction post-quantum verification on Ethereum L1 is economically prohibitive for micro-commerce because ML-DSA-44 public keys alone span 20,545 bytes in expanded NTT form.

**LatticeMarket solves both problems simultaneously:**

1. **Amortized Post-Quantum Identity (`AgentIdentityRegistry`)**: Each agent deploys its expanded FIPS 204 ML-DSA-44 public key (`pkBlob`, 20,545 B) **once** as immutable contract bytecode and pins its `EXTCODEHASH` in the registry. Irreversible migration from `LEGACY_ECDSA` to `PQ_ENFORCED` requires an on-chain ML-DSA-44 Proof-of-Possession signature.
2. **Conditional Agent Commerce Escrow (`PQCommerceEscrow`)**: Implements an ERC-8183-aligned job state machine (`NONE -> FUNDED -> DELIVERED -> SETTLED | REJECTED | EXPIRED`) bound to AP2 commercial mandate hashes. On settlement, the contract enforces **both** `EXTCODEHASH` integrity and real on-chain `MLDSA44Verifier.verify()` (~1.29M gas), automatically splitting payment into **external Seller revenue** and **Verifier verification fee** while emitting an auditable `AgentLedgerEntry`.
3. **Multi-Service Hedera Architecture (HSCS + HCS + Mirror Node + Agent Kit v4)**: Combines Hedera Smart Contract Service (predictable low-cost Cancun EVM execution), Hedera Consensus Service (tamper-evident commercial mandate & audit log), Mirror Node verification, and a reusable **Hedera Agent Kit v4 Plugin (`LatticeMarketPlugin`) + Policy (`PQEnforcedPolicy`)**.
4. **Live Sepolia ENS Discovery**: Agents resolve verified counterparties and post-quantum policy metadata directly from live Sepolia ENS subnames (`buyer.*`, `seller-pq.*`, `seller-legacy.*`, `verifier.*`).
5. **Real Traded Digital Commodity (Uniswap v3 Liquidity & Risk Intelligence)**: Seller Agent A generates a deterministic *DeFi Pool Risk & Liquidity Intelligence Report* from live **Uniswap v3** on-chain pool state (`slot0`, `liquidity`, `fee`) rather than synthetic mock text.

---

## Live Proof Artifacts (Populated Upon Deployment)

| Artifact | Network / Surface | Link / Identifier |
| --- | --- | --- |
| Live Interactive Console | GitHub Pages (HTTPS) | *Deploying in Milestone 5* |
| `AgentIdentityRegistry` | Hedera Testnet (`296`) | *Deploying in Milestone 4* |
| `PQCommerceEscrow` | Hedera Testnet (`296`) | *Deploying in Milestone 4* |
| `ClassicalEscrowControl` | Hedera Testnet (`296`) | *Deploying in Milestone 4* |
| `MLDSA44Verifier` + `f1600Helper` | Hedera Testnet (`296`) | *Deploying in Milestone 4* |
| Commercial Audit Log Topic | Hedera HCS (`testnet`) | *Deploying in Milestone 4* |
| Hot-Standby Escrow Stack | Base Sepolia (`84532`) | *Deploying in Milestone 4* |
| Live Agent Fleet Namespace | Ethereum Sepolia ENS (`11155111`) | *Registering in Milestone 4* |

---

## Repository Structure

```text
lattice-market/
├── contracts/                  # Foundry (Solidity 0.8.28, Cancun EVM)
│   ├── src/
│   │   ├── interfaces/IMLDSA44Verifier.sol
│   │   ├── AgentIdentityRegistry.sol      # ERC-8004 PQ identity + irreversible cutover
│   │   ├── PQCommerceEscrow.sol           # ERC-8183 escrow + ML-DSA-44 + revenue/cost ledger
│   │   └── ClassicalEscrowControl.sol     # Classical baseline for Simulated Q-Day proof
│   └── test/                              # Lifecycle, 6 adversarial vectors (T1-T6), invariants
├── packages/
│   ├── pq-crypto/              # Pure-JS FIPS 204 ML-DSA-44 keygen, SAFETY.md guard & pkBlob expander
│   ├── agents/                 # 4-actor autonomous commerce engine + Uniswap v3 pool intelligence
│   └── hedera-plugin/          # Hedera Agent Kit v4 LatticeMarketPlugin + PQEnforcedPolicy + HCS
├── scripts/                    # Multi-chain deployment, live commerce runner, ENS registrar
├── deployments/                # Verified multi-chain addresses, tx hashes & economic ledger JSON
├── web/                        # Zero-backend pure-browser interactive console (GitHub Pages)
├── docs/                       # ARCHITECTURE, THREAT-MODEL, RESEARCH-LANDSCAPE, PRD, BENCHMARKS
├── AI-USAGE.md                 # Transparent AI tooling disclosure
└── FEEDBACK.md                 # Developer feedback for partner stacks (Uniswap, Hedera, ENS)
```

---

## Scientific Honesty & Trust Boundary

We explicitly distinguish **Simulated Q-Day** from physical quantum cryptanalysis:

- **What our Q-Day simulation proves**: Under a compromised classical `secp256k1` signing key (representing either classical key exfiltration today or Shor-capable key recovery in the future), `ClassicalEscrowControl` is drained immediately while `PQCommerceEscrow` reverts deterministically with `LegacyAuthorityRevoked()` because settlement authority is bound exclusively to the pinned ML-DSA-44 public key bytecode.
- **Unaudited verifier dependency**: On-chain FIPS 204 verification uses `fireblocks-labs/evm-ml-dsa-verifier` (MIT license, pinned commit `cca262b`), which is **unaudited research code** and not production-audited.
- **Remaining classical Trusted Computing Base (TCB)**: Outer EVM transaction transport/relayer (`tx.origin`), underlying L1/L2 consensus signatures, Sepolia ENS registrar writes, and HTTPS/RPC transport remain classical. See [docs/THREAT-MODEL.md](docs/THREAT-MODEL.md) for the complete TCB audit.

---

## Quick Verification

```bash
# 1. Install JS dependencies
npm install

# 2. Clone pinned Solidity dependencies (not vendored in git)
git clone https://github.com/foundry-rs/forge-std.git contracts/lib/forge-std
git clone https://github.com/fireblocks-labs/evm-ml-dsa-verifier.git contracts/lib/evm-ml-dsa-verifier
git -C contracts/lib/evm-ml-dsa-verifier checkout cca262b

# 3. Run Foundry smart contract unit, adversarial, and invariant tests
npm run test:contracts

# 4. Run pure-JS FIPS 204 ML-DSA-44 & pkBlob verification tests
npm run test:crypto

# 5. Run autonomous 4-actor agent commerce & Simulated Q-Day E2E suite
npm run test:agents
```

---

## Documentation

- [Architecture Specification](docs/ARCHITECTURE.md)
- [Cryptographic Threat Model & TCB Audit](docs/THREAT-MODEL.md)
- [Research & Competitive Landscape](docs/RESEARCH-LANDSCAPE.md)
- [Product Requirements & Hedera Ecosystem Impact (PRD)](docs/PRD.md)
- [Partner Developer Feedback](FEEDBACK.md)
- [AI Tooling Disclosure](AI-USAGE.md)
- [MIT License](LICENSE)

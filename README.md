# LatticeMarket

**Post-Quantum Verifiable Agent-to-Agent Commerce Protocol**

*Autonomous AI agents discover counterparties via live Sepolia ENSv2, negotiate commercial terms, trade deterministic Uniswap v3 pool intelligence, settle conditionally under real on-chain NIST FIPS 204 ML-DSA-44 verification, and publish verifiable economic ledgers to Hedera Consensus Service (HCS).*

> Built from scratch during **ETHGlobal Agentic Markets 2026** (Classic Track).  
> **Live Interactive Console (HTTPS)**: [https://im-xiangda-li.github.io/lattice-market/](https://im-xiangda-li.github.io/lattice-market/)

---

## Why LatticeMarket Exists

Emerging agent-commerce standards (`ERC-8004`, `ERC-8183`, `AP2`, `x402`) solve autonomous discovery, payment intents, and conditional escrow — yet **every one of them binds settlement authority exclusively to classical `secp256k1` ECDSA signatures**.

Because autonomous AI agents transact continuously without human confirmation, a compromised classical signing key (whether via classical key exfiltration today or Shor-capable quantum adversaries on Q-Day) silently drains classical escrows with zero protocol friction. Meanwhile, naive per-step post-quantum verification on-chain burns ~4.54M gas per job because FIPS 204 ML-DSA-44 public keys span 20,545 bytes in expanded NTT form.

**LatticeMarket solves both problems via Amortized Post-Quantum Commerce:**

1. **Amortized Post-Quantum Identity (`contracts/src/AgentIdentityRegistry.sol`)**: Each agent deploys its expanded FIPS 204 ML-DSA-44 public key (`pkBlob`, 20,545 B) **once** as immutable contract bytecode and pins its `EXTCODEHASH`. Irreversible migration from `LEGACY_ECDSA` to `PQ_ENFORCED` requires an on-chain ML-DSA-44 Proof-of-Possession signature (`~1.39M gas`).
2. **Conditional Agent Commerce Escrow (`contracts/src/PQCommerceEscrow.sol`)**: Implements an ERC-8183-aligned job state machine (`NONE -> FUNDED -> DELIVERED -> SETTLED | REJECTED | EXPIRED`) bound to AP2 commercial mandate hashes. Off-chain negotiation and delivery receipts sign in pure JS (`~2.5 ms`, `0 gas`), while on-chain `settleWithPQ()` enforces real on-chain `MLDSA44Verifier.verify()` (`1,514,664 gas`, **66.7% cheaper than naive 3-verify**), automatically splitting funds into **external Seller revenue** (`90%`) and **Verifier attestation fee** (`10%`) while emitting `AgentLedgerEntry`.
3. **Live Hedera Integration (HCS + Mirror Node + Agent Kit v4 Plugin/Policy + HSCS Deploy Pipeline)**: Publishes immutable commercial audit records to live Hedera Testnet HCS Topic [`0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662), verifies live consensus state via Hedera Mirror Node, and ships a reusable Hedera Agent Kit v4 plugin (`LatticeMarketPlugin`) + guardrail (`PQEnforcedPolicy`) in `packages/hedera-plugin/src/index.mjs`.
4. **Live Ethereum Sepolia ENSv2 Agent Fleet (`latticemarket2026.eth`)**: Registers a real `.eth` domain on live **ENSv2 Sepolia** (`ETHRegistrar` `0xf633e7fc...`) with a dedicated `UserRegistry` + `PermissionedResolver` serving 4 live resolving subnames (`buyer`, `seller-pq`, `seller-legacy`, `verifier`) carrying structured `agent.pqMode`, `agent.pkBlob`, `agent.pkCodeHash`, and `agent.hcsTopic` text records.
5. **Real Traded Digital Commodity — Live Uniswap v3 Pool Intelligence**: Seller Agent A queries live on-chain **Uniswap v3** pool state (`slot0`, `liquidity`, `fee`, `tickSpacing`, `token0`, `token1`) via public Ethereum RPC to deliver a deterministic, Verifier-recomputable *DeFi Pool Risk & Liquidity Intelligence Report*.

---

## Live Verified Multi-Chain Proof Artifacts

| Artifact | Network | Live Address / Identifier | Verifiable Explorer Proof |
| --- | --- | --- | --- |
| **Live Interactive Console** | GitHub Pages (HTTPS) | Pure-browser ML-DSA-44 + Live RPCs | [Open Live App ↗](https://im-xiangda-li.github.io/lattice-market/) |
| **HCS Commercial Audit Topic** | Hedera Testnet (`296`) | `0.0.11716662` (4 verified msgs) | [HashScan Topic ↗](https://hashscan.io/testnet/topic/0.0.11716662) · [Mirror API ↗](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11716662/messages) |
| **ENSv2 Parent Domain** | Ethereum Sepolia (`11155111`) | `latticemarket2026.eth` | [Sepolia Register Tx ↗](https://sepolia.etherscan.io/tx/0x25539953daeb675e5a6075587bc60f4e83fd151ff63b44dd911aad6c45d6644e) |
| **ENSv2 `UserRegistry` + `PermissionedResolver`** | Ethereum Sepolia (`11155111`) | `0x54c8f2b1...6ca8` / `0x1d95eD54...4097` | [Resolver on Etherscan ↗](https://sepolia.etherscan.io/address/0x1d95eD54914854b1441843456B7e938Ab2E34097) |
| **`f1600Helper` + `MLDSA44Verifier`** | Base Sepolia (`84532`) | `0x1f966a37...f933` / `0x5678d65a...3b7c` | [Verifier on BaseScan ↗](https://sepolia.basescan.org/address/0x5678d65a733ed3ae50eedf2ee3dd0dafa9b23b7c) |
| **`AgentIdentityRegistry`** | Base Sepolia (`84532`) | `0xd70c25f5f0a6122511bda3dfb4039247b1e74f3c` | [Registry on BaseScan ↗](https://sepolia.basescan.org/address/0xd70c25f5f0a6122511bda3dfb4039247b1e74f3c) |
| **`PQCommerceEscrow`** | Base Sepolia (`84532`) | `0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a` | [Escrow on BaseScan ↗](https://sepolia.basescan.org/address/0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a) |
| **`ClassicalEscrowControl`** | Base Sepolia (`84532`) | `0x951e63076df75d4ec2ea5376072e5111727e2192` | [Control on BaseScan ↗](https://sepolia.basescan.org/address/0x951e63076df75d4ec2ea5376072e5111727e2192) |
| **Live Real ML-DSA-44 Settlement (`settleWithPQ`)** | Base Sepolia (`84532`) | `1,514,664 gas` (real Cancun verify) | [Settle Tx on BaseScan ↗](https://sepolia.basescan.org/tx/0x785ff4059d3235a4fc3c75b2ca196562b9f00ca3455496b0000e6d16d3fdca16) |
| **Live Simulated Q-Day Comparison** | Base Sepolia (`84532`) | Classical **DRAINED** vs PQ **REVERTED** | [Classical Drain ↗](https://sepolia.basescan.org/tx/0xa4c0baa368c0260dcf09549d24057642d5031f64d25ba75ae2a3cec60de148c6) · [PQ Blocked ↗](https://sepolia.basescan.org/tx/0xead32e0b71a3ca7f62b5d12299cd61b3974c41a015d60fe4b012cec0c109af3c) |

---

## Partner Integration Code Pointers

### Uniswap Foundation Integration (`FEEDBACK.md` Included)
- **Pool ABI & Curated Pool Definitions**: [`packages/agents/src/uniswap-telemetry.mjs#L8-L41`](packages/agents/src/uniswap-telemetry.mjs#L8-L41)
- **Exact Q64.96 `sqrtPriceX96` BigInt Fixed-Point Pricing**: [`packages/agents/src/uniswap-telemetry.mjs#L47-L79`](packages/agents/src/uniswap-telemetry.mjs#L47-L79)
- **Live On-Chain Uniswap v3 Pool Reader (`slot0`, `liquidity`, `fee`, `tickSpacing`)**: [`packages/agents/src/uniswap-telemetry.mjs#L135-L240`](packages/agents/src/uniswap-telemetry.mjs#L135-L240)
- **Verifier Agent Deterministic Re-Audit**: [`packages/agents/src/uniswap-telemetry.mjs#L246-L295`](packages/agents/src/uniswap-telemetry.mjs#L246-L295)
- **Developer Feedback Document**: [`FEEDBACK.md`](FEEDBACK.md)

### Hedera Integration
- **Hedera Agent Kit v4 `PQEnforcedPolicy` & `LatticeMarketPlugin`**: [`packages/hedera-plugin/src/index.mjs#L156-L343`](packages/hedera-plugin/src/index.mjs#L156-L343)
- **Native HCS Topic Creation, Message Submission & Mirror Node Reader**: [`packages/hedera-plugin/src/index.mjs#L21-L148`](packages/hedera-plugin/src/index.mjs#L21-L148)
- **Live HCS Audit Bootstrap & Full HSCS Deployment Scripts**: [`scripts/bootstrap-hedera-hcs.mjs`](scripts/bootstrap-hedera-hcs.mjs), [`scripts/deploy-hedera-testnet.mjs`](scripts/deploy-hedera-testnet.mjs)

### ENS (ENSv2 Sepolia) Integration
- **Live ENSv2 `VerifiableFactory` (`UserRegistry` + `PermissionedResolver`) & 4 Subnames Provisioning**: [`scripts/register-sepolia-ens.mjs`](scripts/register-sepolia-ens.mjs)
- **Live Browser ENSIP-10 `resolve()` Fleet Client**: [`web/src/lib/liveClients.ts#L31-L101`](web/src/lib/liveClients.ts#L31-L101)

---

## Scientific Honesty & Trust Boundary

We explicitly distinguish **Simulated Q-Day** from physical quantum cryptanalysis:

- **What Simulated Q-Day proves**: Under a compromised classical `secp256k1` signing key, `ClassicalEscrowControl` is drained immediately (`0xa4c0baa...`) while `PQCommerceEscrow` reverts deterministically with `LegacyAuthorityRevoked()` (`0xead32e0...`) even on a brand-new unused nonce (`999999`).
- **Unaudited verifier dependency**: On-chain FIPS 204 verification uses `fireblocks-labs/evm-ml-dsa-verifier` (MIT, commit `cca262b`), which is explicitly disclosed as **unaudited research code**.
- **Remaining classical Trusted Computing Base (TCB)**: Outer EVM gas-payer relayer (`tx.origin`), underlying L1/L2 consensus signatures, Sepolia ENSv2 administrative writes, and HTTPS/RPC TLS transport remain classical. See [`docs/THREAT-MODEL.md`](docs/THREAT-MODEL.md) for the complete TCB audit.

---

## Reproducible Verification Commands

```bash
# 1. Install dependencies
npm install

# 2. Clone pinned Solidity dependencies (excluded from git)
git clone --depth 1 https://github.com/foundry-rs/forge-std.git contracts/lib/forge-std
git clone https://github.com/fireblocks-labs/evm-ml-dsa-verifier.git contracts/lib/evm-ml-dsa-verifier
git -C contracts/lib/evm-ml-dsa-verifier checkout cca262b
forge build --root contracts/lib/evm-ml-dsa-verifier --skip test --skip script --evm-version cancun --out out-cancun

# 3. Run Foundry unit, adversarial (T1-T6), and stateful invariant tests (13/13 pass, 6,144 fuzz calls)
npm run test:contracts

# 4. Run pure-JS FIPS 204 ML-DSA-44, SAFETY.md §3.1 degeneracy guard, and prepare.py parity tests
npm run test:crypto

# 5. Run 4-actor autonomous commerce & live Uniswap v3 E2E test + Hedera Agent Kit v4 plugin tests
npm run test:agents
node packages/hedera-plugin/test/hedera-plugin.test.mjs

# 6. Run full REAL Cancun MLDSA44Verifier + f1600Helper end-to-end suite on local Anvil
node scripts/run-anvil-real-e2e.mjs

# 7. Build static web console
npm run build:web
```

---

## Documentation Index

- [Architecture Specification](docs/ARCHITECTURE.md)
- [Cryptographic Threat Model & TCB Audit](docs/THREAT-MODEL.md)
- [Empirical Gas & Performance Benchmarks](docs/BENCHMARKS.md)
- [Autonomous Agent Revenue & Cost Ledger](docs/ECONOMIC-LEDGER.md)
- [Research & Competitive Landscape](docs/RESEARCH-LANDSCAPE.md)
- [Product Requirements & Hedera Impact (PRD)](docs/PRD.md)
- [Partner Developer Feedback](FEEDBACK.md)
- [AI Tooling Disclosure](AI-USAGE.md)
- [MIT License](LICENSE)

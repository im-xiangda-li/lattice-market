# LatticeMarket

**Post-Quantum Verifiable Agent-to-Agent Commerce Protocol**

*Autonomous AI agents discover counterparties via live Sepolia ENSv2, enforce post-quantum counterparty policies, trade deterministic Uniswap v3 pool intelligence, settle conditionally under real on-chain NIST FIPS 204 ML-DSA-44 verification on Hedera HSCS and Base Sepolia, and anchor verifiable economic ledgers to Hedera Consensus Service (HCS).*

> Built solo from scratch during **ETHGlobal Agentic Markets 2026** (Classic Track) by **Xiangda Li** — a traditional finance practitioner based in Australia passionate about Web3, autonomous AI agents, and post-quantum settlement security.  
> **Live Interactive Console (HTTPS)**: [https://im-xiangda-li.github.io/lattice-market/](https://im-xiangda-li.github.io/lattice-market/)  
> **Pitch Deck (Google Slides)**: [LatticeMarket Deck](https://docs.google.com/presentation/d/1ZVMElULqb9OgdalKm6f4qOsyIOCyF5UYLbtWoCJb5gg/edit)

---

## Interactive Console Preview

![LatticeMarket Commerce Studio — Live Agent Topology, Gas Amortization, and Atomic Settlement](docs/assets/console-commerce-studio.png)

| Simulated Q-Day Attack Workbench & 2,420 B Signature Bit-Flip Inspector | Live Multi-Chain Proof Explorer (Sepolia ENSv2 + Hedera HCS) |
| :---: | :---: |
| ![Q-Day Attack Workbench](docs/assets/console-qday-workbench.png) | ![Multi-Chain Proofs](docs/assets/console-multichain-proofs.png) |

### 60-Second Judge Walkthrough (Zero Wallet Friction, Pure Browser Cryptography)

1. **Commerce Studio** — Click **`Run Live Commerce Cycle`** to execute real pure-JS FIPS 204 ML-DSA-44 key generation, `SAFETY.md §3.1` degeneracy screening, AP2 mandate signing (`0 gas`), and live Ethereum Mainnet Uniswap v3 pool queries (`USDC/WETH 0.05%` or `WBTC/WETH 0.30%`). Toggle **`PQEnforcedPolicy: ON / OFF`** to watch Buyer Agent switch between rejecting and routing to cheaper legacy ECDSA `seller-legacy`, and click any topology node to inspect live addresses and hashes.
2. **Q-Day Attack Lab** — Click **`Fire Compromised secp256k1 Key`** to watch the identical stolen classical Evaluator key drain `ClassicalEscrowControl.sol` while reverting deterministically in `PQCommerceEscrow.sol` (`LegacyAuthorityRevoked`). Click **any byte** inside the live 2,420-byte ML-DSA-44 hex grid to flip 1 bit and watch browser FIPS 204 verification fail in ~2–4 ms.
3. **Multi-Chain Proofs** — Click **`Query Sepolia ENSv2 Live`** to resolve `latticemarket2026.eth` subnames directly against our deployed ENSv2 `PermissionedResolver`, and expand any message (`#1–#5`) streamed live from Hedera Testnet Mirror Node for HCS Topic `0.0.11716662`.

---

## Why LatticeMarket Exists

Emerging agent-commerce standards (`ERC-8004`, `ERC-8183`, `AP2`, `x402`) solve autonomous discovery, payment intents, and conditional escrow — yet **every one of them binds settlement authority exclusively to classical `secp256k1` ECDSA signatures**.

Because autonomous AI agents transact continuously without human confirmation, a compromised classical signing key silently drains classical escrows with zero protocol friction. Meanwhile, naive per-step post-quantum verification on-chain burns ~4.54M gas per job because FIPS 204 ML-DSA-44 public keys span 20,545 bytes in expanded NTT form.

**LatticeMarket solves both problems via Amortized Post-Quantum Commerce:**

1. **Amortized Post-Quantum Identity (`contracts/src/AgentIdentityRegistry.sol`)**: Each agent deploys its expanded FIPS 204 ML-DSA-44 public key (`pkBlob`, 20,545 B) **once** as immutable contract bytecode and pins its `EXTCODEHASH`. Irreversible migration from `LEGACY_ECDSA` to `PQ_ENFORCED` requires an on-chain ML-DSA-44 Proof-of-Possession signature (`~1.39M gas`).
2. **Conditional Agent Commerce Escrow (`contracts/src/PQCommerceEscrow.sol`)**: Implements an ERC-8183-aligned job state machine (`NONE -> FUNDED -> DELIVERED -> SETTLED | REJECTED | EXPIRED`) bound to AP2 commercial mandate hashes. Off-chain negotiation and delivery receipts sign in pure JS (`~2.5 ms`, `0 gas`), while on-chain `settleWithPQ()` enforces real on-chain `MLDSA44Verifier.verify()` (**`1,514,619 gas` on Hedera HSCS**, **66.7% cheaper than naive 3-verify**), automatically splitting funds into **external Seller revenue (`0.10 HBAR`)** and **Verifier verification cost (`0.01 HBAR`)** (`+0.09 HBAR` net to Seller A) while emitting `AgentLedgerEntry`.
3. **Full Multi-Service Hedera Architecture (HSCS + HCS + Mirror Node + Agent Kit v4 Plugin/Policy + 3 Independent Accounts)**:
   - **HSCS (Cancun EVM)**: Hosts `f1600Helper`, `MLDSA44Verifier`, `AgentIdentityRegistry`, `PQCommerceEscrow`, `ClassicalEscrowControl`, and both `sellerPkBlob` & `verifierPkBlob` (with deterministic address parity across Hedera Testnet & Base Sepolia).
   - **3 Independent External Hedera Agent Accounts**: Buyer (`0.0.11720290`), Seller A (`0.0.11720291`), and Verifier (`0.0.11720292`) — verifiable directly on HashScan.
   - **HCS (Consensus Service)**: Immutable commercial audit Topic [`0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) with 5 Mirror-Node-verified consensus messages (`seq #1–#5`).
   - **Hedera Agent Kit v4**: Reusable `LatticeMarketPlugin` + `PQEnforcedPolicy` in `packages/hedera-plugin/src/index.mjs`.
4. **Live Ethereum Sepolia ENSv2 Agent Fleet (`latticemarket2026.eth`)**: Registered on live **ENSv2 Sepolia** (`ETHRegistrar` `0xf633e7fc...`) with a dedicated `UserRegistry` + `PermissionedResolver` serving 4 active subnames (`buyer`, `seller-pq`, `seller-legacy`, `verifier`) carrying live `agent.pqMode`, `agent.hederaAccount`, `agent.escrowHedera`, `agent.hederaPkBlob`, and `agent.hcsTopic` text records.
5. **Real Traded Digital Commodity — Live Uniswap v3 Pool Intelligence**: Seller Agent A queries live on-chain **Uniswap v3** pool state (`slot0`, `liquidity`, `fee`, `tickSpacing`, `token0`, `token1`) via public Ethereum RPC to deliver a deterministic, Verifier-recomputable *DeFi Pool Risk & Liquidity Intelligence Report*.

---

## Live Verified Multi-Chain Proof Artifacts

| Artifact | Network | Live Address / Identifier | Verifiable Explorer Proof |
| --- | --- | --- | --- |
| **Live Interactive Console** | GitHub Pages (HTTPS) | Pure-browser ML-DSA-44 + Live RPCs | [Open Live App ↗](https://im-xiangda-li.github.io/lattice-market/) |
| **Hedera HSCS `PQCommerceEscrow`** | **Hedera Testnet (`296`)** | `0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a` | [HashScan Contract ↗](https://hashscan.io/testnet/contract/0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a) |
| **Hedera HSCS `MLDSA44Verifier` + `f1600Helper`** | **Hedera Testnet (`296`)** | `0x5678d65a...3b7c` / `0x1f966a37...f933` | [HashScan Verifier ↗](https://hashscan.io/testnet/contract/0x5678d65a733ed3ae50eedf2ee3dd0dafa9b23b7c) |
| **Hedera HSCS Live ML-DSA-44 `settleWithPQ`** | **Hedera Testnet (`296`)** | `1,514,619 gas` (`+0.09` Seller / `+0.01` Verifier) | [HashScan Settle Tx ↗](https://hashscan.io/testnet/transaction/0x706a5016235fc9b7c8eaff9d83fae243d6365ad20722bfff58eb73bcfe23d6df) |
| **Hedera HSCS Live Simulated Q-Day Proof** | **Hedera Testnet (`296`)** | Classical **DRAINED** vs PQ **REVERTED** | [Classical Drain ↗](https://hashscan.io/testnet/transaction/0xcde4ae402b6deaa668cf5506813fd3f4b055b08458f7119776fba1f6a5dff21c) · [PQ Blocked ↗](https://hashscan.io/testnet/transaction/0xb86c2d07da6f2606db56959bc54b32559614f6f1210b3f18e4a1514b8ca583de) |
| **Hedera 3 Independent Agent Accounts** | **Hedera Testnet (`296`)** | Buyer `0.0.11720290` · Seller `0.0.11720291` · Verifier `0.0.11720292` | [Buyer ↗](https://hashscan.io/testnet/account/0.0.11720290) · [Seller A ↗](https://hashscan.io/testnet/account/0.0.11720291) · [Verifier ↗](https://hashscan.io/testnet/account/0.0.11720292) |
| **Hedera HCS Commercial Audit Topic** | **Hedera Testnet (`296`)** | `0.0.11716662` (5 verified consensus msgs) | [HashScan Topic ↗](https://hashscan.io/testnet/topic/0.0.11716662) · [Mirror API ↗](https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11716662/messages) |
| **ENSv2 Domain + `UserRegistry` + `PermissionedResolver`** | **Ethereum Sepolia (`11155111`)** | `latticemarket2026.eth` (`0x1d95eD54...4097`) | [Register Tx ↗](https://sepolia.etherscan.io/tx/0x25539953daeb675e5a6075587bc60f4e83fd151ff63b44dd911aad6c45d6644e) · [Hedera Sync Tx ↗](https://sepolia.etherscan.io/tx/0xe89643e0e8e867cd9a47790c70a32e39a2e2c6a5921e53bc3c6b5fd1ee93f6bb) |
| **Hot-Standby L2 PQ Stack + Live Proof** | **Base Sepolia (`84532`)** | Identical deterministic addresses (`0xf39f...594a`) | [BaseScan Settle Tx ↗](https://sepolia.basescan.org/tx/0x785ff4059d3235a4fc3c75b2ca196562b9f00ca3455496b0000e6d16d3fdca16) · [Q-Day Blocked ↗](https://sepolia.basescan.org/tx/0xead32e0b71a3ca7f62b5d12299cd61b3974c41a015d60fe4b012cec0c109af3c) |

---

## Partner Integration Code Pointers

### Hedera Integration
- **Hedera Agent Kit v4 `PQEnforcedPolicy` & `LatticeMarketPlugin`**: [`packages/hedera-plugin/src/index.mjs#L156-L343`](packages/hedera-plugin/src/index.mjs#L156-L343)
- **Native HCS Topic, Funded Account Creation & Mirror Node Client**: [`packages/hedera-plugin/src/index.mjs#L21-L154`](packages/hedera-plugin/src/index.mjs#L21-L154)
- **Live Hedera HSCS + HCS Deployment & Proof Scripts**: [`scripts/deploy-hedera-testnet.mjs`](scripts/deploy-hedera-testnet.mjs), [`scripts/complete-hedera-live-proof.mjs`](scripts/complete-hedera-live-proof.mjs), [`scripts/bootstrap-hedera-hcs.mjs`](scripts/bootstrap-hedera-hcs.mjs)

### Uniswap Foundation Integration (`FEEDBACK.md` Included)
- **Pool ABI & Curated Pool Definitions**: [`packages/agents/src/uniswap-telemetry.mjs#L8-L41`](packages/agents/src/uniswap-telemetry.mjs#L8-L41)
- **Exact Q64.96 `sqrtPriceX96` BigInt Fixed-Point Pricing**: [`packages/agents/src/uniswap-telemetry.mjs#L47-L79`](packages/agents/src/uniswap-telemetry.mjs#L47-L79)
- **Live On-Chain Uniswap v3 Pool Reader (`slot0`, `liquidity`, `fee`)**: [`packages/agents/src/uniswap-telemetry.mjs#L135-L240`](packages/agents/src/uniswap-telemetry.mjs#L135-L240)
- **Verifier Agent Deterministic Re-Audit**: [`packages/agents/src/uniswap-telemetry.mjs#L246-L295`](packages/agents/src/uniswap-telemetry.mjs#L246-L295)
- **Developer Feedback Document**: [`FEEDBACK.md`](FEEDBACK.md)

### ENS (ENSv2 Sepolia) Integration
- **Live ENSv2 `VerifiableFactory` (`UserRegistry` + `PermissionedResolver`) & 4 Subnames Provisioning**: [`scripts/register-sepolia-ens.mjs`](scripts/register-sepolia-ens.mjs), [`scripts/update-ensv2-hedera-records.mjs`](scripts/update-ensv2-hedera-records.mjs)
- **Live Browser ENSIP-10 `resolve()` Fleet Client**: [`web/src/lib/liveClients.ts#L31-L120`](web/src/lib/liveClients.ts#L31-L120)

---

## Scientific Honesty & Trust Boundary

We explicitly distinguish **Simulated Q-Day** from physical quantum cryptanalysis:

- **What Simulated Q-Day proves**: Under a compromised classical `secp256k1` signing key, `ClassicalEscrowControl` is drained immediately on both Hedera Testnet (`0xcde4ae4...`) and Base Sepolia (`0xa4c0baa...`), while `PQCommerceEscrow` reverts deterministically with `LegacyAuthorityRevoked()` on both Hedera Testnet (`0xb86c2d0...`) and Base Sepolia (`0xead32e0...`) even on a brand-new unused nonce (`999999`).
- **Unaudited verifier dependency**: On-chain FIPS 204 verification uses `fireblocks-labs/evm-ml-dsa-verifier` (MIT, commit `cca262b`), which is explicitly disclosed as **unaudited research code**.
- **Remaining classical Trusted Computing Base (TCB)**: Outer EVM gas-payer relayer (`tx.origin`), underlying L1/L2 consensus signatures, Sepolia ENSv2 administrative writes, and HTTPS/RPC TLS transport remain classical. See [`docs/THREAT-MODEL.md`](docs/THREAT-MODEL.md).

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
- [3:15 Demo Voiceover Script](docs/DEMO-VOICEOVER-SCRIPT.md)
- [Partner Developer Feedback](FEEDBACK.md)
- [AI Tooling Disclosure](AI-USAGE.md)
- [MIT License](LICENSE)

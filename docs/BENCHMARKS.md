# LatticeMarket — Empirical Gas, Performance & Amortization Benchmarks

All measurements below were collected from **real Cancun EVM bytecode executions** (local Foundry/Anvil `--hardfork cancun` and live **Base Sepolia** transactions backed by `fireblocks-labs/evm-ml-dsa-verifier@cca262b` + `f1600_170.hex`) and live Node.js / browser pure-JS runs (`@noble/post-quantum/ml-dsa` + `@lattice-market/pq-crypto`).

---

## 1. On-Chain Cancun EVM Deployment & Execution Gas (Live Base Sepolia Verified)

| Operation | Bytecode / Calldata Size | Measured Gas (Base Sepolia Live) | Frequency | Live BaseScan Tx |
| --- | --- | ---: | --- | --- |
| `f1600Helper` (Keccak-f[1600] raw bytecode) | 21,622 B runtime | `4,716,328` | One-time per chain | [`0x82e705f0...`](https://sepolia.basescan.org/tx/0x82e705f0120a39429c78a8efd06088e080219562a2662ad2ff4481368bb0928f) |
| `MLDSA44Verifier` (Cancun) | 24,032 B runtime | `5,175,028` | One-time per chain | [`0x5cb92dca...`](https://sepolia.basescan.org/tx/0x5cb92dca067e90d8be04ebe49b977783197008ad4979505d837df5ba747c221d) |
| `AgentIdentityRegistry` | — | `1,021,444` | One-time per chain | [`0x0631e41d...`](https://sepolia.basescan.org/tx/0x0631e41d11a12c8b944c229e66970060c64d5b98d9621fb336a5de5f9057a591) |
| `PQCommerceEscrow` | — | `2,316,658` | One-time per chain | [`0xfbfcb22f...`](https://sepolia.basescan.org/tx/0xfbfcb22fb7498c5b10159974aa0d733fdca84e00273a8b0572301b8cba30bdde) |
| `ClassicalEscrowControl` | — | `375,603` | Control baseline | [`0x93e62768...`](https://sepolia.basescan.org/tx/0x93e62768d64f774012996f493d618463090440303ced03444227b26726b71143) |
| Agent `pkBlob` data contract (`0x00 \|\| tr \|\| t1hat \|\| Ahat`) | 20,545 B runtime | `4,434,469` | One-time per agent | [`0xb9d01f1b...`](https://sepolia.basescan.org/tx/0xb9d01f1b6f141f70c2b1a60c3c4ea76fd97ed4ee3b8723ba7e4d5ad5cef71cbc) |
| `cutoverToPQ()` (real on-chain ML-DSA-44 PoP) | 2,420 B sig | `1,393,828` | One-time per agent | [`0x21b203dc...`](https://sepolia.basescan.org/tx/0x21b203dccdaa0ca6371a619079e2ccc03c6d25780798a98ecaeda80f189859f2) |
| `createAndFundJob()` | AP2 `agreementHash` | `349,282` | Per job | [`0xfb303b3e...`](https://sepolia.basescan.org/tx/0xfb303b3eb58191e7d443e3eb62ac3cdd51bd631725d8dc1772d8691f5c6f9d04) |
| `submitDelivery()` | Uniswap `deliveryHash` | `107,342` | Per job | [`0x93cf5381...`](https://sepolia.basescan.org/tx/0x93cf5381cab95fd73366422a246bfb9caf9b660f78a7f60fc0e9136df068d279) |
| **`settleWithPQ()` (real on-chain ML-DSA-44 + split + ledger)** | **2,420 B sig** | **`1,514,664`** | **Per job** | [`0x785ff405...`](https://sepolia.basescan.org/tx/0x785ff4059d3235a4fc3c75b2ca196562b9f00ca3455496b0000e6d16d3fdca16) |

---

## 2. Amortization Efficiency: LatticeMarket vs. Naive All-On-Chain PQ Escrow

| Architecture | On-Chain ML-DSA-44 Verifications / Job | Estimated Settlement Gas / Job | Gas Savings |
| --- | ---: | ---: | ---: |
| Naive On-Chain PQ Commerce (Mandate + Receipt + Verifier on-chain) | `3` | `~4,544,000` gas | Baseline |
| **LatticeMarket Amortized PQ Commerce (`< bilateralThreshold`)** | **`1` (Verifier attestation at fund release)** | **`1,514,664` gas** | **`66.7%` lower gas** |
| LatticeMarket High-Value Bilateral Mode (`>= bilateralThreshold`) | `2` (Verifier + Buyer 2-of-2) | `~2,810,000` gas | `38.2%` lower gas |

Off-chain bilateral AP2 Mandate signing (`Buyer` + `Seller A`) and Delivery Receipt signing execute in **pure JavaScript at 0 gas**, anchored optionally to **Hedera Consensus Service (HCS)** at ~$0.0001/message (live topic `0.0.11716662`, 4 consensus messages confirmed).

---

## 3. Pure-JavaScript Cryptography Benchmarks (`packages/pq-crypto`)

| Metric | Node.js v22 Measurement | Browser (Chromium) Measurement | Cross-Validation |
| --- | --- | --- | --- |
| `buildPkBlob()` (20,545 B NTT + `ExpandA`) | **`2.49 ms / key`** (avg of 5 keys) | **`~5.1 ms / key`** | **5/5 byte-identical** to upstream Python `prepare/prepare.py` |
| `SAFETY.md §3.1` degeneracy guard (`t1=0`, `t1=1023`) | `< 0.2 ms` | `< 0.3 ms` | 100% rejection of degenerate keys (`0/1,024 < 512`) |
| Bilateral ML-DSA-44 signing (2 × 2,420 B signatures) | `16.75 ms` | `~38 ms` | 100% pass off-chain & on-chain `MLDSA44Verifier.verify()` |

---

## 4. Multi-Chain Cost Reality Check (Honest Operational Finding)

- **Ethereum Sepolia L1**: Deploying 21.6 KB raw bytecode incurs severe L1 state-creation cost (~33.7M gas); therefore Sepolia is reserved strictly for lightweight **ENSv2** identity & discovery (`0.000000058 ETH` total gas spent to deploy `UserRegistry` + `PermissionedResolver` + register `latticemarket2026.eth` + 4 subnames).
- **Base Sepolia (L2)**: Full end-to-end deployment (5 contracts + 2 `pkBlob`s + 3 funded agent wallets + real ML-DSA-44 cutover + real ML-DSA-44 settlement + Simulated Q-Day proof) cost **`0.004133 ETH`** total.
- **Hedera Testnet (`296`)**: Live HCS topic creation (`0.0.11716662`) + 4 consensus audit messages cost **`0.25 HBAR`** (`~9.75 HBAR` remaining on operator `0.0.11641690`). Because current Hedera Testnet JSON-RPC gas price (`1,710 gwei` weibars ≈ `1.71 HBAR` per 1M gas) prices full 27M-gas HSCS deployment (`f1600Helper` + `MLDSA44Verifier` + `pkBlob` + 3 agent accounts) at `~46 HBAR`, `scripts/deploy-hedera-testnet.mjs` is ready to execute full HSCS deployment immediately upon a single 100 HBAR Hedera Portal faucet top-up.

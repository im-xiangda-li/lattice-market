# LatticeMarket — Empirical Gas, Performance & Amortization Benchmarks

All measurements below were collected from **real live Cancun EVM bytecode executions** on **Hedera Testnet (`296`)** and **Base Sepolia (`84532`)** backed by `fireblocks-labs/evm-ml-dsa-verifier@cca262b` + `f1600_170.hex`, plus live Node.js / browser pure-JS runs (`@noble/post-quantum/ml-dsa` + `@lattice-market/pq-crypto`).

---

## 1. On-Chain Cancun EVM Execution Gas — Live Hedera Testnet & Base Sepolia Parity

Both networks host identical deterministic contract addresses (`f1600Helper` `0x1f96...`, `MLDSA44Verifier` `0x5678...`, `AgentIdentityRegistry` `0xd70c...`, `PQCommerceEscrow` `0xf39f...`, `ClassicalEscrowControl` `0x951e...`).

| Operation | Bytecode / Calldata | Hedera Testnet (`296`) Live Gas | Base Sepolia (`84532`) Live Gas | Frequency | Hedera HashScan Proof |
| --- | --- | ---: | ---: | --- | --- |
| `f1600Helper` (Keccak-f[1600]) | 21,622 B runtime | `~5,289,577` | `4,716,328` | One-time / chain | [`0x1f96...f933`](https://hashscan.io/testnet/contract/0x1f966a375465ce8c952dea68a7b582ba62fbf933) |
| `MLDSA44Verifier` (Cancun) | 24,032 B runtime | `~5,175,028` | `5,175,028` | One-time / chain | [`0x5678...3b7c`](https://hashscan.io/testnet/contract/0x5678d65a733ed3ae50eedf2ee3dd0dafa9b23b7c) |
| `AgentIdentityRegistry` | — | `~1,021,444` | `1,021,444` | One-time / chain | [`0xd70c...4f3c`](https://hashscan.io/testnet/contract/0xd70c25f5f0a6122511bda3dfb4039247b1e74f3c) |
| `PQCommerceEscrow` | — | `~2,316,658` | `2,316,658` | One-time / chain | [`0xf39f...594a`](https://hashscan.io/testnet/contract/0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a) |
| `ClassicalEscrowControl` | — | `~375,603` | `375,603` | Control baseline | [`0x951e...2192`](https://hashscan.io/testnet/contract/0x951e63076df75d4ec2ea5376072e5111727e2192) |
| Agent `pkBlob` (`0x00 \|\| tr \|\| t1hat \|\| Ahat`) | 20,545 B runtime | **`4,434,349`** | `4,434,469` | One-time / agent | [`0x667d...3519`](https://hashscan.io/testnet/contract/0x667dc7af1dcbd4744fb00724d0dd91bd38413519) |
| `cutoverToPQ()` (real on-chain ML-DSA-44 PoP) | 2,420 B sig | **`1,392,923`** | `1,393,828` | One-time / agent | [`0xda94...a02b`](https://hashscan.io/testnet/transaction/0xda94efc60dc6fdd1993e80a1fd44c9f634121ba43b970cb04ed1fe3e51f2a02b) |
| `createAndFundJob()` | AP2 `agreementHash` | **`349,258`** | `349,282` | Per job | [`0x8868...4cc5`](https://hashscan.io/testnet/transaction/0x88681b5d5b9d5a710d48a1253e0e0ac8dac5d6ea0b5a1e12e2f85e1478594cc5) |
| `submitDelivery()` | Uniswap `deliveryHash` | **`107,342`** | `107,342` | Per job | [`0x0cd1...1836`](https://hashscan.io/testnet/transaction/0x0cd169ba90e154a1ee76cd59badbb5caa5b0dbba77f5090598dd3c496a8c1836) |
| **`settleWithPQ()` (real ML-DSA-44 + split + ledger)** | **2,420 B sig** | **`1,514,619`** | **`1,514,664`** | **Per job** | [`0x706a...d6df`](https://hashscan.io/testnet/transaction/0x706a5016235fc9b7c8eaff9d83fae243d6365ad20722bfff58eb73bcfe23d6df) |

---

## 2. Amortization Efficiency: LatticeMarket vs. Naive All-On-Chain PQ Escrow

| Architecture | On-Chain ML-DSA-44 Verifications / Job | Measured / Estimated Gas / Job | Gas Savings |
| --- | ---: | ---: | ---: |
| Naive On-Chain PQ Commerce (Mandate + Receipt + Verifier on-chain) | `3` | `~4,544,000` gas | Baseline |
| **LatticeMarket Amortized PQ Commerce (`< bilateralThreshold`)** | **`1` (Verifier attestation at fund release)** | **`1,514,619` gas (Hedera HSCS live)** | **`66.7%` lower gas** |
| LatticeMarket High-Value Bilateral Mode (`>= bilateralThreshold`) | `2` (Verifier + Buyer 2-of-2) | `~2,810,000` gas | `38.2%` lower gas |

Off-chain bilateral AP2 Mandate signing (`Buyer` + `Seller A`) and Delivery Receipt signing execute in **pure JavaScript at 0 gas**, anchored to **Hedera Consensus Service (HCS)** Topic `0.0.11716662` (5 live consensus messages verified on Mirror Node).

---

## 3. Pure-JavaScript Cryptography Benchmarks (`packages/pq-crypto`)

| Metric | Node.js v22 Measurement | Browser (Chromium) Measurement | Cross-Validation |
| --- | --- | --- | --- |
| `buildPkBlob()` (20,545 B NTT + `ExpandA`) | **`2.49 ms / key`** (avg of 5 keys) | **`~2.8–5.1 ms / key`** | **5/5 byte-identical** to upstream Python `prepare/prepare.py` |
| `SAFETY.md §3.1` degeneracy guard (`t1=0`, `t1=1023`) | `< 0.2 ms` | `< 0.3 ms` | 100% rejection of degenerate keys (`0/1,024 < 512`) |
| Bilateral ML-DSA-44 signing (2 × 2,420 B signatures) | `16.75 ms` | `~11.9–38 ms` | 100% pass off-chain & on-chain `MLDSA44Verifier.verify()` on Hedera & Base |

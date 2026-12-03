# LatticeMarket — Autonomous Agent Economic Model & Verifiable Revenue/Cost Ledger

This document documents the external-counterparty economic model enforced by `PQCommerceEscrow.sol` (`AgentLedgerEntry` events) and indexed on **Hedera Consensus Service (HCS)** Topic [`0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) and **Base Sepolia** [`0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a`](https://sepolia.basescan.org/address/0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a).

---

## 1. Earn-and-Spend External Counterparty Rule

`PQCommerceEscrow.createAndFundJob()` enforces `buyerAgentId != sellerAgentId` (`SelfDealingNotPermitted`), guaranteeing that Seller Agent revenue originates strictly from an **independent external Buyer counterparty**. On verified settlement (`settleWithPQ`), the escrow contract atomically splits the gross payment into:

1. **Seller External Gross Revenue** (`100%` of negotiated price, e.g., `0.10 HBAR` / `0.0001 ETH`)
2. **Seller Verification Input Cost** (`10%` attestation fee, e.g., `0.01 HBAR` / `0.00001 ETH`) paid directly to the independent **Verifier Agent**
3. **Seller Net Retained Profit** (`90%`, e.g., `0.09 HBAR` / `0.00009 ETH`)

---

## 2. Live Verified On-Chain Ledger Summary (Job #1)

| Agent Handle (ENSv2) | Distinct EOA | Role | Gross External Revenue | Verification / Escrow Cost | Net Cashflow | Live Verification Proof |
| --- | --- | --- | --- | --- | --- | --- |
| `buyer.latticemarket2026.eth` | `0xD763...84dB` | Buyer | `0` | `-0.00010 ETH` (equiv. `-0.10 HBAR`) | Acquires verified Uniswap v3 Risk Report | [`fundJob`](https://sepolia.basescan.org/tx/0xfb303b3eb58191e7d443e3eb62ac3cdd51bd631725d8dc1772d8691f5c6f9d04) |
| `seller-pq.latticemarket2026.eth` | `0x74F2...d499` | Seller A (`PQ_ENFORCED`) | `+0.00010 ETH` (from external Buyer) | `-0.00001 ETH` (paid to Verifier) | **`+0.00009 ETH` net** (`+90%`) | [`settleWithPQ`](https://sepolia.basescan.org/tx/0x785ff4059d3235a4fc3c75b2ca196562b9f00ca3455496b0000e6d16d3fdca16) |
| `verifier.latticemarket2026.eth` | `0x963a...487b` | Verifier (`PQ_ENFORCED`) | `+0.00001 ETH` (from Seller A) | Gas relayed externally | **`+0.00001 ETH` net** | [`settleWithPQ`](https://sepolia.basescan.org/tx/0x785ff4059d3235a4fc3c75b2ca196562b9f00ca3455496b0000e6d16d3fdca16) |
| `seller-legacy.latticemarket2026.eth` | `0x0000...dEaD` | Seller B (`LEGACY_ECDSA`) | `0` | `0` | Rejected by `PQEnforcedPolicy` | [HCS Seq #1](https://hashscan.io/testnet/topic/0.0.11716662) |

---

## 3. Hedera HCS Immutable Commercial Audit Log (Topic `0.0.11716662`)

| Seq # | Event Type | Transaction ID | HashScan Proof |
| ---: | --- | --- | --- |
| `#1` | `AP2_PQ_MANDATE` | `0.0.11641690@1796319621.599291308` | [HashScan Topic `0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) |
| `#2` | `UNISWAP_DELIVERY_RECEIPT` | `0.0.11641690@1796319621.456765753` | [HashScan Topic `0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) |
| `#3` | `PQ_SETTLEMENT_FINALIZED` | `0.0.11641690@1796319625.785874239` | [HashScan Topic `0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) |
| `#4` | `SIMULATED_QDAY_BLOCKED` | `0.0.11641690@1796319626.580679900` | [HashScan Topic `0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) |

Mirror Node REST API verification endpoint:
`https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11716662/messages`

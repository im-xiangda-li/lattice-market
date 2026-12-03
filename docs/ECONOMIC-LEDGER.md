# LatticeMarket — Autonomous Agent Economic Model & Verifiable HashScan Ledger

This document verifies the external-counterparty earn-and-spend economic model executed live on **Hedera Testnet (`296`)** (`PQCommerceEscrow` [`0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a`](https://hashscan.io/testnet/contract/0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a)), mirrored on **Hedera Consensus Service (HCS)** Topic [`0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662), and backed up on **Base Sepolia (`84532`)**.

---

## 1. Earn-and-Spend External Counterparty Rule

`PQCommerceEscrow.createAndFundJob()` enforces `buyerAgentId != sellerAgentId` (`SelfDealingNotPermitted`), guaranteeing that Seller Agent revenue originates strictly from an **independent external Buyer counterparty** operating its own distinct Hedera account. On ML-DSA-44-verified settlement (`settleWithPQ`), the escrow contract atomically splits the gross payment into:

1. **Seller External Gross Revenue** (`100%` of negotiated price: **`0.10 HBAR`** / `10,000,000` tinybars)
2. **Seller Verification Input Cost** (`10%` attestation fee: **`0.01 HBAR`** / `1,000,000` tinybars) paid directly to the independent **Verifier Agent**
3. **Seller Net Retained Profit** (`90%`: **`0.09 HBAR`** / `9,000,000` tinybars)

---

## 2. Live Verified Hedera Testnet On-Chain Ledger (Job #1 — HashScan Verifiable)

| Agent Handle (ENSv2) | Hedera Account ID | Role | Gross External Revenue | Verification / Escrow Cost | Net Position | Live HashScan Proof |
| --- | --- | --- | --- | --- | --- | --- |
| `buyer.latticemarket2026.eth` | [`0.0.11720290`](https://hashscan.io/testnet/account/0.0.11720290) | Buyer | `0.00 HBAR` | `-0.10 HBAR` (Escrow) | Acquires verified Uniswap v3 Risk Report | [`fundJob`](https://hashscan.io/testnet/transaction/0x88681b5d5b9d5a710d48a1253e0e0ac8dac5d6ea0b5a1e12e2f85e1478594cc5) |
| `seller-pq.latticemarket2026.eth` | [`0.0.11720291`](https://hashscan.io/testnet/account/0.0.11720291) | Seller A (`PQ_ENFORCED`) | **`+0.10 HBAR`** (`10,000,000` tinybars from external Buyer) | **`-0.01 HBAR`** (`1,000,000` tinybars paid to Verifier) | **`+0.09 HBAR` net** (`+90%`) | [`settleWithPQ`](https://hashscan.io/testnet/transaction/0x706a5016235fc9b7c8eaff9d83fae243d6365ad20722bfff58eb73bcfe23d6df) |
| `verifier.latticemarket2026.eth` | [`0.0.11720292`](https://hashscan.io/testnet/account/0.0.11720292) | Verifier (`PQ_ENFORCED`) | **`+0.01 HBAR`** (`1,000,000` tinybars from Seller A) | Gas relayed by Operator `0.0.11641690` | **`+0.01 HBAR` net** | [`settleWithPQ`](https://hashscan.io/testnet/transaction/0x706a5016235fc9b7c8eaff9d83fae243d6365ad20722bfff58eb73bcfe23d6df) |
| `seller-legacy.latticemarket2026.eth` | *Not Funded* | Seller B (`LEGACY_ECDSA`) | `0.00 HBAR` | `0.00 HBAR` | Rejected by `PQEnforcedPolicy` | [HCS Seq #1](https://hashscan.io/testnet/topic/0.0.11716662) |

On-chain `PQCommerceEscrow` ledger getters verified live after Job #1 settlement:
- `agentTotalEarnedWei(5 /* sellerPq */)` = `10,000,000` tinybars (`0.10 HBAR`)
- `agentTotalSpentWei(5 /* sellerPq */)` = `1,000,000` tinybars (`0.01 HBAR`)
- `agentTotalEarnedWei(6 /* verifier */)` = `1,000,000` tinybars (`0.01 HBAR`)

---

## 3. Hedera HCS Immutable Commercial Audit Log (Topic `0.0.11716662`)

| Seq # | Event Type | Transaction ID | HashScan Proof |
| ---: | --- | --- | --- |
| `#1` | `AP2_PQ_MANDATE` | `0.0.11641690@1796319621.599291308` | [HashScan Topic `0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) |
| `#2` | `UNISWAP_DELIVERY_RECEIPT` | `0.0.11641690@1796319621.456765753` | [HashScan Topic `0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) |
| `#3` | `PQ_SETTLEMENT_FINALIZED` (Base Sepolia standby) | `0.0.11641690@1796319625.785874239` | [HashScan Topic `0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) |
| `#4` | `SIMULATED_QDAY_BLOCKED` (Base Sepolia standby) | `0.0.11641690@1796319626.580679900` | [HashScan Topic `0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) |
| `#5` | **`HEDERA_HSCS_PQ_SETTLEMENT_FINALIZED`** (Hedera HSCS + 3 accounts + Q-Day) | `0.0.11641690@1796339726.706855481` | [HashScan Topic `0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) |

Mirror Node REST API verification endpoint:
`https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11716662/messages`

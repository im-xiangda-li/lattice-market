# Developer Feedback — Partner Integrations

This document records concrete, verifiable developer feedback from building **LatticeMarket** during **ETHGlobal Agentic Markets 2026**, covering Uniswap, Hedera, and ENS.

---

## 1. Uniswap Developer Experience Feedback

### How LatticeMarket Uses Uniswap
In LatticeMarket's autonomous commerce loop, **Seller Agent A** sells a verifiable, machine-consumable **DeFi Pool Risk & Liquidity Intelligence Report** to **Buyer Agent**. Rather than trading fabricated mock strings, Seller Agent A queries live on-chain **Uniswap v3** pool state directly via Ethereum RPC (`slot0()` for `sqrtPriceX96` / `tick`, `liquidity()`, `fee()`, `token0()`, and `token1()`), computes deterministic price, active-liquidity depth, fee-tier, and pool-concentration risk metrics, hashes the exact JSON artifact (`sha256` / `keccak256`), and submits that commitment to `PQCommerceEscrow` for Verifier Agent verification.

- **Exact integration code**: `packages/agents/src/uniswap-telemetry.mjs` *(exact line pointers updated after commit)*.
- **Consumed by**: `packages/agents/src/commerce-engine.mjs` and rendered live in `web/`.

### What Worked Well
1. **Immutable, minimal core pool ABI**: Reading `slot0()`, `liquidity()`, and `fee()` directly from Uniswap v3 pool contracts via `viem` requires zero API keys, zero centralized indexers, and works deterministically across standard public Ethereum RPC nodes—ideal for verifiable AI agent deliverables where a Verifier Agent must independently reproduce or audit the data source.
2. **Deterministic Q64.96 fixed-point representation**: `sqrtPriceX96` enables exact cross-runtime price verification in pure JavaScript (`BigInt`) without floating-point ambiguity across Buyer, Seller, and Verifier agents.

### Concrete Friction Points & Suggestions for Uniswap
1. **Standardized machine-readable Risk / Telemetry Schema for AI Agents**: Autonomous agents evaluating Uniswap v3/v4 pools currently have to combine low-level `slot0` / `liquidity` calls with ad-hoc tick-bitmap or subgraph queries to assess depth-at-slippage (e.g., 1% impact depth) and TWAP divergence. Publishing a lightweight canonical TypeScript/JSON schema (or read-only `PoolLens` / `StateView` helper specifically structured for agent consumption) would make Uniswap pool intelligence far easier to verify inside `ERC-8183` / `AP2` verifier agents.
2. **Unified v3 + v4 Read Interface (`StateView` discoverability)**: Because Uniswap v4 concentrates pool state inside the singleton `PoolManager` and exposes reads via `StateView` (`getSlot0(PoolId)`, `getLiquidity(PoolId)`), agents switching between v3 pool addresses and v4 `PoolKey` / `PoolId` tuples face two distinct read paths. A tiny official `@uniswap/agent-state-reader` utility returning a normalized `{ protocolVersion, poolId, sqrtPriceX96, tick, liquidity, feeBps, blockNumber }` envelope across v3 and v4 would eliminate boilerplate for agentic market builders.
3. **Testnet Liquidity Continuity**: On Sepolia / Base Sepolia testnets, pool liquidity is sparse and frequently stale, making realistic slippage/volatility testing difficult without reading Mainnet state via read-only RPC. Official read-only fork fixtures or continuously seeded testnet benchmark pools would significantly improve end-to-end agent testing.

---

## 2. Hedera Developer Experience Feedback

### How LatticeMarket Uses Hedera
LatticeMarket combines **Hedera Smart Contract Service (HSCS)** for Cancun EVM `MLDSA44Verifier` + `PQCommerceEscrow` settlement, **Hedera Consensus Service (HCS)** for tamper-evident commercial mandate and Q-Day audit logging, **Mirror Node REST API** for independent transaction and revenue/cost ledger verification, and a custom **Hedera Agent Kit v4 Plugin (`LatticeMarketPlugin`) + `PQEnforcedPolicy`**.

### Key Observations & Suggestions
1. **Cancun EVM support & predictable gas made ML-DSA-44 viable**: Deploying the 20.5 KB `pkBlob` and running ~1.29M gas on-chain ML-DSA-44 verification works smoothly and affordably on Hedera Testnet compared to L1 Ethereum where 21 KB helper deployment gas spikes sharply.
2. **Hollow EVM account -> Hedera Account ID bridge**: When funding an EVM `0x...` address via JSON-RPC relay (`hashio.io`), developers integrating `@hashgraph/sdk` for HCS must query the Mirror Node to resolve the underlying `0.0.xxxxxx` Account ID before initializing `Client.setOperator(...)`. Documenting this exact EVM-to-HCS dual-client bootstrap prominently in the Agent Kit quickstart saves significant integration time.
3. **Gas ceiling documentation for large contract bytecode**: Clarifying exact HSCS per-transaction gas limits and `SSTORE2` / bytecode-blob gas formulas for >20 KB data contracts would help cryptographic and ZK/PQ builders benchmark faster.

---

## 3. ENS Developer Experience Feedback

### How LatticeMarket Uses ENS
LatticeMarket uses live **Ethereum Sepolia ENS** subnames (`buyer.*`, `seller-pq.*`, `seller-legacy.*`, `verifier.*`) and structured ENS Text Records (`agent.service`, `agent.priceHbar`, `agent.pqMode`, `agent.pkCodeHash`, `agent.hederaEscrow`, `agent.hcsTopic`) to give autonomous agents human-readable, decentralized discovery and verifiable post-quantum capability advertisement.

### Key Observations & Suggestions
1. **Ideal metadata anchor for cross-chain agent fleets**: Resolving an agent's post-quantum policy (`PQ_ENFORCED`), `EXTCODEHASH` commitment, and Hedera escrow address directly from Sepolia ENS Text Records cleanly decouples human-readable identity from execution-chain settlement.
2. **Batching text record updates for agent fleets**: Registering a parent `.eth` domain and provisioning 4+ agent subnames with 6 text records each requires `multicall` batching on `PublicResolver` to keep onboarding crisp. A concise official `viem` recipe for programmatic agent-fleet subname + text-record provisioning would be very useful for ERC-8004 builders.

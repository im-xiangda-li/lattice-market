# Developer Feedback — Partner Integrations

This document records concrete, hands-on developer feedback from building and live-deploying **LatticeMarket** during **ETHGlobal Agentic Markets 2026**, covering **Uniswap**, **Hedera**, and **ENS (ENSv2)**.

---

## 1. Uniswap Foundation — Developer Experience Feedback

### How LatticeMarket Uses Uniswap
In LatticeMarket's autonomous commerce loop, **Seller Agent A** (`seller-pq.latticemarket2026.eth`) produces and sells a verifiable, machine-consumable **DeFi Pool Risk & Liquidity Intelligence Report** to **Buyer Agent**. Rather than trading synthetic mock text, Seller Agent A queries live on-chain **Uniswap v3** pool contracts (`USDC/WETH 0.05%` at `0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640`, plus `WBTC/WETH 0.30%`) directly via public Ethereum RPC (`slot0()`, `liquidity()`, `fee()`, `tickSpacing()`, `token0()`, `token1()`), computes exact Q64.96 fixed-point spot price in `BigInt`, derives active liquidity depth and risk scores, commits `keccak256(canonicalPayload)` to `PQCommerceEscrow`, and lets **Verifier Agent** independently audit the deterministic arithmetic before signing an ML-DSA-44 settlement attestation.

- **Exact integration pointers**:
  - Pool ABI & pool registry: [`packages/agents/src/uniswap-telemetry.mjs#L8-L41`](packages/agents/src/uniswap-telemetry.mjs#L8-L41)
  - Fixed-point Q64.96 `sqrtPriceX96` pricing: [`packages/agents/src/uniswap-telemetry.mjs#L47-L79`](packages/agents/src/uniswap-telemetry.mjs#L47-L79)
  - Live RPC reader & risk scorer: [`packages/agents/src/uniswap-telemetry.mjs#L98-L240`](packages/agents/src/uniswap-telemetry.mjs#L98-L240)
  - Verifier deterministic audit: [`packages/agents/src/uniswap-telemetry.mjs#L246-L295`](packages/agents/src/uniswap-telemetry.mjs#L246-L295)
  - Browser console live consumption: [`web/src/App.tsx#L140-L152`](web/src/App.tsx#L140-L152)

### What Worked Well
1. **Zero-API-key, deterministic core pool reads**: Reading `slot0()`, `liquidity()`, and `fee()` via `viem` over public RPC requires no centralized subgraph or API keys, allowing Buyer, Seller, and Verifier agents (and browser judges) to verify identical pool telemetry reproducibly.
2. **Exact `sqrtPriceX96` arithmetic**: The Q64.96 representation allows pure `BigInt` cross-runtime price verification across Node.js and browser environments with zero IEEE-754 floating-point drift.

### Concrete Friction Points & Suggestions for Uniswap
1. **Standardized Agent Telemetry Schema & Lens (`@uniswap/agent-state-reader`)**: Autonomous agents evaluating liquidity risk across Uniswap v3 and v4 currently face two completely different state layouts (per-pool contracts in v3 vs. singleton `PoolManager` + `StateView` `getSlot0(PoolId)` in v4) and must manually aggregate tick bitmaps to compute 1% depth impact. Shipping a tiny, zero-API-key TypeScript helper returning a normalized `{ protocolVersion, poolId, sqrtPriceX96, tick, liquidity, feeBps, blockNumber }` envelope across v3 and v4 would dramatically accelerate ERC-8183 / AP2 verifiable intelligence agents.
2. **Seeded Testnet Benchmark Pools**: Sepolia and Base Sepolia Uniswap pools often have sparse or stale liquidity, forcing agent developers to read Mainnet pool state via read-only RPC to demonstrate realistic liquidity/depth telemetry while settling escrow on testnets. Maintaining continuously rebalanced canonical benchmark pools on Sepolia and Base Sepolia would streamline full single-chain testnet demos.

---

## 2. ENS (ENSv2 Sepolia) — Developer Experience Feedback

### How LatticeMarket Uses ENSv2
LatticeMarket deployed a live **ENSv2** agent fleet on Ethereum Sepolia ([`scripts/register-sepolia-ens.mjs`](scripts/register-sepolia-ens.mjs)):
- Deployed dedicated `UserRegistry` (`0x54c8f2b1418ebFB67872033960037c23cd686ca8`) and `PermissionedResolver` (`0x1d95eD54914854b1441843456B7e938Ab2E34097`) proxies via `VerifiableFactory` (`0xda70306c98e97ece36f997a21368e53298572991`).
- Registered `latticemarket2026.eth` via live ENSv2 `ETHRegistrar` (`0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3`, tx `0x25539953...`) and provisioned 4 active resolving subnames (`buyer`, `seller-pq`, `seller-legacy`, `verifier`) carrying structured post-quantum capability records (`agent.pqMode`, `agent.pkBlob`, `agent.pkCodeHash`, `agent.hcsTopic`).

### What Worked Well
1. **Atomic `PermissionedResolver.initialize(grants, calls)`**: Passing all DNS-encoded `setAddress` and `setText` calls for the entire 4-agent fleet inside a single `VerifiableFactory.deployProxy` transaction saved multiple round trips and made subname fleet provisioning remarkably fast and clean.
2. **Per-domain `UserRegistry`**: Giving an autonomous marketplace its own dedicated ENSv2 subregistry makes fleet lifecycle management far cleaner than ENSv1 `NameWrapper` fuse gymnastics.

### Concrete Friction Points & Suggestions for ENS
1. **ENSv1 vs. ENSv2 Sepolia Migration Discoverability**: Legacy ENSv1 controllers (`0xFED6...` and `0xfb3c...`) still respond `available() == true` and accept `commit()` on Sepolia, only to revert opaquely with empty revert data (`0x`) during `register()` because `BaseRegistrar.controllers(NameWrapper)` was revoked during the ENSv2 transition. Adding an explicit custom revert reason (e.g., `MigratedToENSv2(address newRegistrar)`) or prominently pinning the Sepolia ENSv2 contract table (`ETHRegistrar`, `ETHRegistry`, `VerifiableFactory`, `UserRegistry` impl, `PermissionedResolver` impl, and Mock USDC `paymentToken`) at the top of `docs.ens.domains` would save hackathon builders hours of forensic debugging.
2. **Role Bitmap Constants Helper**: Constructing the `roleBitmap` uint256 values for `UserRegistry.initialize` and `PermissionedResolver.initialize` required inspecting live Sepolia transactions. Exporting named bitmap constants (`ROLE_ADMIN_ALL`, `ROLE_REGISTRAR`, `ROLE_SET_TEXT`) in an official `@ensdomains/ensv2-viem` package would make programmatic agent-fleet setup turnkey.

---

## 3. Hedera — Developer Experience Feedback

### How LatticeMarket Uses Hedera
LatticeMarket runs a full multi-service Hedera Testnet architecture:
- **Hedera Smart Contract Service (HSCS, Cancun EVM)**: Live deployment of `f1600Helper`, `MLDSA44Verifier`, `AgentIdentityRegistry`, `PQCommerceEscrow` (`0xf39f8dffc6e3cd401e39171e5dcaa03d6c06594a`), `ClassicalEscrowControl`, and both Seller A & Verifier 20,545-byte `pkBlob` contracts, executing real on-chain FIPS 204 ML-DSA-44 settlement (`1,514,619 gas`, tx `0x706a5016...`) and live Simulated Q-Day defense (`0xb86c2d07...`).
- **3 Independent Funded Hedera Agent Accounts**: Buyer (`0.0.11720290`), Seller A (`0.0.11720291`), and Verifier (`0.0.11720292`) operating an external-counterparty earn-and-spend ledger verifiable on HashScan.
- **Hedera Consensus Service (HCS)**: Live Topic [`0.0.11716662`](https://hashscan.io/testnet/topic/0.0.11716662) with 5 Mirror-Node-verified consensus audit messages.
- **Hedera Agent Kit v4 Plugin & Policy**: Reusable `LatticeMarketPlugin` + `PQEnforcedPolicy` in `packages/hedera-plugin/src/index.mjs`.

### Concrete Observations & Suggestions for Hedera
1. **JSON-RPC Weibar (`10^18`) vs. Solidity `msg.value` Tinybar (`10^8`) Unit Discrepancy**: When calling a payable HSCS contract via `viem`/`ethers` JSON-RPC (`hashio.io`), `tx.value` must be denominated in weibars (`10^18 = 1 HBAR`), whereas Solidity's `msg.value` and `address.call{value}` execute internally in tinybars (`10^8 = 1 HBAR`, a `10^10` scaling factor). Passing a weibar-denominated `verifierFee` argument alongside `tx.value` causes silent `verifierFee >= msg.value` reverts (`InvalidEscrowFunding`) until fee parameters are scaled to tinybars. Highlighting a 1-box weibar/tinybar cheat sheet at the top of the HSCS `viem` quickstart would save cross-chain EVM developers significant debugging time.
2. **Hollow EVM Account -> `@hashgraph/sdk` Bridge**: Funding an EVM `0x...` address via the Hedera Faucet creates a hollow account (`keyType: "UNKNOWN"` on Mirror Node) whose native `@hashgraph/sdk` transactions (`TopicCreateTransaction`) only succeed after executing a minimal EVM transaction to materialize its ECDSA public key on-chain.
3. **Testnet Gas Budget for Post-Quantum / ZK Bytecode**: At `1,750 gwei` weibars (`~1.75 HBAR` per 1M gas), deploying heavy cryptographic contracts (`f1600Helper` + `MLDSA44Verifier` + 2 `pkBlob`s + 3 agent accounts) requires `~55–90 HBAR`, which requires the signed-in Developer Portal `1,000 HBAR` testnet account rather than the anonymous 10 HBAR faucet. Surfacing the 1,000 HBAR Developer Portal account creation directly next to the faucet callout would help cryptographic EVM teams onboard faster.

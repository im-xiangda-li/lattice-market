# AI Usage & Human Oversight Disclosure

In full accordance with ETHGlobal Agentic Markets 2026 rules on AI attribution, meaningful human involvement, and Spec-Driven Development, this document discloses how AI coding assistants were used throughout this project.

## 1. Human Leadership & Direction

- **Problem Framing & Strategic Pivot**: The human author (Xiangda Li) conceived the original post-quantum agent security direction, critically evaluated its weak alignment with the *Agentic Markets* theme, and mandated the pivot to a full 4-actor post-quantum agent-to-agent commerce protocol (`LatticeMarket`) grounded in ERC-8004, ERC-8183, AP2, and x402.
- **Architectural & Design Decisions**: The human author selected the Amortized Post-Quantum Commerce architecture (off-chain ML-DSA-44 commercial mandates + on-chain ML-DSA-44 settlement enforcement), required explicit disclosure of remaining classical TCB dependencies, set the monochrome bright editorial design direction (warm alabaster, charcoal, graphite, zero green/neon), and directed the Hedera + ENS + Uniswap integration scope.
- **Verification & Narration**: The human author funded testnet deployment accounts, reviewed architectural specifications and visual outputs, recorded the authentic human English demo voiceover (zero TTS/AI speech), and performs final submission approval.

## 2. AI Assistance Attribution (File-by-File)

All project-specific code, tests, and documentation in this repository were written **from scratch after official hackathon kickoff (`2026-12-03 17:00 UTC` / `2026-12-04 03:00 AEST`)** using Antigravity (Gemini-based coding agent) guided by the bundled specifications in `docs/`:

| Area | Files | AI Assistance Role | Verification Method |
|---|---|---|---|
| Smart Contracts | `contracts/src/AgentIdentityRegistry.sol`, `PQCommerceEscrow.sol`, `ClassicalEscrowControl.sol`, `interfaces/*` | Drafted Solidity 0.8.28 contracts from the human-approved specification | Compiled with `forge build --evm-version cancun`; verified with Foundry unit, 5-vector adversarial, and stateful invariant fuzz tests |
| Contract Tests & Scripts | `contracts/test/*.t.sol`, `contracts/script/*.s.sol` | Authored lifecycle, Q-Day adversary, and invariant test suites | Executed via `forge test --evm-version cancun -vv` |
| Pure-JS PQ Crypto | `packages/pq-crypto/*` | Implemented FIPS 204 ML-DSA-44 keygen wrapper, `SAFETY.md` §3.1 degeneracy check, and pure-JS `pkBlob` expansion | Verified against `@noble/post-quantum` and on-chain `MLDSA44Verifier.sol` |
| Agent Runtime & Hedera Plugin | `packages/agents/*`, `packages/hedera-plugin/*` | Built deterministic Buyer, Seller A/B, Verifier, Q-Day simulator, and Hedera Agent Kit v4 plugin/policy | Verified end-to-end against live Hedera Testnet (`296`), Sepolia ENS, and Base Sepolia (`84532`) |
| Web Verification Console | `web/src/components/*`, `web/src/lib/*`, `web/src/styles.css` | Built modular monochrome editorial console (live topology, policy toggle, interactive Q-Day workbench, 2,420 B ML-DSA-44 bit-flip inspector, live ENSv2 + HCS proof explorer) | Typechecked (`tsc --noEmit`), built with Vite, and visually QA'd on desktop (1440×900) and mobile (390×844) in Playwright Chromium |
| Specs & Documentation | `README.md`, `docs/*`, `FEEDBACK.md` | Drafted English technical documentation from approved design artifacts | Audited for zero fabricated claims, explicit TCB honesty, and exact live transaction hashes |

## 3. External Open-Source Dependencies (Not Written During Hackathon)

- **`fireblocks-labs/evm-ml-dsa-verifier` (MIT, pinned commit `cca262b`)**: External on-chain FIPS 204 ML-DSA-44 verifier (`MLDSA44Verifier.sol` and `f1600Helper`). Explicitly disclosed by upstream as **unaudited research code**; treated strictly as an external dependency installed under `contracts/lib/` and never claimed as newly authored code.
- **`@noble/post-quantum` & `@noble/hashes` (MIT)**: Standard JavaScript cryptographic primitives for client-side FIPS 204 ML-DSA-44 and SHAKE/SHA-3.
- **`viem`, `@hashgraph/sdk`, `forge-std`, `react`, `vite` (MIT/Apache-2.0)**: Standard EVM, Hedera, Foundry, and frontend tooling.

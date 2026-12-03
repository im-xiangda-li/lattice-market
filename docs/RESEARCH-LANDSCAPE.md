# Research Landscape & Competitive Gap Analysis

## 1. Emerging Agentic Commerce Standards (2025–2026)

| Protocol / Standard | Primary Focus | Cryptographic Assumption | Identified Gap Addressed by LatticeMarket |
|---|---|---|---|
| **x402** (Coinbase / x402 Foundation) | HTTP `402 Payment Required` machine-native API micropayments via EIP-3009 / Permit2 | Classical `secp256k1` ECDSA | No delivery-verified conditional escrow (buyer pays upfront); classical ECDSA signatures vulnerable under Q-Day key compromise. |
| **Google / FIDO AP2** (v0.2, 2026) | Verifiable Credential Mandate Chain (`Intent -> Cart -> Payment`) for agent accountability | Classical ECDSA / Ed25519 SD-JWTs | Lacks on-chain post-quantum settlement enforcement on public EVM blockchains. |
| **ERC-8004** (Trustless Agents) | On-chain Identity, Reputation, and Validation registries for autonomous agents | Classical EVM accounts (`secp256k1`) | Long-lived agent identities and reputations are anchored to classical addresses vulnerable to future key recovery and impersonation. |
| **ERC-8183** (Agentic Commerce Protocol) | On-chain Job Escrow (`Client`, `Provider`, `Evaluator`) with outcome-based release | Classical `msg.sender` ECDSA authorization | Compromising the Evaluator or Client classical key enables immediate escrow draining via forged `complete()` calls. |
| **Hedera HCS-10 (OpenConvAI) & Agent Kit v4** | Decentralized agent discovery, HCS consensus messaging, and tool/policy plugins | Classical ECDSA / Ed25519 | No native on-chain FIPS 204 ML-DSA conditional commerce escrow verifier yet. |

## 2. Prior Post-Quantum Projects in Web3

- **Post Quantum Agent / Q-Day Wallet** (ETHGlobal Showcase): Demonstrated single-agent ML-DSA smart accounts, but did not address multi-party agentic markets, service discovery, negotiation, AP2 mandates, ERC-8183 escrow, or gas amortization across off-chain commercial messages.
- **WalletWall**: Focused on human vault migration rehearsals rather than autonomous agent-to-agent commerce.
- **Fireblocks Labs `evm-ml-dsa-verifier`**: Provided the critical low-level Cancun EVM ML-DSA-44 verifier (~1.23M–1.29M gas), while explicitly leaving authority semantics, key non-degeneracy checks (`SAFETY.md` §3.1), and commercial escrow logic to higher-level protocols.

## 3. Research Contribution of LatticeMarket

LatticeMarket unifies **ERC-8004 discovery (+ live Sepolia ENS subname fleet)**, **AP2-style off-chain ML-DSA-44 commercial mandates**, **ERC-8183 conditional escrow with amortized on-chain ML-DSA-44 settlement**, **Hedera HCS immutable audit logging + Agent Kit v4 policy enforcement**, and **forensic classical-to-PQ authority revocation** in a single reproducible open-source implementation.

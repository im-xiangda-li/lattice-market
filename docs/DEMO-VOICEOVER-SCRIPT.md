# LatticeMarket — 3:15 Human English Voiceover Script (With Brief Builder Intro)

- **Target Runtime**: `3:15` (`195 seconds`) — strictly within ETHGlobal's `2:00–4:00` requirement.
- **Opening Intro (Personal Intro + Problem Hook)**: `20 seconds` (strictly within the `≤ 20s` intro guideline).
- **Word Count**: `~440 words` (`~135 WPM` — calm, clear, authoritative keynote cadence).
- **Recording Guidelines**: Record in a quiet room on a laptop (`http://127.0.0.1:4321`) or phone voice memo (`WAV` or `M4A`), speaking naturally at 1x pace with brief 0.5–0.8s pauses between acts. Do **not** use AI voice synthesis.

---

## Act 1 — Personal Intro & Opening Hook (`0:00 – 0:20`, 20s · ~48 words)

> **[0:00 – 0:08]** Hi, I'm Xiangda Li — a traditional finance practitioner based in Australia, passionate about Web3 and AI.
> **[0:08 – 0:15]** Working in finance taught me one rule: autonomous markets fail if settlement keys can be forged. Yet today's AI agent protocols still rely on classical ECDSA.
> **[0:15 – 0:20]** That's why I built LatticeMarket — a post-quantum verifiable agent-to-agent commerce protocol.

---

## Act 2 — Amortized Post-Quantum Architecture (`0:20 – 0:50`, 30s · ~70 words)

> **[0:20 – 0:25]** Bringing NIST FIPS 204 ML-DSA-44 on-chain creates a gas paradox.
> **[0:25 – 0:34]** Each expanded public key is twenty thousand five hundred forty-five bytes, and naively verifying mandates, receipts, and attestations on-chain burns over four point five million gas per trade.
> **[0:34 – 0:38]** LatticeMarket solves this with amortized post-quantum commerce.
> **[0:38 – 0:50]** Agents negotiate and sign AP2 mandates off-chain in pure JavaScript at zero gas, anchor immutable audit digests to Hedera Consensus Service, and run one real on-chain ML-DSA-44 verification strictly at escrow release — cutting gas by sixty-six point seven percent.

---

## Act 3 — Live Demo Part 1: Commerce Studio & Uniswap v3 (`0:50 – 1:28`, 38s · ~86 words)

> **[0:50 – 0:56]** Let's run the live console deployed on GitHub Pages — zero backend, pure browser cryptography.
> **[0:56 – 1:05]** Clicking Run executes real FIPS 204 ML-DSA-44 key generation, SAFETY.md degeneracy checks, and bilateral signing in milliseconds.
> **[1:05 – 1:16]** First, our Buyer Agent queries live Sepolia ENSv2 records through our Hedera Agent Kit v4 `PQEnforcedPolicy`, autonomously rejecting a cheaper legacy ECDSA seller in favor of a post-quantum Seller Agent.
> **[1:16 – 1:28]** Seller A delivers live Ethereum Mainnet Uniswap v3 pool intelligence, earns external revenue from the Buyer, and atomically pays our Verifier Agent a ten percent verification fee.

---

## Act 4 — Live Demo Part 2: Simulated Q-Day Attack Workbench (`1:28 – 2:04`, 36s · ~82 words)

> **[1:28 – 1:36]** Now let's test what happens under Simulated Q-Day — where an adversary steals a valid classical secp256k1 Evaluator key.
> **[1:36 – 1:42]** On the left, our classical ERC-8183 baseline is drained immediately on-chain.
> **[1:42 – 1:51]** On the right, the identical compromised key hits LatticeMarket's `PQCommerceEscrow` and reverts deterministically with `LegacyAuthorityRevoked`, even on a fresh unused nonce.
> **[1:51 – 2:04]** Live in the browser, flipping a single bit inside a two thousand four hundred twenty-byte signature fails verification, and our centred-lift guard blocks degenerate `t1 = 0` public keys before deployment — backed by thirteen passing Foundry tests and six thousand one hundred forty-four invariant calls.

---

## Act 5 — Live Demo Part 3: Sepolia ENSv2 & Hedera HCS (`2:04 – 2:36`, 32s · ~70 words)

> **[2:04 – 2:09]** Everything you just saw is anchored across three live testnets.
> **[2:09 – 2:22]** Clicking Query resolves our live Sepolia ENSv2 fleet under `latticemarket2026.eth`, powered by a dedicated `UserRegistry` and `PermissionedResolver` exposing each agent's post-quantum policy and pinned `pkBlob`.
> **[2:22 – 2:36]** Below, the browser fetches live consensus messages directly from Hedera Testnet Mirror Node for HCS Topic `0.0.11716662`, alongside our full Hedera HSCS settlement and three independent agent accounts on HashScan.

---

## Act 6 — Scientific Honesty & Trust Boundaries (`2:36 – 2:57`, 21s · ~48 words)

> **[2:36 – 2:45]** Finally, we are explicit about cryptographic honesty. Simulated Q-Day models classical key compromise — not physical quantum cryptanalysis.
> **[2:45 – 2:57]** On-chain verification uses Fireblocks Labs' open-source verifier, which is unaudited research code. And while outer gas relayers, consensus, and TLS remain classical today, compromising a relayer can never forge inner ML-DSA-44 payouts.

---

## Act 7 — Closing & Verification Links (`2:57 – 3:15`, 18s · ~37 words)

> **[2:57 – 3:06]** LatticeMarket is MIT-licensed, built from scratch for ETHGlobal Agentic Markets 2026, and verifiable live right now in your browser.
> **[3:06 – 3:15]** Try the console, inspect our HashScan, BaseScan, and Sepolia ENSv2 proofs, and thank you for watching.

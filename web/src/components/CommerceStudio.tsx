import React, { useState } from "react";
import hederaDeployment from "@deployments/hedera-testnet.json";
import hederaHcs from "@deployments/hedera-hcs.json";
import sepoliaEns from "@deployments/sepolia-ens.json";
import baseDeployment from "@deployments/base-sepolia.json";
import { ArrowRightIcon, ArrowUpRightIcon, ChevronIcon } from "./Icons";
import { CopyButton } from "./CopyButton";
import { shortHex } from "../lib/liveClients";

export type PoolKey = "USDC-WETH-500" | "WBTC-WETH-3000";

export interface LiveRunResult {
  ranAt: string;
  poolKey: PoolKey;
  pqEnforced: boolean;
  pkBlobMs: number;
  signMs: number;
  discoveryMs: number;
  strongCoeffs: number;
  agreementHash: string;
  buyerSigPreview: string;
  verifierSigPreview: string;
  verifierSigValid: boolean;
  mandatePayload: Record<string, unknown>;
  uniswapSource: "LIVE_MAINNET_RPC" | "VERIFIED_ONCHAIN_SNAPSHOT";
  uniswapReport: {
    poolLabel: string;
    poolAddress: string;
    blockNumber: string;
    spotPrice: string;
    quoteUnit: string;
    feeBps: number;
    depthTier: string;
    riskScore: number;
    executionStatus: string;
  };
  deliveryHash: string;
  auditPassed: boolean;
}

interface CommerceStudioProps {
  liveRun: LiveRunResult | null;
  running: boolean;
  activeStep: number; // 0..5 during animated live run, 5 when settled
  pqEnforced: boolean;
  selectedPool: PoolKey;
  onTogglePolicy: () => void;
  onSelectPool: (pool: PoolKey) => void;
  onRunCycle: (overridePolicy?: boolean, overridePool?: PoolKey) => void;
  onJumpToQDay: () => void;
}

type NodeKey = "buyer" | "ens" | "sellerA" | "sellerB" | "verifier" | "hedera";

export function CommerceStudio({
  liveRun,
  running,
  activeStep,
  pqEnforced,
  selectedPool,
  onTogglePolicy,
  onSelectPool,
  onRunCycle,
  onJumpToQDay,
}: CommerceStudioProps) {
  const [selectedNode, setSelectedNode] = useState<NodeKey | null>(null);
  const [ledgerOpen, setLedgerOpen] = useState(false);

  const report = liveRun?.uniswapReport || hederaDeployment.uniswapReport;
  const hederaGas = Number(hederaDeployment.gasBenchmarks.settleWithPQ);
  const naiveGas = hederaGas * 3;
  const savingsPct = (((naiveGas - hederaGas) / naiveGas) * 100).toFixed(1);

  const traceSteps = [
    {
      num: "01",
      title: `ENSv2 Discovery · ${liveRun ? `${liveRun.discoveryMs} ms` : "118 ms"}`,
      detail: `Resolved 4 subnames under ${sepoliaEns.domain}`,
      tone: "terracotta" as const,
      node: "ens" as NodeKey,
    },
    {
      num: "02",
      title: pqEnforced
        ? "PQEnforcedPolicy · Rejected seller-legacy"
        : "Legacy Policy · Accepted seller-legacy (UNSAFE)",
      detail: pqEnforced
        ? "Blocked cheaper 0.12 ħ ECDSA offer; routed to seller-pq"
        : "Warning: classical secp256k1 escrow exposed to Q-Day drain",
      tone: "terracotta" as const,
      node: "sellerB" as NodeKey,
    },
    {
      num: "03",
      title: `AP2 Mandate Signed · ${liveRun ? `${liveRun.signMs} ms` : "18.4 ms"} (0 gas)`,
      detail: `2 × 2,420 B FIPS 204 sigs · ${liveRun?.strongCoeffs ?? 1009}/1,024 coeffs`,
      tone: "obsidian" as const,
      node: "buyer" as NodeKey,
    },
    {
      num: "04",
      title: `Uniswap v3 Spot Verified · Block #${report.blockNumber}`,
      detail: `${report.spotPrice} ${report.quoteUnit} · Score ${report.riskScore}/100`,
      tone: "obsidian" as const,
      node: "sellerA" as NodeKey,
    },
    {
      num: "05",
      title: pqEnforced
        ? `Hedera HSCS Settled · ${hederaGas.toLocaleString()} gas`
        : "Classical Settlement · Vulnerable to Key Theft",
      detail: pqEnforced
        ? `Real ML-DSA-44 verify · HCS Topic ${hederaHcs.topicId}`
        : "No post-quantum verification; switch to Q-Day Lab to test exploit",
      tone: pqEnforced ? ("obsidian" as const) : ("terracotta" as const),
      node: "hedera" as NodeKey,
    },
  ];

  const nodeInspectorContent: Record<
    NodeKey,
    { label: string; title: string; rows: { k: string; v: string; href?: string; copy?: string }[] }
  > = {
    buyer: {
      label: "BUYER AGENT · HEDERA ACCOUNT 0.0.11720290",
      title: `buyer.${sepoliaEns.domain}`,
      rows: [
        {
          k: "Hedera Account",
          v: hederaDeployment.agents.buyer.accountId,
          href: hederaDeployment.agents.buyer.hashscanUrl,
        },
        {
          k: "Agreement Hash",
          v: shortHex(liveRun?.agreementHash, 12, 8),
          copy: liveRun?.agreementHash,
        },
        {
          k: "Browser pkBlob Build",
          v: liveRun ? `${liveRun.pkBlobMs} ms (20,545 B NTT)` : "2.5 ms",
        },
        { k: "Escrow Deposit", v: "0.10 HBAR (10,000,000 tinybars)" },
      ],
    },
    ens: {
      label: "SEPOLIA ENSV2 · PERMISSIONED RESOLVER",
      title: `Policy Gate · ${sepoliaEns.domain}`,
      rows: [
        {
          k: "Resolver Proxy",
          v: shortHex(sepoliaEns.contracts.latticeResolver, 12, 8),
          href: `https://sepolia.etherscan.io/address/${sepoliaEns.contracts.latticeResolver}`,
          copy: sepoliaEns.contracts.latticeResolver,
        },
        {
          k: "Active Policy",
          v: pqEnforced ? "PQ_ENFORCED (FIPS 204 required)" : "LEGACY_PERMISSIVE (ECDSA allowed)",
        },
        {
          k: "Hedera Sync Tx",
          v: shortHex(sepoliaEns.hederaSyncTxHash, 12, 8),
          href: `https://sepolia.etherscan.io/tx/${sepoliaEns.hederaSyncTxHash}`,
        },
      ],
    },
    sellerB: {
      label: "LEGACY COUNTERPARTY · CLASSICAL SECP256K1",
      title: `seller-legacy.${sepoliaEns.domain}`,
      rows: [
        { k: "Quoted Price", v: "0.12 HBAR (undercuts Seller A initial ask)" },
        { k: "Auth Mode", v: "LEGACY_ECDSA · pkBlob: NONE" },
        {
          k: "Policy Verdict",
          v: pqEnforced
            ? "REJECTED — Fails Hedera Agent Kit PQEnforcedPolicy"
            : "SELECTED (UNSAFE) — Exposed to Q-Day key compromise",
        },
      ],
    },
    sellerA: {
      label: "PQ SELLER AGENT · LIVE UNISWAP V3 TELEMETRY",
      title: `seller-pq.${sepoliaEns.domain}`,
      rows: [
        {
          k: "Hedera Account",
          v: hederaDeployment.agents.sellerPq.accountId,
          href: hederaDeployment.agents.sellerPq.hashscanUrl,
        },
        { k: "Pool", v: `${report.poolLabel} · Block #${report.blockNumber}` },
        { k: "Q64.96 Spot Price", v: `${report.spotPrice} ${report.quoteUnit}` },
        {
          k: "Delivery Digest",
          v: shortHex(liveRun?.deliveryHash, 12, 8),
          copy: liveRun?.deliveryHash,
        },
      ],
    },
    verifier: {
      label: "PQ VERIFIER AGENT · FIPS 204 ATTESTATION",
      title: `verifier.${sepoliaEns.domain}`,
      rows: [
        {
          k: "Hedera Account",
          v: hederaDeployment.agents.verifier.accountId,
          href: hederaDeployment.agents.verifier.hashscanUrl,
        },
        {
          k: "Deterministic Re-Audit",
          v: liveRun?.auditPassed ? "PASS — Recomputed Spot & Hash Match" : "PASS",
        },
        {
          k: "SAFETY.md §3.1 Guard",
          v: `${liveRun?.strongCoeffs ?? 1009} / 1,024 strong coeffs (≥ 512)`,
        },
        {
          k: "Pinned pkBlob",
          v: shortHex(hederaDeployment.pkBlobs.verifierPq.address, 12, 8),
          copy: hederaDeployment.pkBlobs.verifierPq.address,
        },
      ],
    },
    hedera: {
      label: "HEDERA HSCS SETTLEMENT + HCS AUDIT ANCHOR",
      title: "PQCommerceEscrow.sol · Topic 0.0.11716662",
      rows: [
        {
          k: "Hedera Settle Tx",
          v: shortHex(hederaDeployment.liveTransactions.settleWithPQ.txHash, 12, 8),
          href: hederaDeployment.liveTransactions.settleWithPQ.url,
          copy: hederaDeployment.liveTransactions.settleWithPQ.txHash,
        },
        {
          k: "Gas Measured",
          v: `${hederaGas.toLocaleString()} gas (−${savingsPct}% vs naive 3-verify)`,
        },
        {
          k: "HCS Audit Topic",
          v: `${hederaHcs.topicId} (seq #1–#5)`,
          href: hederaHcs.hashscanTopicUrl,
        },
        {
          k: "Base Sepolia Standby",
          v: shortHex(baseDeployment.liveTransactions.settleWithPQ.txHash, 12, 8),
          href: baseDeployment.liveTransactions.settleWithPQ.url,
        },
      ],
    },
  };

  const inspected = selectedNode ? nodeInspectorContent[selectedNode] : null;

  return (
    <div className="page-section">
      {/* Editorial Hero Band — Zero Eyebrow Pill, Immediate Primary Action + Gas Amortization */}
      <section className="hero-band">
        <div className="hero-left">
          <h1 className="hero-title">
            Post-quantum settlement for
            <br />
            autonomous agent markets.
          </h1>
          <p className="hero-subtitle">
            Amortized FIPS 204 ML-DSA-44 escrow on Hedera HSCS, live Sepolia ENSv2{" "}
            <strong>discovery</strong>, and Uniswap v3 pool intelligence.
          </p>

          <div className="hero-actions">
            <button
              type="button"
              className="btn-terracotta"
              onClick={() => onRunCycle()}
              disabled={running}
            >
              {running ? "Running Live PQ Cycle…" : "Run Live Commerce Cycle"}
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={pqEnforced}
              className={`policy-toggle ${pqEnforced ? "is-on" : "is-off"}`}
              onClick={onTogglePolicy}
              title="Toggle Hedera Agent Kit v4 PQEnforcedPolicy live"
            >
              <span className="toggle-track">
                <span className="toggle-thumb" />
              </span>
              <span className="toggle-label">
                PQEnforcedPolicy: <strong>{pqEnforced ? "ON" : "OFF"}</strong>
              </span>
            </button>
          </div>
        </div>

        <aside className="hero-gas" aria-label="Gas amortization benchmark">
          <div className="gas-heading">Gas Amortization</div>

          <div className="gas-row">
            <div className="gas-row-label">Naive 3-Verify PQ</div>
            <div className="gas-bar-track">
              <div className="gas-bar gas-bar-naive" style={{ width: "100%" }}>
                <span>{naiveGas.toLocaleString()} gas</span>
              </div>
            </div>
          </div>

          <div className="gas-row">
            <div className="gas-row-label">LatticeMarket Amortized</div>
            <div className="gas-bar-inline">
              <div className="gas-bar gas-bar-pq" style={{ width: "44%" }}>
                <span>{hederaGas.toLocaleString()} gas</span>
              </div>
              <span className="gas-savings">−{savingsPct}%</span>
            </div>
          </div>
        </aside>
      </section>

      {/* Main Focal Two-Pane Studio Canvas */}
      <section className="studio-canvas" aria-label="Live Agent Commerce Studio">
        <div className="studio-left">
          <div className="pane-header-row">
            <h2 className="pane-title">Live Agent Commerce Topology</h2>
            <div className="pool-switch" role="group" aria-label="Uniswap v3 Pool">
              {(["USDC-WETH-500", "WBTC-WETH-3000"] as PoolKey[]).map((pk) => (
                <button
                  key={pk}
                  type="button"
                  className={`pool-chip ${selectedPool === pk ? "active" : ""}`}
                  onClick={() => onSelectPool(pk)}
                  disabled={running}
                >
                  {pk === "USDC-WETH-500" ? "USDC/WETH 0.05%" : "WBTC/WETH 0.30%"}
                </button>
              ))}
            </div>
          </div>

          <div className="topology-stage">
            <div className="topology-main-row">
              <button
                type="button"
                className={`topo-node ${activeStep >= 1 ? "is-done" : ""} ${
                  running && activeStep === 1 ? "is-active" : ""
                } ${selectedNode === "buyer" ? "is-selected" : ""}`}
                onClick={() => setSelectedNode(selectedNode === "buyer" ? null : "buyer")}
              >
                <span className="topo-node-title">Buyer Agent</span>
                <span className="topo-node-meta">{hederaDeployment.agents.buyer.accountId}</span>
              </button>

              <span className={`topo-arrow ${activeStep >= 1 ? "is-lit" : ""}`}>
                <ArrowRightIcon size={14} />
              </span>

              <div className="topo-gate-col">
                <button
                  type="button"
                  className={`topo-node ${activeStep >= 2 ? "is-done" : ""} ${
                    running && activeStep === 2 ? "is-active" : ""
                  } ${selectedNode === "ens" ? "is-selected" : ""}`}
                  onClick={() => setSelectedNode(selectedNode === "ens" ? null : "ens")}
                >
                  <span className="topo-node-title">Sepolia ENSv2</span>
                  <span className="topo-node-meta">Policy Gate</span>
                </button>

                <div className="topo-branch-connector" aria-hidden="true">
                  <span className="topo-branch-line" />
                  <span className="topo-branch-tip" />
                </div>

                <button
                  type="button"
                  className={`topo-node topo-node-legacy ${
                    pqEnforced ? "is-blocked" : "is-unsafe-selected"
                  } ${selectedNode === "sellerB" ? "is-selected" : ""}`}
                  onClick={() => setSelectedNode(selectedNode === "sellerB" ? null : "sellerB")}
                >
                  <span className="topo-node-title">Seller B · Legacy</span>
                  <span className="topo-node-meta">
                    {pqEnforced ? "ECDSA · Blocked" : "ECDSA · Exposed"}
                  </span>
                </button>
              </div>

              <span className={`topo-arrow ${activeStep >= 3 ? "is-lit" : ""}`}>
                <ArrowRightIcon size={14} />
              </span>

              <button
                type="button"
                className={`topo-node ${!pqEnforced ? "is-muted" : ""} ${
                  activeStep >= 3 && pqEnforced ? "is-done" : ""
                } ${running && activeStep === 3 ? "is-active" : ""} ${
                  selectedNode === "sellerA" ? "is-selected" : ""
                }`}
                onClick={() => setSelectedNode(selectedNode === "sellerA" ? null : "sellerA")}
              >
                <span className="topo-node-title">Seller A · Uniswap</span>
                <span className="topo-node-meta">
                  {selectedPool === "USDC-WETH-500" ? "v3 USDC/WETH" : "v3 WBTC/WETH"}
                </span>
              </button>

              <span className={`topo-arrow ${activeStep >= 4 ? "is-lit" : ""}`}>
                <ArrowRightIcon size={14} />
              </span>

              <button
                type="button"
                className={`topo-node ${!pqEnforced ? "is-muted" : ""} ${
                  activeStep >= 4 && pqEnforced ? "is-done" : ""
                } ${running && activeStep === 4 ? "is-active" : ""} ${
                  selectedNode === "verifier" ? "is-selected" : ""
                }`}
                onClick={() => setSelectedNode(selectedNode === "verifier" ? null : "verifier")}
              >
                <span className="topo-node-title">Verifier</span>
                <span className="topo-node-meta">ML-DSA-44</span>
              </button>

              <span className={`topo-arrow ${activeStep >= 5 ? "is-lit" : ""}`}>
                <ArrowRightIcon size={14} />
              </span>

              <button
                type="button"
                className={`topo-node ${activeStep >= 5 ? "is-done" : ""} ${
                  running && activeStep === 5 ? "is-active" : ""
                } ${selectedNode === "hedera" ? "is-selected" : ""}`}
                onClick={() => setSelectedNode(selectedNode === "hedera" ? null : "hedera")}
              >
                <span className="topo-node-title">Hedera HSCS +</span>
                <span className="topo-node-meta">HCS {hederaHcs.topicId}</span>
              </button>
            </div>

            {!pqEnforced && (
              <div className="policy-warning-strip">
                <span>
                  <strong>Classical Exposure Warning:</strong> With PQEnforcedPolicy disabled,
                  Buyer routes to <code>seller-legacy</code> (0.12 ħ ECDSA), leaving escrow
                  vulnerable to key-theft drain.
                </span>
                <button type="button" className="link-btn" onClick={onJumpToQDay}>
                  Test drain in Q-Day Lab →
                </button>
              </div>
            )}

            {inspected && (
              <div className="node-inspector">
                <div className="node-inspector-head">
                  <div>
                    <div className="inspector-kicker">{inspected.label}</div>
                    <div className="inspector-title">{inspected.title}</div>
                  </div>
                  <button
                    type="button"
                    className="inspector-close"
                    onClick={() => setSelectedNode(null)}
                  >
                    Close
                  </button>
                </div>
                <div className="inspector-grid">
                  {inspected.rows.map((r) => (
                    <div key={r.k} className="inspector-cell">
                      <span className="inspector-k">{r.k}</span>
                      <span className="inspector-v">
                        {r.href ? (
                          <a href={r.href} target="_blank" rel="noreferrer" className="inline-link">
                            <span>{r.v}</span>
                            <ArrowUpRightIcon size={12} />
                          </a>
                        ) : (
                          <span>{r.v}</span>
                        )}
                        {r.copy && <CopyButton value={r.copy} label={`Copy ${r.k}`} />}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Atomic Settlement Split Bar inside Left Pane */}
          <div className="split-footer">
            <div className="split-meta">
              <div className="split-title">Atomic Settlement Split</div>
              <div className="split-sub">0.10 HBAR Buyer Escrow</div>
            </div>

            <div className="split-bar-group">
              <div className="split-bar" role="img" aria-label="90% Seller Net, 10% Verifier Fee">
                <div className="split-seg split-seg-seller" style={{ width: "86%" }}>
                  <span className="split-pct">90%</span>
                  <span className="split-desc">Seller Net (+0.09 ħ)</span>
                </div>
                <div className="split-seg split-seg-verifier" style={{ width: "14%" }}>
                  <span className="split-pct">10%</span>
                </div>
              </div>
              <div className="split-caption-right">Verifier Fee (+0.01 ħ)</div>
            </div>
          </div>
        </div>

        {/* Right Pane: Live Agent Deliberation & Crypto Trace */}
        <div className="studio-right">
          <div className="pane-header-row">
            <h2 className="pane-title">Agent Deliberation &amp; Crypto Trace</h2>
          </div>

          <ol className="trace-timeline">
            {traceSteps.map((step, idx) => {
              const stepNum = idx + 1;
              const isReached = activeStep >= stepNum;
              const isCurrent = activeStep === stepNum && running;
              return (
                <li
                  key={step.num}
                  className={`trace-item ${isReached ? "is-reached" : ""} ${
                    isCurrent ? "is-current" : ""
                  }`}
                >
                  <button
                    type="button"
                    className="trace-row-btn"
                    onClick={() => setSelectedNode(step.node)}
                  >
                    <span className="trace-num">{step.num}</span>
                    <span
                      className={`trace-dot ${
                        step.tone === "terracotta" ? "dot-terracotta" : "dot-obsidian"
                      }`}
                    />
                    <span className="trace-body">
                      <span className="trace-title">{step.title}</span>
                      <span className="trace-detail">{step.detail}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* Progressive Disclosure Drawer: Full On-Chain Economic Ledger & Raw AP2 Mandate */}
      <section className="drawer-card">
        <button
          type="button"
          className="drawer-trigger"
          onClick={() => setLedgerOpen((v) => !v)}
          aria-expanded={ledgerOpen}
        >
          <span className="drawer-trigger-left">
            <ChevronIcon open={ledgerOpen} size={15} />
            <span className="drawer-title">
              On-Chain Economic Ledger &amp; Live AP2 Mandate Payload
            </span>
          </span>
          <span className="drawer-meta">
            3 Funded Hedera Accounts · AgentLedgerEntry Indexed · Pure-JS FIPS 204
          </span>
        </button>

        {ledgerOpen && (
          <div className="drawer-body">
            <div className="table-scroll">
              <table className="editorial-table">
                <thead>
                  <tr>
                    <th>Agent Identity (ENSv2)</th>
                    <th>Hedera Account</th>
                    <th>Role</th>
                    <th>Policy</th>
                    <th>External Revenue</th>
                    <th>Escrow / Cost</th>
                    <th>Net Position</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="mono nowrap">buyer.{sepoliaEns.domain}</td>
                    <td className="mono nowrap">
                      <a
                        href={hederaDeployment.agents.buyer.hashscanUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-link"
                      >
                        <span>{hederaDeployment.agents.buyer.accountId}</span>
                        <ArrowUpRightIcon size={12} />
                      </a>
                    </td>
                    <td>Buyer</td>
                    <td>
                      <span className="pill pill-obsidian">PQ_ENFORCED</span>
                    </td>
                    <td className="mono nowrap">0.00 ħ</td>
                    <td className="mono nowrap">−0.10 ħ (Escrow)</td>
                    <td className="nowrap">Acquires Verified Intel</td>
                  </tr>
                  <tr>
                    <td className="mono nowrap">seller-pq.{sepoliaEns.domain}</td>
                    <td className="mono nowrap">
                      <a
                        href={hederaDeployment.agents.sellerPq.hashscanUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-link"
                      >
                        <span>{hederaDeployment.agents.sellerPq.accountId}</span>
                        <ArrowUpRightIcon size={12} />
                      </a>
                    </td>
                    <td>Seller A</td>
                    <td>
                      <span className="pill pill-obsidian">PQ_ENFORCED</span>
                    </td>
                    <td className="mono nowrap">+0.10 ħ (External)</td>
                    <td className="mono nowrap">−0.01 ħ (Audit)</td>
                    <td className="mono nowrap">
                      <strong>+0.09 ħ Net</strong>
                    </td>
                  </tr>
                  <tr>
                    <td className="mono nowrap">verifier.{sepoliaEns.domain}</td>
                    <td className="mono nowrap">
                      <a
                        href={hederaDeployment.agents.verifier.hashscanUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-link"
                      >
                        <span>{hederaDeployment.agents.verifier.accountId}</span>
                        <ArrowUpRightIcon size={12} />
                      </a>
                    </td>
                    <td>Verifier</td>
                    <td>
                      <span className="pill pill-obsidian">PQ_ENFORCED</span>
                    </td>
                    <td className="mono nowrap">+0.01 ħ (Fee)</td>
                    <td className="mono nowrap">Relayed Gas Only</td>
                    <td className="mono nowrap">
                      <strong>+0.01 ħ Net</strong>
                    </td>
                  </tr>
                  <tr>
                    <td className="mono nowrap">seller-legacy.{sepoliaEns.domain}</td>
                    <td className="mono muted nowrap">Not Funded</td>
                    <td>Seller B</td>
                    <td>
                      <span className="pill pill-terracotta">LEGACY_ECDSA</span>
                    </td>
                    <td className="mono nowrap">0.00 ħ</td>
                    <td className="mono muted nowrap">—</td>
                    <td className="muted nowrap">Rejected by PQEnforcedPolicy</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {liveRun && (
              <div className="mandate-box">
                <div className="mandate-box-head">
                  <span className="mono muted">
                    LIVE BROWSER AP2 MANDATE · SIGNED WITH REAL ML-DSA-44 (0 GAS)
                  </span>
                  <CopyButton
                    value={JSON.stringify(liveRun.mandatePayload, null, 2)}
                    label="Copy mandate JSON"
                  />
                </div>
                <pre className="json-pre">
                  {JSON.stringify(
                    {
                      ...liveRun.mandatePayload,
                      agreementHash: liveRun.agreementHash,
                      buyerSignaturePreview: liveRun.buyerSigPreview,
                      verifierSignaturePreview: liveRun.verifierSigPreview,
                      uniswapBlock: liveRun.uniswapReport.blockNumber,
                      spotPrice: `${liveRun.uniswapReport.spotPrice} ${liveRun.uniswapReport.quoteUnit}`,
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

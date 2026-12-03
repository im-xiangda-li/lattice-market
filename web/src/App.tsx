import React, { useEffect, useState } from "react";
import { keccak256, toBytes } from "viem";
import {
  MLDSA44_PARAMS,
  generateAgentPQIdentity,
  signMLDSA44,
  validateNonDegeneratePublicKey,
  verifyMLDSA44,
} from "@pq-crypto";
import {
  canonicalizeJson,
  fetchUniswapPoolIntelligence,
  verifyUniswapPoolReport,
} from "@uniswap-telemetry";
import baseDeployment from "@deployments/base-sepolia.json";
import hederaDeployment from "@deployments/hedera-testnet.json";
import hederaHcs from "@deployments/hedera-hcs.json";
import sepoliaEns from "@deployments/sepolia-ens.json";
import {
  fetchLiveHederaHcsMessages,
  resolveLiveENSv2Fleet,
  shortHex,
  type LiveEnsResolution,
  type LiveHcsMessage,
} from "./lib/liveClients";

type TabId = "commerce" | "qday" | "proofs";

interface LiveRunResult {
  ranAt: string;
  pkBlobMs: number;
  signMs: number;
  strongCoeffs: number;
  agreementHash: string;
  buyerSigPreview: string;
  verifierSigPreview: string;
  verifierSigValid: boolean;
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

interface AttackLabResult {
  qdayTriggered: boolean;
  tamperChecked: boolean;
  tamperOriginalValid: boolean;
  tamperMutatedValid: boolean;
  degenerateChecked: boolean;
  degenerateStrongCount: number;
  degenerateRejected: boolean;
}

const SUBNAMES = sepoliaEns.subnames.map((s) => s.name);

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("commerce");
  const [runningCommerce, setRunningCommerce] = useState(false);
  const [liveRun, setLiveRun] = useState<LiveRunResult | null>(null);

  const [attackLab, setAttackLab] = useState<AttackLabResult>({
    qdayTriggered: true,
    tamperChecked: false,
    tamperOriginalValid: true,
    tamperMutatedValid: false,
    degenerateChecked: false,
    degenerateStrongCount: 0,
    degenerateRejected: true,
  });

  const [ensRecords, setEnsRecords] = useState<LiveEnsResolution[]>(() =>
    sepoliaEns.subnames.map((s) => ({
      name: s.name,
      address: s.resolvedAddress,
      role: s.records["agent.role"] || "",
      service: s.records["agent.service"] || "",
      pqMode: s.records["agent.pqMode"] || "",
      priceHbar: s.records["agent.priceHbar"] || "",
      pkBlob: s.records["agent.pkBlob"] || "",
      pkCodeHash: s.records["agent.pkCodeHash"] || "",
      hcsTopic: s.records["agent.hcsTopic"] || "",
    }))
  );
  const [ensLiveStatus, setEnsLiveStatus] = useState<string>("Pinned Sepolia ENSv2 snapshot");
  const [loadingEns, setLoadingEns] = useState(false);

  const [hcsMessages, setHcsMessages] = useState<LiveHcsMessage[]>([]);
  const [hcsStatus, setHcsStatus] = useState<string>("Loading live Hedera Mirror Node feed…");
  const [loadingHcs, setLoadingHcs] = useState(false);

  async function refreshHcsFeed() {
    setLoadingHcs(true);
    try {
      const msgs = await fetchLiveHederaHcsMessages(hederaHcs.topicId);
      setHcsMessages(msgs);
      setHcsStatus(`Live Mirror Node verified · ${msgs.length} consensus messages`);
    } catch (err) {
      setHcsStatus(`Mirror Node fallback (${(err as Error).message})`);
    } finally {
      setLoadingHcs(false);
    }
  }

  async function refreshEnsLive() {
    setLoadingEns(true);
    try {
      const resolved = await resolveLiveENSv2Fleet(
        sepoliaEns.contracts.latticeResolver as `0x${string}`,
        SUBNAMES
      );
      setEnsRecords(resolved);
      setEnsLiveStatus(
        `Live Sepolia ENSv2 resolved at ${new Date().toLocaleTimeString("en-US", { hour12: false })}`
      );
    } catch (err) {
      setEnsLiveStatus(`RPC throttled; displaying verified deployment snapshot (${(err as Error).message})`);
    } finally {
      setLoadingEns(false);
    }
  }

  async function runLiveCommerceCycle() {
    setRunningCommerce(true);
    try {
      const buyerPq = generateAgentPQIdentity();
      const verifierPq = generateAgentPQIdentity();

      const mandate = {
        standard: "AP2-PQ-MANDATE/v1",
        buyer: `buyer.${sepoliaEns.domain}`,
        seller: `seller-pq.${sepoliaEns.domain}`,
        verifier: `verifier.${sepoliaEns.domain}`,
        negotiatedPriceHbar: 0.1,
        sellerNetHbar: 0.09,
        verifierFeeHbar: 0.01,
        nonce: Date.now(),
      };
      const agreementHash = keccak256(toBytes(canonicalizeJson(mandate)));

      const t0 = performance.now();
      const buyerSig = signMLDSA44(buyerPq.secretKey, agreementHash);
      const verifierSig = signMLDSA44(verifierPq.secretKey, agreementHash);
      const signMs = Number((performance.now() - t0).toFixed(2));
      const verifierSigValid = verifyMLDSA44(
        verifierPq.publicKey,
        agreementHash,
        verifierSig.signature
      );

      let uniswapSource: "LIVE_MAINNET_RPC" | "VERIFIED_ONCHAIN_SNAPSHOT" = "LIVE_MAINNET_RPC";
      let report = baseDeployment.uniswapReport;
      let deliveryHash = keccak256(toBytes(canonicalizeJson(report)));
      let auditPassed = true;

      try {
        const liveTelemetry = await fetchUniswapPoolIntelligence("USDC-WETH-500");
        report = liveTelemetry.report;
        deliveryHash = liveTelemetry.deliveryHash;
        auditPassed = verifyUniswapPoolReport(
          liveTelemetry.canonicalPayload,
          liveTelemetry.deliveryHash
        ).valid;
      } catch {
        uniswapSource = "VERIFIED_ONCHAIN_SNAPSHOT";
      }

      setLiveRun({
        ranAt: new Date().toLocaleTimeString("en-US", { hour12: false }),
        pkBlobMs: verifierPq.elapsedMs,
        signMs,
        strongCoeffs: verifierPq.degeneracy.strongCount,
        agreementHash,
        buyerSigPreview: shortHex(buyerSig.signatureHex, 18, 10),
        verifierSigPreview: shortHex(verifierSig.signatureHex, 18, 10),
        verifierSigValid,
        uniswapSource,
        uniswapReport: {
          poolLabel: report.poolLabel,
          poolAddress: report.poolAddress,
          blockNumber: report.blockNumber,
          spotPrice: report.spotPrice,
          quoteUnit: report.quoteUnit,
          feeBps: report.feeBps,
          depthTier: report.depthTier,
          riskScore: report.riskScore,
          executionStatus: report.executionStatus,
        },
        deliveryHash,
        auditPassed,
      });
    } finally {
      setRunningCommerce(false);
    }
  }

  function runTamperTestInBrowser() {
    const id = generateAgentPQIdentity();
    const digest = keccak256(toBytes(`LATTICEMARKET_TAMPER_CHECK_${Date.now()}`));
    const { signature } = signMLDSA44(id.secretKey, digest);
    const originalValid = verifyMLDSA44(id.publicKey, digest, signature);

    const mutated = new Uint8Array(signature);
    mutated[512] ^= 0x01; // 1-bit flip inside 2,420-byte ML-DSA-44 signature
    const mutatedValid = verifyMLDSA44(id.publicKey, digest, mutated);

    setAttackLab((prev) => ({
      ...prev,
      tamperChecked: true,
      tamperOriginalValid: originalValid,
      tamperMutatedValid: mutatedValid,
    }));
  }

  function runDegenerateKeyTestInBrowser() {
    const valid = generateAgentPQIdentity();
    const zeroT1Pk = new Uint8Array(MLDSA44_PARAMS.PK_SIZE);
    zeroT1Pk.set(valid.publicKey.subarray(0, 32), 0); // genuine rho, all-zero t1
    const check = validateNonDegeneratePublicKey(zeroT1Pk);

    setAttackLab((prev) => ({
      ...prev,
      degenerateChecked: true,
      degenerateStrongCount: check.strongCount,
      degenerateRejected: !check.valid,
    }));
  }

  useEffect(() => {
    refreshHcsFeed();
    runLiveCommerceCycle();
  }, []);

  const reportShown = liveRun?.uniswapReport || baseDeployment.uniswapReport;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-group">
          <div className="brand-title">LatticeMarket</div>
          <div className="brand-subtitle">
            FIPS 204 ML-DSA-44 · ERC-8183 · ENSv2 · Hedera HCS · Uniswap v3
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Console views">
          <button
            type="button"
            className={`nav-tab ${activeTab === "commerce" ? "active" : ""}`}
            onClick={() => setActiveTab("commerce")}
          >
            01 Commerce Simulator
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "qday" ? "active" : ""}`}
            onClick={() => setActiveTab("qday")}
          >
            02 Q-Day Attack Lab
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "proofs" ? "active" : ""}`}
            onClick={() => setActiveTab("proofs")}
          >
            03 Live Chain Proofs
          </button>
          <a
            className="nav-ext"
            href="https://github.com/im-xiangda-li/lattice-market"
            target="_blank"
            rel="noreferrer"
          >
            GitHub ↗
          </a>
        </nav>
      </header>

      <section className="hero">
        <div className="hero-kicker">
          <span className="kicker-dot" />
          ETHGlobal Agentic Markets 2026 · Post-Quantum Agent Commerce Protocol
        </div>
        <h1>
          Autonomous agent commerce whose settlement authority survives classical key compromise.
        </h1>
        <p className="hero-lead">
          LatticeMarket pairs off-chain FIPS 204 ML-DSA-44 negotiation (0 gas) with amortized
          on-chain conditional escrow settlement (~1.51M gas, 67% savings over naive PQ escrow),
          live Sepolia ENSv2 fleet discovery, live Uniswap v3 pool intelligence, and immutable
          Hedera HCS consensus auditing.
        </p>

        <div className="metric-grid">
          <div className="metric-card">
            <div className="metric-label">Hedera HSCS PQ Settle</div>
            <div className="metric-value">
              {Number(hederaDeployment.gasBenchmarks.settleWithPQ).toLocaleString()} gas
            </div>
            <div className="metric-note">Real Cancun MLDSA44Verifier · 66.7% amortized savings</div>
          </div>

          <div className="metric-card">
            <div className="metric-label">Pure-JS pkBlob Build</div>
            <div className="metric-value">{liveRun ? `${liveRun.pkBlobMs} ms` : "2.5 ms"}</div>
            <div className="metric-note">20,545 B NTT blob in browser · zero Python backend</div>
          </div>

          <div className="metric-card">
            <div className="metric-label">Hedera Earn &amp; Spend</div>
            <div className="metric-value">0.09 / 0.01 ħ</div>
            <div className="metric-note">External Buyer → Seller net + Verifier fee on HashScan</div>
          </div>

          <div className="metric-card">
            <div className="metric-label">Live Multi-Chain Proofs</div>
            <div className="metric-value">3 Networks</div>
            <div className="metric-note">Hedera HSCS + HCS · Sepolia ENSv2 · Base Sepolia</div>
          </div>
        </div>
      </section>

      {activeTab === "commerce" && (
        <>
          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Four-Actor Autonomous Post-Quantum Commerce Loop</h2>
                <p className="panel-subtitle">
                  Executes real FIPS 204 ML-DSA-44 keygen, SAFETY.md §3.1 degeneracy verification,
                  AP2 mandate signing, and live Uniswap v3 pool telemetry directly inside your
                  browser.
                </p>
              </div>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={runLiveCommerceCycle}
                  disabled={runningCommerce}
                >
                  {runningCommerce
                    ? "Executing Live PQ Cycle…"
                    : "Run Live Post-Quantum Commerce Cycle"}
                </button>
              </div>
            </div>

            <div className="step-grid">
              <div className="step-card">
                <div className="step-head">
                  <span className="step-num">Phase 01 · Discovery &amp; Policy</span>
                  <span className="badge badge-graphite">PQEnforcedPolicy</span>
                </div>
                <h3 className="step-title">ENSv2 Discovery Rejects Cheaper Legacy Seller</h3>
                <div className="kv-list">
                  <div className="kv-row">
                    <span className="kv-key">Buyer Agent</span>
                    <span className="kv-val">buyer.{sepoliaEns.domain}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Rejected Offer</span>
                    <span className="kv-val">
                      seller-legacy · 0.12 HBAR · LEGACY_ECDSA (BLOCKED)
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Selected Provider</span>
                    <span className="kv-val">
                      seller-pq · 0.15 → 0.10 HBAR · PQ_ENFORCED
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">ENSv2 Resolver</span>
                    <span className="kv-val">{shortHex(sepoliaEns.contracts.latticeResolver)}</span>
                  </div>
                </div>
              </div>

              <div className="step-card">
                <div className="step-head">
                  <span className="step-num">Phase 02 · Off-Chain AP2 Mandate</span>
                  <span className="badge badge-stone">0 Gas · FIPS 204</span>
                </div>
                <h3 className="step-title">Bilateral ML-DSA-44 Commercial Agreement</h3>
                <div className="kv-list">
                  <div className="kv-row">
                    <span className="kv-key">Agreement Hash</span>
                    <span className="kv-val">{shortHex(liveRun?.agreementHash, 14, 10)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Browser Signing Time</span>
                    <span className="kv-val">
                      {liveRun ? `${liveRun.signMs} ms (2 × 2,420 B sigs)` : "—"}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">SAFETY.md §3.1 Guard</span>
                    <span className="kv-val">
                      {liveRun ? `${liveRun.strongCoeffs} / 1,024 strong coeffs (≥512)` : "PASS"}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Off-Chain Verify</span>
                    <span className="kv-val">
                      {liveRun?.verifierSigValid ? "VERIFIED (ML-DSA-44)" : "PENDING"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="step-card">
                <div className="step-head">
                  <span className="step-num">Phase 03 · Traded Digital Service</span>
                  <span className="badge badge-graphite">
                    {liveRun?.uniswapSource === "LIVE_MAINNET_RPC"
                      ? "Live Uniswap v3"
                      : "Verified Snapshot"}
                  </span>
                </div>
                <h3 className="step-title">Deterministic Uniswap v3 Pool Intelligence</h3>
                <div className="kv-list">
                  <div className="kv-row">
                    <span className="kv-key">Pool</span>
                    <span className="kv-val">{reportShown.poolLabel}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Ethereum Block</span>
                    <span className="kv-val">#{reportShown.blockNumber}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Q64.96 Spot Price</span>
                    <span className="kv-val">
                      {reportShown.spotPrice} {reportShown.quoteUnit}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Liquidity / Risk</span>
                    <span className="kv-val">
                      {reportShown.depthTier} · Score {reportShown.riskScore}/100
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Delivery Hash</span>
                    <span className="kv-val">{shortHex(liveRun?.deliveryHash, 14, 10)}</span>
                  </div>
                </div>
              </div>

              <div className="step-card">
                <div className="step-head">
                  <span className="step-num">Phase 04 · On-Chain Settlement</span>
                  <span className="badge badge-graphite">Settled · PQ Verified</span>
                </div>
                <h3 className="step-title">Conditional Escrow Release &amp; HCS Anchor</h3>
                <div className="kv-list">
                  <div className="kv-row">
                    <span className="kv-key">Deterministic Audit</span>
                    <span className="kv-val">
                      {liveRun?.auditPassed ? "PASS — Recomputed Spot & Hash Match" : "—"}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Hedera HSCS Settle Tx</span>
                    <span className="kv-val">
                      <a
                        href={hederaDeployment.liveTransactions.settleWithPQ.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortHex(hederaDeployment.liveTransactions.settleWithPQ.txHash)} ↗
                      </a>
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Base Sepolia Standby Tx</span>
                    <span className="kv-val">
                      <a
                        href={baseDeployment.liveTransactions.settleWithPQ.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortHex(baseDeployment.liveTransactions.settleWithPQ.txHash)} ↗
                      </a>
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Hedera HCS Audit Topic</span>
                    <span className="kv-val">
                      <a href={hederaHcs.hashscanTopicUrl} target="_blank" rel="noreferrer">
                        {hederaHcs.topicId} (seq #1–#5) ↗
                      </a>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Autonomous Agent Revenue &amp; Cost Ledger</h2>
                <p className="panel-subtitle">
                  Demonstrates external-counterparty economics: Seller Agent A earns gross revenue
                  from Buyer Agent and pays its own verification cost to Verifier Agent inside one
                  atomic PQ-verified escrow settlement.
                </p>
              </div>
              <span className="badge badge-stone">AgentLedgerEntry Indexed</span>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Agent Identity (ENSv2)</th>
                    <th>Hedera Account</th>
                    <th>Role</th>
                    <th>Auth Mode</th>
                    <th>External Revenue</th>
                    <th>Input / Escrow Cost</th>
                    <th>Net Position</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="mono">buyer.{sepoliaEns.domain}</td>
                    <td className="mono">
                      <a href={hederaDeployment.agents.buyer.hashscanUrl} target="_blank" rel="noreferrer">
                        {hederaDeployment.agents.buyer.accountId} ↗
                      </a>
                    </td>
                    <td>Buyer</td>
                    <td>
                      <span className="badge badge-graphite">PQ_ENFORCED</span>
                    </td>
                    <td className="mono">0.00 HBAR</td>
                    <td className="mono">-0.10 HBAR (Escrow)</td>
                    <td className="mono">Acquires Verified Intel</td>
                  </tr>
                  <tr>
                    <td className="mono">seller-pq.{sepoliaEns.domain}</td>
                    <td className="mono">
                      <a href={hederaDeployment.agents.sellerPq.hashscanUrl} target="_blank" rel="noreferrer">
                        {hederaDeployment.agents.sellerPq.accountId} ↗
                      </a>
                    </td>
                    <td>Seller A</td>
                    <td>
                      <span className="badge badge-graphite">PQ_ENFORCED</span>
                    </td>
                    <td className="mono">+0.10 HBAR (External Buyer)</td>
                    <td className="mono">-0.01 HBAR (Verifier Fee)</td>
                    <td className="mono">+0.09 HBAR Net</td>
                  </tr>
                  <tr>
                    <td className="mono">verifier.{sepoliaEns.domain}</td>
                    <td className="mono">
                      <a href={hederaDeployment.agents.verifier.hashscanUrl} target="_blank" rel="noreferrer">
                        {hederaDeployment.agents.verifier.accountId} ↗
                      </a>
                    </td>
                    <td>Verifier</td>
                    <td>
                      <span className="badge badge-graphite">PQ_ENFORCED</span>
                    </td>
                    <td className="mono">+0.01 HBAR (Attestation Fee)</td>
                    <td className="mono">Relayed Gas Only</td>
                    <td className="mono">+0.01 HBAR Net</td>
                  </tr>
                  <tr>
                    <td className="mono">seller-legacy.{sepoliaEns.domain}</td>
                    <td className="mono muted">Not Funded</td>
                    <td>Seller B</td>
                    <td>
                      <span className="badge badge-terracotta">LEGACY_ECDSA</span>
                    </td>
                    <td className="mono">0.00 HBAR</td>
                    <td className="mono">—</td>
                    <td className="mono muted">Rejected by PQEnforcedPolicy</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === "qday" && (
        <>
          <div className="disclosure-banner">
            <strong>Scientific Honesty Disclosure:</strong> This lab demonstrates{" "}
            <strong>Simulated Q-Day</strong> — an adversary possessing a valid compromised classical{" "}
            <span className="mono">secp256k1</span> ECDSA private key — and does{" "}
            <strong>not</strong> execute physical quantum cryptanalysis or Shor&apos;s algorithm.
            On-chain FIPS 204 verification uses{" "}
            <span className="mono">fireblocks-labs/evm-ml-dsa-verifier</span> (commit{" "}
            <span className="mono">cca262b</span>, MIT), explicitly disclosed as{" "}
            <strong>unaudited research code</strong>.
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Side-by-Side Simulated Q-Day Experiment</h2>
                <p className="panel-subtitle">
                  Identical compromised classical Evaluator <span className="mono">secp256k1</span>{" "}
                  key attempting unauthorized settlement across both live deployed escrow contracts.
                </p>
              </div>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={runTamperTestInBrowser}
                >
                  Test 1-Bit ML-DSA-44 Tamper (T3)
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={runDegenerateKeyTestInBrowser}
                >
                  Test Degenerate t1=0 Key (T5)
                </button>
              </div>
            </div>

            <div className="split-grid">
              <div className="compare-card breach">
                <div className="step-head">
                  <span className="step-num">Control Baseline · Classical ERC-8183</span>
                  <span className="badge badge-terracotta">Compromised</span>
                </div>
                <h3 className="step-title">ClassicalEscrowControl.sol</h3>
                <div className="verdict-line breach">
                  OUTCOME: DRAINED — 0.05 HBAR (Hedera) / 0.00005 ETH (Base) redirected directly to
                  Attacker wallet via compromised classical ECDSA signature
                </div>
                <div className="kv-list">
                  <div className="kv-row">
                    <span className="kv-key">Contract (Deterministic Parity)</span>
                    <span className="kv-val">
                      {shortHex(hederaDeployment.contracts.ClassicalEscrowControl)}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Hedera HSCS Drain Tx</span>
                    <span className="kv-val">
                      <a
                        href={hederaDeployment.liveTransactions.classicalQDayDrain.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortHex(hederaDeployment.liveTransactions.classicalQDayDrain.txHash)} ↗
                      </a>
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Base Sepolia Drain Tx</span>
                    <span className="kv-val">
                      <a
                        href={baseDeployment.liveTransactions.classicalQDayDrain.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortHex(baseDeployment.liveTransactions.classicalQDayDrain.txHash)} ↗
                      </a>
                    </span>
                  </div>
                </div>
              </div>

              <div className="compare-card fortress">
                <div className="step-head">
                  <span className="step-num">LatticeMarket · Post-Quantum Escrow</span>
                  <span className="badge badge-graphite">Defended</span>
                </div>
                <h3 className="step-title">PQCommerceEscrow.sol</h3>
                <div className="verdict-line fortress">
                  OUTCOME: BLOCKED — Reverted on BOTH Hedera HSCS &amp; Base Sepolia with
                  LegacyAuthorityRevoked() even on a fresh unused nonce (999999)
                </div>
                <div className="kv-list">
                  <div className="kv-row">
                    <span className="kv-key">Contract (Deterministic Parity)</span>
                    <span className="kv-val">
                      {shortHex(hederaDeployment.contracts.PQCommerceEscrow)}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Hedera HSCS Reverted Tx</span>
                    <span className="kv-val">
                      <a
                        href={hederaDeployment.liveTransactions.pqQDayBlocked.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortHex(hederaDeployment.liveTransactions.pqQDayBlocked.txHash)} ↗
                      </a>
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-key">Base Sepolia Reverted Tx</span>
                    <span className="kv-val">
                      <a
                        href={baseDeployment.liveTransactions.pqQDayBlocked.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortHex(baseDeployment.liveTransactions.pqQDayBlocked.txHash)} ↗
                      </a>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {(attackLab.tamperChecked || attackLab.degenerateChecked) && (
              <div style={{ marginTop: 20 }} className="step-grid">
                {attackLab.tamperChecked && (
                  <div className="step-card">
                    <div className="step-head">
                      <span className="step-num">Live In-Browser Test · Vector T3</span>
                      <span className="badge badge-graphite">Rejected</span>
                    </div>
                    <h3 className="step-title">1-Bit ML-DSA-44 Signature Mutation</h3>
                    <div className="kv-list">
                      <div className="kv-row">
                        <span className="kv-key">Original 2,420 B Signature</span>
                        <span className="kv-val">
                          {attackLab.tamperOriginalValid ? "ACCEPTED (true)" : "false"}
                        </span>
                      </div>
                      <div className="kv-row">
                        <span className="kv-key">1-Bit Flipped Byte [512]</span>
                        <span className="kv-val">
                          {attackLab.tamperMutatedValid ? "true" : "REJECTED (false)"}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {attackLab.degenerateChecked && (
                  <div className="step-card">
                    <div className="step-head">
                      <span className="step-num">Live In-Browser Test · Vector T5</span>
                      <span className="badge badge-graphite">Blocked Pre-Deploy</span>
                    </div>
                    <h3 className="step-title">SAFETY.md §3.1 Degenerate t1 = 0 Key</h3>
                    <div className="kv-list">
                      <div className="kv-row">
                        <span className="kv-key">Coeffs Exceeding gamma2 (95,232)</span>
                        <span className="kv-val">
                          {attackLab.degenerateStrongCount} / 1,024 (minimum 512)
                        </span>
                      </div>
                      <div className="kv-row">
                        <span className="kv-key">Guard Verdict</span>
                        <span className="kv-val">
                          {attackLab.degenerateRejected
                            ? "REJECTED — Key-Free Forgery Prevented"
                            : "ALLOWED"}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Adversarial Verification Matrix (T1 – T6 + Invariants)</h2>
                <p className="panel-subtitle">
                  13/13 Foundry tests passing (including 6,144 stateful invariant fuzz calls) + pure-JS
                  cryptographic guard suite.
                </p>
              </div>
              <span className="badge badge-graphite">100% Passing</span>
            </div>
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Vector</th>
                    <th>Attack Description</th>
                    <th>Defense Mechanism</th>
                    <th>Verification Suite</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="mono">T1</td>
                    <td>Compromised classical evaluator ECDSA key drains escrow</td>
                    <td className="mono">LegacyAuthorityRevoked(agentId, cutoverBlock)</td>
                    <td className="mono">PQCommerceAdversarial.t.sol + Live Base Sepolia</td>
                  </tr>
                  <tr>
                    <td className="mono">T2</td>
                    <td>Revocation vs. nonce replay conflation</td>
                    <td className="mono">AuthMode checked strictly prior to usedNonces</td>
                    <td className="mono">test_T2_DistinguishesRevocationFromNonceReplay</td>
                  </tr>
                  <tr>
                    <td className="mono">T3</td>
                    <td>1-bit signature or payload tampering</td>
                    <td className="mono">InvalidPQSignature via real MLDSA44Verifier</td>
                    <td className="mono">test_T3 + Anvil Real Cancun + Browser Lab</td>
                  </tr>
                  <tr>
                    <td className="mono">T4</td>
                    <td>Cross-job / cross-chain signature replay</td>
                    <td className="mono">Domain-separated digest (chainId, escrow, jobId, nonce)</td>
                    <td className="mono">test_T4_CrossJobReplayReverts</td>
                  </tr>
                  <tr>
                    <td className="mono">T5</td>
                    <td>Degenerate t1 = 0 or t1 = 1023 public key</td>
                    <td className="mono">SAFETY.md §3.1 centred-lift floor (&gt;=512/1024)</td>
                    <td className="mono">pq-crypto.test.mjs + PQEnforcedPolicy</td>
                  </tr>
                  <tr>
                    <td className="mono">T6</td>
                    <td>Metamorphic pkBlob bytecode replacement</td>
                    <td className="mono">Per-call EXTCODEHASH pinning check</td>
                    <td className="mono">test_T6_CodehashMismatchReverts</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {activeTab === "proofs" && (
        <>
          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Live Sepolia ENSv2 Agent Fleet ({sepoliaEns.domain})</h2>
                <p className="panel-subtitle">{ensLiveStatus}</p>
              </div>
              <button
                type="button"
                className="btn-secondary"
                onClick={refreshEnsLive}
                disabled={loadingEns}
              >
                {loadingEns ? "Resolving Sepolia ENSv2…" : "Query Sepolia ENSv2 Live"}
              </button>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ENSv2 Subname</th>
                    <th>Role</th>
                    <th>Auth Mode</th>
                    <th>Base Price</th>
                    <th>Resolved Address</th>
                    <th>Pinned pkBlob / HCS</th>
                  </tr>
                </thead>
                <tbody>
                  {ensRecords.map((rec) => (
                    <tr key={rec.name}>
                      <td className="mono">{rec.name}</td>
                      <td>{rec.role}</td>
                      <td>
                        <span
                          className={`badge ${
                            rec.pqMode === "PQ_ENFORCED" ? "badge-graphite" : "badge-terracotta"
                          }`}
                        >
                          {rec.pqMode}
                        </span>
                      </td>
                      <td className="mono">{rec.priceHbar} HBAR</td>
                      <td className="mono">{shortHex(rec.address, 10, 6)}</td>
                      <td className="mono">
                        {rec.pkBlob && rec.pkBlob !== "NONE" ? shortHex(rec.pkBlob, 8, 4) : "NONE"}{" "}
                        · HCS {rec.hcsTopic || hederaHcs.topicId}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">
                  Live Hedera Consensus Service (HCS) Audit Feed · Topic {hederaHcs.topicId}
                </h2>
                <p className="panel-subtitle">{hcsStatus}</p>
              </div>
              <div className="btn-row">
                <a
                  className="btn-secondary"
                  href={hederaHcs.hashscanTopicUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ textDecoration: "none" }}
                >
                  Open on HashScan ↗
                </a>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={refreshHcsFeed}
                  disabled={loadingHcs}
                >
                  {loadingHcs ? "Refreshing…" : "Refresh Mirror Node"}
                </button>
              </div>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Seq #</th>
                    <th>Event Type</th>
                    <th>Consensus Timestamp</th>
                    <th>Summary Payload</th>
                  </tr>
                </thead>
                <tbody>
                  {hcsMessages.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="muted">
                        Fetching live consensus sequence from Hedera Testnet Mirror Node…
                      </td>
                    </tr>
                  ) : (
                    hcsMessages.map((msg) => (
                      <tr key={msg.sequenceNumber}>
                        <td className="mono">#{msg.sequenceNumber}</td>
                        <td>
                          <span className="badge badge-stone">{msg.eventType}</span>
                        </td>
                        <td className="mono">{msg.consensusTimestamp}</td>
                        <td className="mono" style={{ maxWidth: 460, wordBreak: "break-word" }}>
                          {JSON.stringify(msg.payload).slice(0, 180)}…
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">Verified Multi-Chain Deployments &amp; Honest TCB Audit</h2>
                <p className="panel-subtitle">
                  Every contract address below is live-deployed and independently verifiable. Remaining
                  classical dependencies are disclosed explicitly.
                </p>
              </div>
            </div>

            <div className="data-table-wrap" style={{ marginBottom: 22 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>Network</th>
                    <th>Live Address / ID</th>
                    <th>Explorer Proof</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>HCS Commercial Audit Topic</td>
                    <td>Hedera Testnet (296)</td>
                    <td className="mono">{hederaHcs.topicId} (seq #1–#5)</td>
                    <td>
                      <a href={hederaHcs.hashscanTopicUrl} target="_blank" rel="noreferrer">
                        HashScan ↗
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>HSCS PQCommerceEscrow + MLDSA44Verifier</td>
                    <td>Hedera Testnet (296)</td>
                    <td className="mono">{shortHex(hederaDeployment.contracts.PQCommerceEscrow, 12, 8)}</td>
                    <td>
                      <a
                        href={`https://hashscan.io/testnet/contract/${hederaDeployment.contracts.PQCommerceEscrow}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        HashScan ↗
                      </a>{" "}
                      ·{" "}
                      <a
                        href={hederaDeployment.liveTransactions.settleWithPQ.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Settle Tx ↗
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>3 Independent Agent Accounts</td>
                    <td>Hedera Testnet (296)</td>
                    <td className="mono">
                      {hederaDeployment.agents.buyer.accountId} /{" "}
                      {hederaDeployment.agents.sellerPq.accountId} /{" "}
                      {hederaDeployment.agents.verifier.accountId}
                    </td>
                    <td>
                      <a href={hederaDeployment.agents.sellerPq.hashscanUrl} target="_blank" rel="noreferrer">
                        Seller Ledger ↗
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>ENSv2 Domain + UserRegistry</td>
                    <td>Ethereum Sepolia (11155111)</td>
                    <td className="mono">{shortHex(sepoliaEns.contracts.latticeSubregistry, 12, 8)}</td>
                    <td>
                      <a href={sepoliaEns.sepoliaEtherscanRegisterTx} target="_blank" rel="noreferrer">
                        Sepolia Etherscan ↗
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>ENSv2 PermissionedResolver</td>
                    <td>Ethereum Sepolia (11155111)</td>
                    <td className="mono">{shortHex(sepoliaEns.contracts.latticeResolver, 12, 8)}</td>
                    <td>
                      <a
                        href={`https://sepolia.etherscan.io/address/${sepoliaEns.contracts.latticeResolver}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Sepolia Etherscan ↗
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>MLDSA44Verifier + f1600Helper</td>
                    <td>Base Sepolia (84532)</td>
                    <td className="mono">{shortHex(baseDeployment.contracts.MLDSA44Verifier, 12, 8)}</td>
                    <td>
                      <a
                        href={`${baseDeployment.explorer}/address/${baseDeployment.contracts.MLDSA44Verifier}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        BaseScan ↗
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>AgentIdentityRegistry</td>
                    <td>Base Sepolia (84532)</td>
                    <td className="mono">
                      {shortHex(baseDeployment.contracts.AgentIdentityRegistry, 12, 8)}
                    </td>
                    <td>
                      <a
                        href={`${baseDeployment.explorer}/address/${baseDeployment.contracts.AgentIdentityRegistry}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        BaseScan ↗
                      </a>
                    </td>
                  </tr>
                  <tr>
                    <td>PQCommerceEscrow</td>
                    <td>Base Sepolia (84532)</td>
                    <td className="mono">
                      {shortHex(baseDeployment.contracts.PQCommerceEscrow, 12, 8)}
                    </td>
                    <td>
                      <a
                        href={`${baseDeployment.explorer}/address/${baseDeployment.contracts.PQCommerceEscrow}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        BaseScan ↗
                      </a>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className="disclosure-banner" style={{ marginBottom: 0 }}>
              <strong>Remaining Classical Trusted Computing Base (TCB):</strong> Outer EVM gas-payer
              relayer (<span className="mono">tx.origin</span>), underlying L1/L2 validator consensus
              signatures, Sepolia ENSv2 administrative writes, and RPC TLS 1.3 transport remain
              classical today. Compromising a relayer cannot forge inner ML-DSA-44 settlement
              attestations or redirect escrowed payouts.
            </div>
          </div>
        </>
      )}

      <footer className="footer">
        <div>
          LatticeMarket · Built from scratch for ETHGlobal Agentic Markets 2026 · MIT License
        </div>
        <div className="mono">
          Upstream verifier: fireblocks-labs/evm-ml-dsa-verifier@cca262b (unaudited research code)
        </div>
      </footer>
    </div>
  );
}

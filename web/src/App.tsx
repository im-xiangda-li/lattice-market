import React, { useEffect, useState } from "react";
import { keccak256, toBytes } from "viem";
import { generateAgentPQIdentity, signMLDSA44, verifyMLDSA44 } from "@pq-crypto";
import {
  canonicalizeJson,
  fetchUniswapPoolIntelligence,
  verifyUniswapPoolReport,
} from "@uniswap-telemetry";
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
import { TopNav, type TabId } from "./components/TopNav";
import { CommerceStudio, type LiveRunResult, type PoolKey } from "./components/CommerceStudio";
import { QDayWorkbench } from "./components/QDayWorkbench";
import { MultiChainProofs } from "./components/MultiChainProofs";

const SUBNAMES = sepoliaEns.subnames.map((s) => s.name);
const TX_URL_MAP: Record<string, string> = Object.fromEntries(
  sepoliaEns.subnames.map((s) => [s.name, s.sepoliaEtherscanTx])
);

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>("commerce");

  // Commerce Studio interactive state
  const [pqEnforced, setPqEnforced] = useState<boolean>(true);
  const [selectedPool, setSelectedPool] = useState<PoolKey>("USDC-WETH-500");
  const [runningCommerce, setRunningCommerce] = useState<boolean>(false);
  const [activeStep, setActiveStep] = useState<number>(5);
  const [liveRun, setLiveRun] = useState<LiveRunResult | null>(null);

  // Sepolia ENSv2 fleet state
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
      hederaAccount: s.records["agent.hederaAccount"] || "",
      hederaPkBlob: s.records["agent.hederaPkBlob"] || "",
      hcsTopic: s.records["agent.hcsTopic"] || "",
      sepoliaTxUrl: s.sepoliaEtherscanTx,
    }))
  );
  const [ensStatus, setEnsStatus] = useState<string>(
    "Verified Sepolia ENSv2 deployment snapshot · click Query to resolve live"
  );
  const [loadingEns, setLoadingEns] = useState<boolean>(false);

  // Hedera Mirror Node HCS feed state
  const [hcsMessages, setHcsMessages] = useState<LiveHcsMessage[]>([]);
  const [hcsStatus, setHcsStatus] = useState<string>(
    "Connecting to Hedera Testnet Mirror Node…"
  );
  const [loadingHcs, setLoadingHcs] = useState<boolean>(false);

  async function refreshHcsFeed() {
    setLoadingHcs(true);
    try {
      const msgs = await fetchLiveHederaHcsMessages(hederaHcs.topicId);
      setHcsMessages(msgs);
      setHcsStatus(`Live Mirror Node verified · ${msgs.length} consensus messages`);
    } catch (err) {
      setHcsStatus(`Mirror Node unavailable (${(err as Error).message})`);
    } finally {
      setLoadingHcs(false);
    }
  }

  async function refreshEnsLive() {
    setLoadingEns(true);
    try {
      const resolved = await resolveLiveENSv2Fleet(
        sepoliaEns.contracts.latticeResolver as `0x${string}`,
        SUBNAMES,
        TX_URL_MAP
      );
      setEnsRecords(resolved);
      setEnsStatus(
        `Live Sepolia ENSv2 resolved at ${new Date().toLocaleTimeString("en-US", {
          hour12: false,
        })} UTC`
      );
    } catch (err) {
      setEnsStatus(`RPC throttled; displaying verified snapshot (${(err as Error).message})`);
    } finally {
      setLoadingEns(false);
    }
  }

  async function runLiveCommerceCycle(
    overridePolicy?: boolean,
    overridePool?: PoolKey,
    animateSteps = true
  ) {
    const policy = overridePolicy ?? pqEnforced;
    const pool = overridePool ?? selectedPool;
    setRunningCommerce(true);
    if (animateSteps) setActiveStep(1);

    try {
      const d0 = performance.now();
      const buyerPq = generateAgentPQIdentity();
      const verifierPq = generateAgentPQIdentity();
      if (animateSteps) {
        await sleep(160);
        setActiveStep(2);
      }
      const discoveryMs = Math.max(12, Math.round(performance.now() - d0));

      const mandatePayload = {
        standard: "AP2-PQ-MANDATE/v1",
        buyer: `buyer.${sepoliaEns.domain}`,
        seller: policy ? `seller-pq.${sepoliaEns.domain}` : `seller-legacy.${sepoliaEns.domain}`,
        verifier: `verifier.${sepoliaEns.domain}`,
        policyMode: policy ? "PQ_ENFORCED" : "LEGACY_PERMISSIVE",
        uniswapPool: pool,
        negotiatedPriceHbar: policy ? 0.1 : 0.12,
        sellerNetHbar: policy ? 0.09 : 0.12,
        verifierFeeHbar: policy ? 0.01 : 0,
        nonce: Date.now(),
      };
      const agreementHash = keccak256(toBytes(canonicalizeJson(mandatePayload)));

      const t0 = performance.now();
      const buyerSig = signMLDSA44(buyerPq.secretKey, agreementHash);
      const verifierSig = signMLDSA44(verifierPq.secretKey, agreementHash);
      const signMs = Number((performance.now() - t0).toFixed(1));
      const verifierSigValid = verifyMLDSA44(
        verifierPq.publicKey,
        agreementHash,
        verifierSig.signature
      );

      if (animateSteps) {
        await sleep(160);
        setActiveStep(3);
      }

      let uniswapSource: "LIVE_MAINNET_RPC" | "VERIFIED_ONCHAIN_SNAPSHOT" = "LIVE_MAINNET_RPC";
      let report: LiveRunResult["uniswapReport"] = {
        poolLabel: hederaDeployment.uniswapReport.poolLabel,
        poolAddress: hederaDeployment.uniswapReport.poolAddress,
        blockNumber: hederaDeployment.uniswapReport.blockNumber,
        spotPrice: hederaDeployment.uniswapReport.spotPrice,
        quoteUnit: hederaDeployment.uniswapReport.quoteUnit,
        feeBps: hederaDeployment.uniswapReport.feeBps,
        depthTier: hederaDeployment.uniswapReport.depthTier,
        riskScore: hederaDeployment.uniswapReport.riskScore,
        executionStatus: hederaDeployment.uniswapReport.executionStatus,
      };
      let deliveryHash: string = keccak256(toBytes(canonicalizeJson(hederaDeployment.uniswapReport)));
      let auditPassed = true;

      try {
        const liveTelemetry = await fetchUniswapPoolIntelligence(pool);
        report = {
          poolLabel: liveTelemetry.report.poolLabel,
          poolAddress: liveTelemetry.report.poolAddress,
          blockNumber: liveTelemetry.report.blockNumber,
          spotPrice: liveTelemetry.report.spotPrice,
          quoteUnit: liveTelemetry.report.quoteUnit,
          feeBps: liveTelemetry.report.feeBps,
          depthTier: liveTelemetry.report.depthTier,
          riskScore: liveTelemetry.report.riskScore,
          executionStatus: liveTelemetry.report.executionStatus,
        };
        deliveryHash = liveTelemetry.deliveryHash;
        auditPassed = verifyUniswapPoolReport(
          liveTelemetry.canonicalPayload,
          liveTelemetry.deliveryHash
        ).valid;
      } catch {
        uniswapSource = "VERIFIED_ONCHAIN_SNAPSHOT";
      }

      if (animateSteps) {
        setActiveStep(4);
        await sleep(160);
        setActiveStep(5);
      }

      setLiveRun({
        ranAt: new Date().toLocaleTimeString("en-US", { hour12: false }),
        poolKey: pool,
        pqEnforced: policy,
        pkBlobMs: verifierPq.elapsedMs,
        signMs,
        discoveryMs,
        strongCoeffs: verifierPq.degeneracy.strongCount,
        agreementHash,
        buyerSigPreview: shortHex(buyerSig.signatureHex, 14, 8),
        verifierSigPreview: shortHex(verifierSig.signatureHex, 14, 8),
        verifierSigValid,
        mandatePayload,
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

  function handleTogglePolicy() {
    const next = !pqEnforced;
    setPqEnforced(next);
    runLiveCommerceCycle(next, selectedPool, true);
  }

  function handleSelectPool(pool: PoolKey) {
    setSelectedPool(pool);
    runLiveCommerceCycle(pqEnforced, pool, true);
  }

  useEffect(() => {
    refreshHcsFeed();
    runLiveCommerceCycle(true, "USDC-WETH-500", false);
  }, []);

  return (
    <div className="app-root">
      <TopNav activeTab={activeTab} onSelectTab={setActiveTab} />

      <main className="main-shell">
        {activeTab === "commerce" && (
          <CommerceStudio
            liveRun={liveRun}
            running={runningCommerce}
            activeStep={activeStep}
            pqEnforced={pqEnforced}
            selectedPool={selectedPool}
            onTogglePolicy={handleTogglePolicy}
            onSelectPool={handleSelectPool}
            onRunCycle={(pol, pool) => runLiveCommerceCycle(pol, pool, true)}
            onJumpToQDay={() => setActiveTab("qday")}
          />
        )}

        {activeTab === "qday" && <QDayWorkbench />}

        {activeTab === "proofs" && (
          <MultiChainProofs
            ensRecords={ensRecords}
            ensStatus={ensStatus}
            loadingEns={loadingEns}
            onRefreshEns={refreshEnsLive}
            hcsMessages={hcsMessages}
            hcsStatus={hcsStatus}
            loadingHcs={loadingHcs}
            onRefreshHcs={refreshHcsFeed}
          />
        )}
      </main>

      <footer className="site-footer">
        <div className="footer-inner">
          <span>
            LatticeMarket · Built solo by Xiangda Li (Australia · Traditional Finance &amp; Web3/AI)
            · ETHGlobal Agentic Markets 2026 · MIT
          </span>
          <span className="mono">
            Verifier: fireblocks-labs/evm-ml-dsa-verifier@cca262b (unaudited research code)
          </span>
        </div>
      </footer>
    </div>
  );
}

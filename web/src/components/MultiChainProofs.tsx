import React, { useState } from "react";
import baseDeployment from "@deployments/base-sepolia.json";
import hederaDeployment from "@deployments/hedera-testnet.json";
import hederaHcs from "@deployments/hedera-hcs.json";
import sepoliaEns from "@deployments/sepolia-ens.json";
import { ArrowUpRightIcon, ChevronIcon } from "./Icons";
import { CopyButton } from "./CopyButton";
import { shortHex, type LiveEnsResolution, type LiveHcsMessage } from "../lib/liveClients";

interface MultiChainProofsProps {
  ensRecords: LiveEnsResolution[];
  ensStatus: string;
  loadingEns: boolean;
  onRefreshEns: () => void;
  hcsMessages: LiveHcsMessage[];
  hcsStatus: string;
  loadingHcs: boolean;
  onRefreshHcs: () => void;
}

export function MultiChainProofs({
  ensRecords,
  ensStatus,
  loadingEns,
  onRefreshEns,
  hcsMessages,
  hcsStatus,
  loadingHcs,
  onRefreshHcs,
}: MultiChainProofsProps) {
  const [expandedSeq, setExpandedSeq] = useState<number | null>(3);

  const deployedRows = [
    {
      label: "Hedera HSCS Escrow (296)",
      id: hederaDeployment.contracts.PQCommerceEscrow,
      display: shortHex(hederaDeployment.contracts.PQCommerceEscrow, 8, 6),
      explorerLabel: "HashScan",
      href: `https://hashscan.io/testnet/contract/${hederaDeployment.contracts.PQCommerceEscrow}`,
    },
    {
      label: "Hedera MLDSA44Verifier (296)",
      id: hederaDeployment.contracts.MLDSA44Verifier,
      display: shortHex(hederaDeployment.contracts.MLDSA44Verifier, 8, 6),
      explorerLabel: "HashScan",
      href: `https://hashscan.io/testnet/contract/${hederaDeployment.contracts.MLDSA44Verifier}`,
    },
    {
      label: "Hedera HCS Topic (296)",
      id: hederaHcs.topicId,
      display: hederaHcs.topicId,
      explorerLabel: "HashScan",
      href: hederaHcs.hashscanTopicUrl,
    },
    {
      label: "Sepolia ENSv2 Resolver (11155111)",
      id: sepoliaEns.contracts.latticeResolver,
      display: shortHex(sepoliaEns.contracts.latticeResolver, 8, 6),
      explorerLabel: "Etherscan",
      href: `https://sepolia.etherscan.io/address/${sepoliaEns.contracts.latticeResolver}`,
    },
    {
      label: "Base Sepolia Parity Escrow (84532)",
      id: baseDeployment.contracts.PQCommerceEscrow,
      display: shortHex(baseDeployment.contracts.PQCommerceEscrow, 8, 6),
      explorerLabel: "BaseScan",
      href: `${baseDeployment.explorer}/address/${baseDeployment.contracts.PQCommerceEscrow}`,
    },
  ];

  return (
    <div className="page-section">
      {/* 3-Network Architectural Hairline Summary Strip */}
      <section className="network-strip" aria-label="Live deployed testnets">
        <div className="network-cell">
          <div className="network-title">Hedera Testnet (296) · Primary HSCS + HCS</div>
          <div className="network-sub">
            Topic {hederaHcs.topicId} · 3 Funded Agent Accounts
          </div>
        </div>
        <div className="network-cell">
          <div className="network-title">Ethereum Sepolia (11155111) · Native ENSv2</div>
          <div className="network-sub">{sepoliaEns.domain} · UserRegistry + 4 Subnames</div>
        </div>
        <div className="network-cell">
          <div className="network-title">Base Sepolia (84532) · Hot Standby</div>
          <div className="network-sub">Deterministic Address Parity · Live PQ Proof</div>
        </div>
      </section>

      {/* Top Wide Panel: Live Sepolia ENSv2 Agent Fleet */}
      <section className="proof-panel">
        <div className="proof-panel-head">
          <div>
            <h2 className="proof-panel-title">Live Sepolia ENSv2 Agent Fleet</h2>
            <div className="proof-panel-sub">{ensStatus}</div>
          </div>
          <button
            type="button"
            className="btn-outline"
            onClick={onRefreshEns}
            disabled={loadingEns}
          >
            {loadingEns ? "Resolving ENSv2…" : "Query Sepolia ENSv2 Live"}
          </button>
        </div>

        <div className="table-scroll">
          <table className="fleet-table">
            <tbody>
              {[...ensRecords]
                .sort((a, b) =>
                  a.pqMode === b.pqMode ? 0 : a.pqMode === "PQ_ENFORCED" ? -1 : 1
                )
                .map((rec) => {
                const isPq = rec.pqMode === "PQ_ENFORCED";
                const etherscanHref =
                  rec.sepoliaTxUrl ||
                  `https://sepolia.etherscan.io/address/${sepoliaEns.contracts.latticeResolver}`;
                return (
                  <tr key={rec.name}>
                    <td className="fleet-name mono">{rec.name}</td>
                    <td className="fleet-badge-cell">
                      <span className={`pill ${isPq ? "pill-obsidian" : "pill-terracotta"}`}>
                        {rec.pqMode}
                      </span>
                    </td>
                    <td className="fleet-hedera mono muted">
                      {rec.hederaAccount ? (
                        <a
                          href={`https://hashscan.io/testnet/account/${rec.hederaAccount}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-link"
                        >
                          <span>{rec.hederaAccount}</span>
                          <ArrowUpRightIcon size={12} />
                        </a>
                      ) : (
                        <span>No Hedera Account</span>
                      )}
                    </td>
                    <td className="fleet-addr mono">
                      <span className="addr-copy-wrap">
                        <span>{shortHex(rec.address, 6, 4)}</span>
                        <CopyButton value={rec.address} label={`Copy ${rec.name} address`} />
                      </span>
                    </td>
                    <td className="fleet-link">
                      <a
                        href={etherscanHref}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-link"
                      >
                        <span>Etherscan</span>
                        <ArrowUpRightIcon size={12} />
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom 2-Column Split: Hedera HCS Feed + Deployed Contracts & TCB */}
      <section className="proofs-bottom-grid">
        {/* Left: Hedera HCS Consensus Feed Accordion */}
        <div className="proof-panel">
          <div className="proof-panel-head proof-head-nowrap">
            <div className="proof-head-title-wrap">
              <h2 className="proof-panel-title proof-panel-title-sm">
                Hedera HCS Feed · Topic {hederaHcs.topicId}
              </h2>
              <div className="proof-panel-sub">{hcsStatus}</div>
            </div>
            <button
              type="button"
              className="btn-compact"
              onClick={onRefreshHcs}
              disabled={loadingHcs}
            >
              {loadingHcs ? "Refreshing…" : "Refresh Mirror Node"}
            </button>
          </div>

          <div className="hcs-list">
            {hcsMessages.length === 0 ? (
              <div className="hcs-empty">
                Fetching live consensus sequence from Hedera Testnet Mirror Node…
              </div>
            ) : (
              hcsMessages.map((msg) => {
                const isOpen = expandedSeq === msg.sequenceNumber;
                return (
                  <div key={msg.sequenceNumber} className={`hcs-row ${isOpen ? "is-open" : ""}`}>
                    <button
                      type="button"
                      className="hcs-trigger"
                      onClick={() => setExpandedSeq(isOpen ? null : msg.sequenceNumber)}
                      aria-expanded={isOpen}
                    >
                      <span className="hcs-trigger-left">
                        <ChevronIcon open={isOpen} size={13} />
                        <span className="hcs-seq mono">#{msg.sequenceNumber}</span>
                        <span className="hcs-type mono">{msg.eventType}</span>
                      </span>
                      <span className="hcs-time mono">{msg.formattedUtc}</span>
                    </button>

                    {isOpen && (
                      <div className="hcs-payload-wrap">
                        <div className="hcs-payload-bar">
                          <span className="mono muted">
                            Consensus: {msg.consensusTimestamp}
                          </span>
                          <CopyButton
                            value={JSON.stringify(msg.payload, null, 2)}
                            label="Copy HCS JSON"
                          />
                        </div>
                        <pre className="json-pre">{JSON.stringify(msg.payload, null, 2)}</pre>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Deployed Contracts & Honest Classical TCB */}
        <div className="proofs-right-col">
          <div className="proof-panel">
            <div className="proof-panel-head">
              <h2 className="proof-panel-title">Deployed Contracts &amp; Honest Classical TCB</h2>
              <a
                href={hederaHcs.hashscanTopicUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-compact inline-link"
              >
                <span>HashScan</span>
                <ArrowUpRightIcon size={12} />
              </a>
            </div>

            <div className="contract-list">
              {deployedRows.map((row) => (
                <div key={row.label} className="contract-row">
                  <span className="contract-label">{row.label}</span>
                  <span className="contract-right">
                    <span className="addr-copy-wrap mono">
                      <span>{row.display}</span>
                      <CopyButton value={row.id} label={`Copy ${row.label}`} />
                    </span>
                    <a
                      href={row.href}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-link contract-explorer"
                    >
                      <span>{row.explorerLabel}</span>
                      <ArrowUpRightIcon size={12} />
                    </a>
                  </span>
                </div>
              ))}
            </div>
          </div>

          <aside className="tcb-card" aria-label="Classical Trusted Computing Base disclosure">
            <div className="tcb-title">Classical TCB Boundaries</div>
            <p className="tcb-body">
              Remaining classical trust assumptions: outer EVM gas-payer relayer (
              <code>tx.origin</code>), L1/L2 validator consensus signatures, Sepolia ENSv2
              administrative writes, and RPC TLS 1.3 transport. Compromising a gas relayer can never
              forge inner ML-DSA-44 settlement attestations or redirect escrowed payouts.
            </p>
          </aside>
        </div>
      </section>
    </div>
  );
}

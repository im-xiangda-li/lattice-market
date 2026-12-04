import React from "react";
import { ArrowUpRightIcon, LatticeMark } from "./Icons";

export type TabId = "commerce" | "qday" | "proofs";

interface TopNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
}

const TABS: { id: TabId; label: string }[] = [
  { id: "commerce", label: "Commerce Studio" },
  { id: "qday", label: "Q-Day Attack Lab" },
  { id: "proofs", label: "Multi-Chain Proofs" },
];

export function TopNav({ activeTab, onSelectTab }: TopNavProps) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <button
          type="button"
          className="brand-btn"
          onClick={() => onSelectTab("commerce")}
          aria-label="LatticeMarket home"
        >
          <LatticeMark size={19} />
          <span className="brand-wordmark">LatticeMarket</span>
        </button>

        <nav className="topnav" aria-label="Primary console views">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`topnav-tab ${activeTab === tab.id ? "active" : ""}`}
              onClick={() => onSelectTab(tab.id)}
              aria-current={activeTab === tab.id ? "page" : undefined}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <a
          className="topbar-link"
          href="https://github.com/im-xiangda-li/lattice-market"
          target="_blank"
          rel="noreferrer"
        >
          <span>GitHub</span>
          <ArrowUpRightIcon size={13} />
        </a>
      </div>
    </header>
  );
}

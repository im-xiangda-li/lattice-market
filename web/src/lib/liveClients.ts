import {
  createPublicClient,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  parseAbi,
  toHex,
} from "viem";
import { sepolia } from "viem/chains";
import { namehash, normalize, packetToBytes } from "viem/ens";

const SEPOLIA_RPC = "https://ethereum-sepolia-rpc.publicnode.com";
const HEDERA_MIRROR = "https://testnet.mirrornode.hedera.com";

const ENSV2_RESOLVER_ABI = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes)",
]);

const ENSIP10_READ_ABI = parseAbi([
  "function text(bytes32 node, string key) view returns (string)",
  "function addr(bytes32 node) view returns (address)",
]);

export interface LiveEnsResolution {
  name: string;
  address: string;
  role: string;
  service: string;
  pqMode: string;
  priceHbar: string;
  pkBlob: string;
  pkCodeHash: string;
  hederaAccount: string;
  hederaPkBlob: string;
  hcsTopic: string;
  sepoliaTxUrl?: string;
}

/**
 * Resolves live ENSv2 Sepolia agent subname records directly from the browser
 * against the deployed PermissionedResolver proxy via ENSIP-10 resolve().
 */
export async function resolveLiveENSv2Fleet(
  resolverAddress: `0x${string}`,
  names: string[],
  txUrlMap?: Record<string, string>
): Promise<LiveEnsResolution[]> {
  const client = createPublicClient({
    chain: sepolia,
    transport: http(SEPOLIA_RPC, { timeout: 15_000, retryCount: 1 }),
  });

  async function readText(fqdn: string, key: string): Promise<string> {
    const node = namehash(normalize(fqdn));
    const dnsBytes = toHex(packetToBytes(normalize(fqdn)));
    const data = encodeFunctionData({
      abi: ENSIP10_READ_ABI,
      functionName: "text",
      args: [node, key],
    });
    const raw = await client.readContract({
      address: resolverAddress,
      abi: ENSV2_RESOLVER_ABI,
      functionName: "resolve",
      args: [dnsBytes, data],
    });
    return decodeFunctionResult({
      abi: ENSIP10_READ_ABI,
      functionName: "text",
      data: raw,
    });
  }

  async function readAddr(fqdn: string): Promise<string> {
    const node = namehash(normalize(fqdn));
    const dnsBytes = toHex(packetToBytes(normalize(fqdn)));
    const data = encodeFunctionData({
      abi: ENSIP10_READ_ABI,
      functionName: "addr",
      args: [node],
    });
    const raw = await client.readContract({
      address: resolverAddress,
      abi: ENSV2_RESOLVER_ABI,
      functionName: "resolve",
      args: [dnsBytes, data],
    });
    return decodeFunctionResult({
      abi: ENSIP10_READ_ABI,
      functionName: "addr",
      data: raw,
    });
  }

  return Promise.all(
    names.map(async (name) => {
      const [
        address,
        role,
        service,
        pqMode,
        priceHbar,
        pkBlob,
        pkCodeHash,
        hederaAccount,
        hederaPkBlob,
        hcsTopic,
      ] = await Promise.all([
        readAddr(name),
        readText(name, "agent.role"),
        readText(name, "agent.service"),
        readText(name, "agent.pqMode"),
        readText(name, "agent.priceHbar"),
        readText(name, "agent.pkBlob").catch(() => ""),
        readText(name, "agent.pkCodeHash").catch(() => ""),
        readText(name, "agent.hederaAccount").catch(() => ""),
        readText(name, "agent.hederaPkBlob").catch(() => ""),
        readText(name, "agent.hcsTopic").catch(() => ""),
      ]);
      return {
        name,
        address,
        role,
        service,
        pqMode,
        priceHbar,
        pkBlob,
        pkCodeHash,
        hederaAccount,
        hederaPkBlob,
        hcsTopic,
        sepoliaTxUrl: txUrlMap?.[name],
      };
    })
  );
}

export interface LiveHcsMessage {
  sequenceNumber: number;
  consensusTimestamp: string;
  formattedUtc: string;
  runningHash: string;
  eventType: string;
  payload: Record<string, unknown>;
}

function formatConsensusUtc(ts: string): string {
  const sec = Number(ts.split(".")[0]);
  if (!Number.isFinite(sec) || sec <= 0) return ts;
  const d = new Date(sec * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss} UTC`;
}

/**
 * Fetches live Hedera Consensus Service (HCS) topic messages directly from the
 * public Hedera Testnet Mirror Node REST API.
 */
export async function fetchLiveHederaHcsMessages(topicId: string): Promise<LiveHcsMessage[]> {
  const res = await fetch(
    `${HEDERA_MIRROR}/api/v1/topics/${encodeURIComponent(topicId)}/messages?limit=20&order=asc`
  );
  if (!res.ok) {
    throw new Error(`Mirror Node returned HTTP ${res.status}`);
  }
  const data = await res.json();
  return (data.messages || []).map((m: Record<string, unknown>) => {
    const bin = atob(String(m.message || ""));
    const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
    const rawStr = new TextDecoder("utf-8").decode(bytes);
    let parsed: Record<string, unknown> = { raw: rawStr };
    try {
      parsed = JSON.parse(rawStr);
    } catch {
      // preserve raw wrapper
    }
    const consensusTimestamp = String(m.consensus_timestamp || "");
    return {
      sequenceNumber: Number(m.sequence_number),
      consensusTimestamp,
      formattedUtc: formatConsensusUtc(consensusTimestamp),
      runningHash: String(m.running_hash || ""),
      eventType: String(parsed.eventType || parsed.type || "AUDIT_EVENT"),
      payload: parsed,
    };
  });
}

export function shortHex(val: string | undefined, head = 8, tail = 6): string {
  if (!val) return "—";
  if (val.length <= head + tail + 3) return val;
  return `${val.slice(0, head)}…${val.slice(-tail)}`;
}

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  createPublicClient,
  createWalletClient,
  decodeFunctionResult,
  encodeFunctionData,
  formatEther,
  http,
  parseAbi,
  toHex,
  zeroAddress,
  zeroHash,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { namehash, normalize, packetToBytes } from "viem/ens";
import { REPO_ROOT } from "./deploy-evm-stack.mjs";

const RPC_URL = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
const DOMAIN_LABEL = process.env.ENS_DOMAIN_LABEL || "latticemarket2026";
const FULL_DOMAIN = `${DOMAIN_LABEL}.eth`;

// Official ENSv2 Sepolia Deployment Contracts (verified on Sepolia 2026)
const ENSV2 = {
  ROOT_REGISTRY: "0x2553c09be6447beffdb86fa622ad41fb8f77a91e",
  ETH_REGISTRY: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
  ETH_REGISTRAR: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3",
  VERIFIABLE_FACTORY: "0xda70306c98e97ece36f997a21368e53298572991",
  USER_REGISTRY_IMPL: "0x9BD8a88719068D09ecee662f36C0E3856708366a",
  PERMISSIONED_RESOLVER_IMPL: "0x115eb53F0c60696633855F90b138178Fb40b2b2C",
  PAYMENT_TOKEN_USDC: "0x240b0316Df57887DBBE58b586508b19e633a14aa",
};

// Full admin role bitmaps for ENSv2 UserRegistry & PermissionedResolver
const USER_REGISTRY_ADMIN_ROLES =
  0x1000000000000000000000101111111110000000000000000000001001111111n;
const RESOLVER_ADMIN_ROLES =
  0x1000000000000000000000001111111110000000000000000000000011111111n;

const DURATION_SECONDS = 31536000n; // 1 year

const ERC20_ABI = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function mint(address to, uint256 amount)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);

const FACTORY_ABI = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address proxy)",
  "function predictProxyAddress(address deployer, uint256 salt) view returns (address proxy)",
  "function verifyContract(address proxy) view returns (address implementation)",
]);

const USER_REGISTRY_ABI = [
  {
    type: "function",
    name: "initialize",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "grants",
        type: "tuple[]",
        components: [
          { name: "account", type: "address" },
          { name: "roleBitmap", type: "uint256" },
        ],
      },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "register",
    stateMutability: "nonpayable",
    inputs: [
      { name: "label", type: "string" },
      { name: "owner", type: "address" },
      { name: "registry", type: "address" },
      { name: "resolver", type: "address" },
      { name: "roleBitmap", type: "uint256" },
      { name: "expiry", type: "uint64" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "getResolver",
    stateMutability: "view",
    inputs: [{ name: "label", type: "string" }],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "findOwner",
    stateMutability: "view",
    inputs: [{ name: "label", type: "string" }],
    outputs: [{ name: "", type: "address" }],
  },
  {
    type: "function",
    name: "findExpiry",
    stateMutability: "view",
    inputs: [{ name: "label", type: "string" }],
    outputs: [{ name: "", type: "uint64" }],
  },
  {
    type: "function",
    name: "getSubregistry",
    stateMutability: "view",
    inputs: [{ name: "label", type: "string" }],
    outputs: [{ name: "", type: "address" }],
  },
];

const RESOLVER_ABI = [
  {
    type: "function",
    name: "initialize",
    stateMutability: "nonpayable",
    inputs: [
      {
        name: "grants",
        type: "tuple[]",
        components: [
          { name: "account", type: "address" },
          { name: "roleBitmap", type: "uint256" },
        ],
      },
      { name: "calls", type: "bytes[]" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "setAddress",
    stateMutability: "nonpayable",
    inputs: [
      { name: "name", type: "bytes" },
      { name: "coinType", type: "uint256" },
      { name: "addressBytes", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "setText",
    stateMutability: "nonpayable",
    inputs: [
      { name: "name", type: "bytes" },
      { name: "key", type: "string" },
      { name: "value", type: "string" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "multicall",
    stateMutability: "nonpayable",
    inputs: [{ name: "calls", type: "bytes[]" }],
    outputs: [{ name: "results", type: "bytes[]" }],
  },
  {
    type: "function",
    name: "resolve",
    stateMutability: "view",
    inputs: [
      { name: "name", type: "bytes" },
      { name: "data", type: "bytes" },
    ],
    outputs: [{ name: "", type: "bytes" }],
  },
];

const ENSIP10_READ_ABI = parseAbi([
  "function text(bytes32 node, string key) view returns (string)",
  "function addr(bytes32 node) view returns (address)",
]);

const ETH_REGISTRAR_ABI = parseAbi([
  "function isAvailable(string label) view returns (bool)",
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
  "function commitmentAt(bytes32 commitment) view returns (uint64)",
  "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)",
  "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256 tokenId)",
]);

function loadDeployerPrivateKey() {
  if (process.env.DEPLOYER_PRIVATE_KEY) return process.env.DEPLOYER_PRIVATE_KEY.trim();
  const envFile = process.env.DEPLOYER_ENV_FILE;
  if (!envFile) throw new Error("Set DEPLOYER_PRIVATE_KEY or DEPLOYER_ENV_FILE");
  const lines = readFileSync(envFile, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(/^(?:TESTNET_DEPLOYER_PRIVATE_KEY|DEPLOYER_PRIVATE_KEY)=(.+)$/);
    if (m) return m[1].trim();
  }
  throw new Error("Private key not found in DEPLOYER_ENV_FILE");
}

function randomUint256() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return BigInt(`0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`);
}

function randomSecret32() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function dnsHex(name) {
  return toHex(packetToBytes(normalize(name)));
}

async function resolveTextViaENSv2(publicClient, resolverAddr, fqdn, key) {
  const node = namehash(normalize(fqdn));
  const calldata = encodeFunctionData({
    abi: ENSIP10_READ_ABI,
    functionName: "text",
    args: [node, key],
  });
  const raw = await publicClient.readContract({
    address: resolverAddr,
    abi: RESOLVER_ABI,
    functionName: "resolve",
    args: [dnsHex(fqdn), calldata],
  });
  return decodeFunctionResult({ abi: ENSIP10_READ_ABI, functionName: "text", data: raw });
}

async function resolveAddrViaENSv2(publicClient, resolverAddr, fqdn) {
  const node = namehash(normalize(fqdn));
  const calldata = encodeFunctionData({
    abi: ENSIP10_READ_ABI,
    functionName: "addr",
    args: [node],
  });
  const raw = await publicClient.readContract({
    address: resolverAddr,
    abi: RESOLVER_ABI,
    functionName: "resolve",
    args: [dnsHex(fqdn), calldata],
  });
  return decodeFunctionResult({ abi: ENSIP10_READ_ABI, functionName: "addr", data: raw });
}

async function main() {
  const pk = loadDeployerPrivateKey();
  const account = privateKeyToAccount(pk);
  const transport = http(RPC_URL, { timeout: 60_000, retryCount: 3 });
  const publicClient = createPublicClient({ chain: sepolia, transport });
  const walletClient = createWalletClient({ account, chain: sepolia, transport });

  const startBal = await publicClient.getBalance({ address: account.address });
  console.log(`[ensv2-sepolia] Deployer ${account.address} | Balance: ${formatEther(startBal)} ETH`);

  const baseProof = existsSync(path.join(REPO_ROOT, "deployments/base-sepolia.json"))
    ? JSON.parse(readFileSync(path.join(REPO_ROOT, "deployments/base-sepolia.json"), "utf8"))
    : null;
  const hederaHcs = existsSync(path.join(REPO_ROOT, "deployments/hedera-hcs.json"))
    ? JSON.parse(readFileSync(path.join(REPO_ROOT, "deployments/hedera-hcs.json"), "utf8"))
    : null;
  const hederaEvm = existsSync(path.join(REPO_ROOT, "deployments/hedera-testnet.json"))
    ? JSON.parse(readFileSync(path.join(REPO_ROOT, "deployments/hedera-testnet.json"), "utf8"))
    : null;

  const subAgents = [
    {
      label: "buyer",
      addr: baseProof?.agents?.buyer?.address || account.address,
      records: {
        description:
          "LatticeMarket Autonomous Buyer Agent — enforces PQEnforcedPolicy and signs AP2 ML-DSA-44 mandates",
        "agent.role": "BUYER",
        "agent.service": "AUTONOMOUS_DEFI_TREASURY_BUYER",
        "agent.pqMode": "PQ_ENFORCED",
        "agent.priceHbar": "0",
        "agent.escrowBaseSepolia": baseProof?.contracts?.PQCommerceEscrow || "",
        "agent.escrowHedera": hederaEvm?.contracts?.PQCommerceEscrow || "READY_FOR_HEDERA_TOPUP",
        "agent.hcsTopic": hederaHcs?.topicId || "",
        url: "https://im-xiangda-li.github.io/lattice-market/",
      },
    },
    {
      label: "seller-pq",
      addr: baseProof?.agents?.sellerPq?.address || account.address,
      records: {
        description:
          "LatticeMarket PQ Seller Agent A — delivers live Uniswap v3 pool risk intelligence under FIPS 204 ML-DSA-44",
        "agent.role": "SELLER",
        "agent.service": "UNISWAP_V3_POOL_RISK_INTELLIGENCE",
        "agent.pqMode": "PQ_ENFORCED",
        "agent.priceHbar": "0.15",
        "agent.pkBlob": baseProof?.pkBlobs?.sellerPq?.address || "",
        "agent.pkCodeHash": baseProof?.pkBlobs?.sellerPq?.codeHash || "",
        "agent.escrowBaseSepolia": baseProof?.contracts?.PQCommerceEscrow || "",
        "agent.hcsTopic": hederaHcs?.topicId || "",
        url: "https://im-xiangda-li.github.io/lattice-market/",
      },
    },
    {
      label: "seller-legacy",
      addr: "0x000000000000000000000000000000000000dEaD",
      records: {
        description:
          "Legacy ECDSA Seller Agent B — undercuts price (0.12 HBAR) but lacks PQ enforcement; autonomously rejected by Buyer PQEnforcedPolicy",
        "agent.role": "SELLER",
        "agent.service": "UNISWAP_V3_POOL_RISK_INTELLIGENCE",
        "agent.pqMode": "LEGACY_ECDSA",
        "agent.priceHbar": "0.12",
        "agent.pkBlob": "NONE",
        "agent.pkCodeHash": "NONE",
        "agent.hcsTopic": hederaHcs?.topicId || "",
      },
    },
    {
      label: "verifier",
      addr: baseProof?.agents?.verifier?.address || account.address,
      records: {
        description:
          "LatticeMarket PQ Verifier Agent — audits Uniswap deliverable determinism and releases escrow via on-chain ML-DSA-44 verification",
        "agent.role": "VERIFIER",
        "agent.service": "PQ_DELIVERY_AUDITOR",
        "agent.pqMode": "PQ_ENFORCED",
        "agent.priceHbar": "0.01",
        "agent.pkBlob": baseProof?.pkBlobs?.verifierPq?.address || "",
        "agent.pkCodeHash": baseProof?.pkBlobs?.verifierPq?.codeHash || "",
        "agent.escrowBaseSepolia": baseProof?.contracts?.PQCommerceEscrow || "",
        "agent.hcsTopic": hederaHcs?.topicId || "",
        url: "https://im-xiangda-li.github.io/lattice-market/",
      },
    },
  ];

  // Build atomic resolver initialization calls for root domain + all 4 agent subnames
  const resolverCalls = [
    encodeFunctionData({
      abi: RESOLVER_ABI,
      functionName: "setAddress",
      args: [dnsHex(FULL_DOMAIN), 60n, baseProof?.contracts?.PQCommerceEscrow || account.address],
    }),
    encodeFunctionData({
      abi: RESOLVER_ABI,
      functionName: "setText",
      args: [
        dnsHex(FULL_DOMAIN),
        "description",
        "LatticeMarket: Post-Quantum Verifiable Agent-to-Agent Commerce Protocol (NIST FIPS 204 ML-DSA-44)",
      ],
    }),
    encodeFunctionData({
      abi: RESOLVER_ABI,
      functionName: "setText",
      args: [dnsHex(FULL_DOMAIN), "url", "https://im-xiangda-li.github.io/lattice-market/"],
    }),
    encodeFunctionData({
      abi: RESOLVER_ABI,
      functionName: "setText",
      args: [dnsHex(FULL_DOMAIN), "com.github", "im-xiangda-li/lattice-market"],
    }),
    encodeFunctionData({
      abi: RESOLVER_ABI,
      functionName: "setText",
      args: [dnsHex(FULL_DOMAIN), "agent.hcsTopic", hederaHcs?.topicId || ""],
    }),
  ];

  for (const sub of subAgents) {
    const fqdn = `${sub.label}.${FULL_DOMAIN}`;
    const encoded = dnsHex(fqdn);
    resolverCalls.push(
      encodeFunctionData({
        abi: RESOLVER_ABI,
        functionName: "setAddress",
        args: [encoded, 60n, sub.addr],
      })
    );
    for (const [k, v] of Object.entries(sub.records)) {
      resolverCalls.push(
        encodeFunctionData({
          abi: RESOLVER_ABI,
          functionName: "setText",
          args: [encoded, k, v],
        })
      );
    }
  }

  // 1. Deploy dedicated ENSv2 UserRegistry + PermissionedResolver via VerifiableFactory
  console.log("[ensv2-sepolia] 1/5 Deploying dedicated ENSv2 UserRegistry & PermissionedResolver via VerifiableFactory...");
  const subSalt = randomUint256();
  const resSalt = randomUint256();

  const subregistryAddr = await publicClient.readContract({
    address: ENSV2.VERIFIABLE_FACTORY,
    abi: FACTORY_ABI,
    functionName: "predictProxyAddress",
    args: [account.address, subSalt],
  });
  const resolverAddr = await publicClient.readContract({
    address: ENSV2.VERIFIABLE_FACTORY,
    abi: FACTORY_ABI,
    functionName: "predictProxyAddress",
    args: [account.address, resSalt],
  });

  const subInit = encodeFunctionData({
    abi: USER_REGISTRY_ABI,
    functionName: "initialize",
    args: [[{ account: account.address, roleBitmap: USER_REGISTRY_ADMIN_ROLES }]],
  });
  const deploySubTx = await walletClient.writeContract({
    address: ENSV2.VERIFIABLE_FACTORY,
    abi: FACTORY_ABI,
    functionName: "deployProxy",
    args: [ENSV2.USER_REGISTRY_IMPL, subSalt, subInit],
  });
  await publicClient.waitForTransactionReceipt({ hash: deploySubTx });
  console.log(`  UserRegistry proxy deployed: ${subregistryAddr} (${deploySubTx})`);

  const resInit = encodeFunctionData({
    abi: RESOLVER_ABI,
    functionName: "initialize",
    args: [[{ account: account.address, roleBitmap: RESOLVER_ADMIN_ROLES }], resolverCalls],
  });
  const deployResTx = await walletClient.writeContract({
    address: ENSV2.VERIFIABLE_FACTORY,
    abi: FACTORY_ABI,
    functionName: "deployProxy",
    args: [ENSV2.PERMISSIONED_RESOLVER_IMPL, resSalt, resInit],
  });
  await publicClient.waitForTransactionReceipt({ hash: deployResTx });
  console.log(`  PermissionedResolver proxy deployed with all records: ${resolverAddr} (${deployResTx})`);

  // 2. Mint Sepolia test USDC & approve ENSv2 ETHRegistrar
  const [basePrice, premiumPrice] = await publicClient.readContract({
    address: ENSV2.ETH_REGISTRAR,
    abi: ETH_REGISTRAR_ABI,
    functionName: "getRegisterPrice",
    args: [DOMAIN_LABEL, DURATION_SECONDS, ENSV2.PAYMENT_TOKEN_USDC],
  });
  const neededUsdc = ((basePrice + premiumPrice) * 110n) / 100n;
  console.log(`[ensv2-sepolia] 2/5 Minting & approving ${neededUsdc} units of Sepolia ENSv2 Mock USDC...`);
  const mintTx = await walletClient.writeContract({
    address: ENSV2.PAYMENT_TOKEN_USDC,
    abi: ERC20_ABI,
    functionName: "mint",
    args: [account.address, neededUsdc],
  });
  await publicClient.waitForTransactionReceipt({ hash: mintTx });

  const approveTx = await walletClient.writeContract({
    address: ENSV2.PAYMENT_TOKEN_USDC,
    abi: ERC20_ABI,
    functionName: "approve",
    args: [ENSV2.ETH_REGISTRAR, neededUsdc],
  });
  await publicClient.waitForTransactionReceipt({ hash: approveTx });

  // 3. Commit-reveal register latticemarket2026.eth on live ENSv2 ETHRegistrar
  const secret = randomSecret32();
  const minAge = await publicClient.readContract({
    address: ENSV2.ETH_REGISTRAR,
    abi: ETH_REGISTRAR_ABI,
    functionName: "MIN_COMMITMENT_AGE",
  });
  const commitment = await publicClient.readContract({
    address: ENSV2.ETH_REGISTRAR,
    abi: ETH_REGISTRAR_ABI,
    functionName: "makeCommitment",
    args: [DOMAIN_LABEL, account.address, secret, subregistryAddr, resolverAddr, DURATION_SECONDS, zeroHash],
  });

  console.log(`[ensv2-sepolia] 3/5 Submitting ENSv2 commit() for ${FULL_DOMAIN}...`);
  const commitTx = await walletClient.writeContract({
    address: ENSV2.ETH_REGISTRAR,
    abi: ETH_REGISTRAR_ABI,
    functionName: "commit",
    args: [commitment],
  });
  await publicClient.waitForTransactionReceipt({ hash: commitTx });
  const commitTs = await publicClient.readContract({
    address: ENSV2.ETH_REGISTRAR,
    abi: ETH_REGISTRAR_ABI,
    functionName: "commitmentAt",
    args: [commitment],
  });
  console.log(`  Commit confirmed (${commitTx}, blockTs=${commitTs}). Polling chain clock until age >= ${minAge}s...`);

  while (true) {
    const blk = await publicClient.getBlock();
    if (blk.timestamp >= commitTs + minAge + 2n) break;
    await new Promise((r) => setTimeout(r, 6000));
  }

  console.log(`[ensv2-sepolia] 4/5 Submitting ENSv2 register() for ${FULL_DOMAIN}...`);
  const registerTx = await walletClient.writeContract({
    address: ENSV2.ETH_REGISTRAR,
    abi: ETH_REGISTRAR_ABI,
    functionName: "register",
    args: [
      DOMAIN_LABEL,
      account.address,
      secret,
      subregistryAddr,
      resolverAddr,
      DURATION_SECONDS,
      ENSV2.PAYMENT_TOKEN_USDC,
      zeroHash,
    ],
  });
  const regRcpt = await publicClient.waitForTransactionReceipt({ hash: registerTx });
  if (regRcpt.status !== "success") throw new Error("ENSv2 register() reverted");
  console.log(`  LIVE ENSv2 REGISTERED: ${FULL_DOMAIN} (tx=${registerTx})`);

  // 5. Register all 4 subnames in our dedicated ENSv2 UserRegistry & verify live resolution!
  const parentExpiry = await publicClient.readContract({
    address: ENSV2.ETH_REGISTRY,
    abi: USER_REGISTRY_ABI,
    functionName: "findExpiry",
    args: [DOMAIN_LABEL],
  });

  console.log(`[ensv2-sepolia] 5/5 Registering 4 agent subnames in UserRegistry & verifying live resolution...`);
  const provisioned = [];
  for (const sub of subAgents) {
    const fqdn = `${sub.label}.${FULL_DOMAIN}`;
    const subTx = await walletClient.writeContract({
      address: subregistryAddr,
      abi: USER_REGISTRY_ABI,
      functionName: "register",
      args: [sub.label, sub.addr, zeroAddress, resolverAddr, 0n, parentExpiry],
    });
    await publicClient.waitForTransactionReceipt({ hash: subTx });

    // Live on-chain verification via ETHRegistry -> subregistry -> resolver.resolve()
    const resolvedSubRes = await publicClient.readContract({
      address: subregistryAddr,
      abi: USER_REGISTRY_ABI,
      functionName: "getResolver",
      args: [sub.label],
    });
    const resolvedAddr = await resolveAddrViaENSv2(publicClient, resolvedSubRes, fqdn);
    const resolvedPqMode = await resolveTextViaENSv2(publicClient, resolvedSubRes, fqdn, "agent.pqMode");
    const resolvedHcs = await resolveTextViaENSv2(publicClient, resolvedSubRes, fqdn, "agent.hcsTopic");

    console.log(
      `  LIVE ENSv2 RESOLVED: ${fqdn} -> addr=${resolvedAddr} | agent.pqMode=${resolvedPqMode} | agent.hcsTopic=${resolvedHcs}`
    );

    provisioned.push({
      name: fqdn,
      label: sub.label,
      node: namehash(normalize(fqdn)),
      resolvedAddress: resolvedAddr,
      resolver: resolvedSubRes,
      subnameTxHash: subTx,
      sepoliaEtherscanTx: `https://sepolia.etherscan.io/tx/${subTx}`,
      records: sub.records,
    });
  }

  const endBal = await publicClient.getBalance({ address: account.address });
  const output = {
    network: "Ethereum Sepolia (ENSv2)",
    chainId: 11155111,
    domain: FULL_DOMAIN,
    parentNode: namehash(normalize(FULL_DOMAIN)),
    contracts: {
      ...ENSV2,
      latticeSubregistry: subregistryAddr,
      latticeResolver: resolverAddr,
    },
    owner: account.address,
    deploySubregistryTxHash: deploySubTx,
    deployResolverTxHash: deployResTx,
    commitTxHash: commitTx,
    registerTxHash: registerTx,
    sepoliaEtherscanRegisterTx: `https://sepolia.etherscan.io/tx/${registerTx}`,
    totalEthSpent: formatEther(startBal - endBal),
    remainingBalanceEth: formatEther(endBal),
    subnames: provisioned,
    registeredAt: new Date().toISOString(),
  };

  mkdirSync(path.join(REPO_ROOT, "deployments"), { recursive: true });
  writeFileSync(path.join(REPO_ROOT, "deployments/sepolia-ens.json"), JSON.stringify(output, null, 2));
  console.log(`[ensv2-sepolia] Saved verified live ENSv2 Sepolia proof to deployments/sepolia-ens.json!`);
}

main().catch((err) => {
  console.error("[ensv2-sepolia] ERROR:", err);
  process.exit(1);
});

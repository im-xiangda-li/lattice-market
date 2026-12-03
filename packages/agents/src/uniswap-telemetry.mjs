import { createPublicClient, http, keccak256, parseAbi, toBytes } from "viem";
import { mainnet } from "viem/chains";

/**
 * Canonical Uniswap v3 Pool ABI subset required for deterministic,
 * API-key-free on-chain pool risk & liquidity intelligence.
 */
export const UNISWAP_V3_POOL_ABI = parseAbi([
  "function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)",
  "function liquidity() view returns (uint128)",
  "function fee() view returns (uint24)",
  "function tickSpacing() view returns (int24)",
  "function token0() view returns (address)",
  "function token1() view returns (address)",
]);

/**
 * Curated canonical Uniswap v3 pools used by Seller Agent A to produce
 * verifiable DeFi Pool Risk & Liquidity Intelligence Reports.
 */
export const UNISWAP_V3_POOLS = {
  "USDC-WETH-500": {
    label: "Uniswap v3 USDC / WETH (0.05%)",
    chainId: 1,
    address: "0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640",
    token0: { symbol: "USDC", decimals: 6 },
    token1: { symbol: "WETH", decimals: 18 },
    invertQuote: true, // quote USDC per 1 WETH
    quoteUnit: "USDC / WETH",
  },
  "WBTC-WETH-3000": {
    label: "Uniswap v3 WBTC / WETH (0.30%)",
    chainId: 1,
    address: "0xCBCdF9626bC03E24f779434178A73a0B4bad62eD",
    token0: { symbol: "WBTC", decimals: 8 },
    token1: { symbol: "WETH", decimals: 18 },
    invertQuote: false, // quote WETH per 1 WBTC
    quoteUnit: "WETH / WBTC",
  },
};

const DEFAULT_MAINNET_RPCS = [
  "https://ethereum-rpc.publicnode.com",
  "https://eth.llamarpc.com",
  "https://1rpc.io/eth",
];

/**
 * Computes fixed-point spot price from Uniswap v3 Q64.96 sqrtPriceX96 using BigInt.
 * Returns a decimal string rounded to 4 fractional digits for deterministic hashing.
 */
export function computeSpotPriceFromSqrtPriceX96(
  sqrtPriceX96,
  decimals0,
  decimals1,
  invertQuote = false
) {
  const sqrtP = BigInt(sqrtPriceX96);
  if (sqrtP <= 0n) {
    throw new Error("Invalid non-positive sqrtPriceX96");
  }
  const Q192 = 1n << 192n;
  const SCALE = 10000n; // 4 decimal places
  const sq = sqrtP * sqrtP;

  let scaledPrice;
  if (!invertQuote) {
    // human token1 per token0 = (sq / 2^192) * 10^(decimals0 - decimals1)
    const exp = decimals0 - decimals1;
    if (exp >= 0) {
      scaledPrice = (sq * (10n ** BigInt(exp)) * SCALE) / Q192;
    } else {
      scaledPrice = (sq * SCALE) / (Q192 * (10n ** BigInt(-exp)));
    }
  } else {
    // human token0 per token1 = (2^192 / sq) * 10^(decimals1 - decimals0)
    const exp = decimals1 - decimals0;
    if (exp >= 0) {
      scaledPrice = (Q192 * (10n ** BigInt(exp)) * SCALE) / sq;
    } else {
      scaledPrice = (Q192 * SCALE) / (sq * (10n ** BigInt(-exp)));
    }
  }

  const whole = scaledPrice / SCALE;
  const frac = (scaledPrice % SCALE).toString().padStart(4, "0");
  return `${whole.toString()}.${frac}`;
}

/**
 * Deterministic canonical JSON serializer (sorted keys) so Buyer, Seller,
 * and Verifier agents compute the identical keccak256 deliveryHash.
 */
export function canonicalizeJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalizeJson(v)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(value[k])}`).join(",")}}`;
}

/**
 * Evaluates active liquidity depth & pool risk metrics from live Uniswap v3 state.
 */
export function scoreUniswapPoolRisk({ liquidity, fee, unlocked, observationCardinality }) {
  const liq = BigInt(liquidity);
  const feeBps = Number(fee) / 100;

  let depthTier = "THIN";
  let liquidityScore = 45;
  if (liq >= 10n ** 18n) {
    depthTier = "INSTITUTIONAL_DEEP";
    liquidityScore = 96;
  } else if (liq >= 10n ** 16n) {
    depthTier = "DEEP";
    liquidityScore = 88;
  } else if (liq >= 10n ** 14n) {
    depthTier = "MODERATE";
    liquidityScore = 72;
  }

  const oracleBonus = Number(observationCardinality) >= 100 ? 4 : Number(observationCardinality) >= 10 ? 2 : 0;
  const lockPenalty = unlocked ? 0 : 40;
  const riskScore = Math.max(0, Math.min(100, liquidityScore + oracleBonus - lockPenalty));

  const executionStatus =
    !unlocked
      ? "POOL_LOCKED_HOLD"
      : riskScore >= 85
      ? "LOW_SLIPPAGE_EXECUTION_READY"
      : riskScore >= 65
      ? "MODERATE_DEPTH_SPLIT_ORDERS"
      : "HIGH_SLIPPAGE_CAUTION";

  return {
    feeBps,
    depthTier,
    riskScore,
    executionStatus,
  };
}

/**
 * Queries live Uniswap v3 pool state via public Ethereum RPC and builds
 * a deterministic, verifiable DeFi Pool Risk & Liquidity Intelligence Report.
 */
export async function fetchUniswapPoolIntelligence(
  poolKey = "USDC-WETH-500",
  { rpcUrl = process.env.MAINNET_READONLY_RPC_URL } = {}
) {
  const poolMeta = UNISWAP_V3_POOLS[poolKey];
  if (!poolMeta) {
    throw new Error(`Unsupported Uniswap pool key: ${poolKey}`);
  }

  const rpcCandidates = rpcUrl ? [rpcUrl, ...DEFAULT_MAINNET_RPCS] : DEFAULT_MAINNET_RPCS;
  let lastError = null;

  for (const url of rpcCandidates) {
    try {
      const client = createPublicClient({
        chain: mainnet,
        transport: http(url, { timeout: 10_000, retryCount: 1 }),
      });

      const [blockNumber, slot0, liquidity, fee, tickSpacing, token0, token1] = await Promise.all([
        client.getBlockNumber(),
        client.readContract({
          address: poolMeta.address,
          abi: UNISWAP_V3_POOL_ABI,
          functionName: "slot0",
        }),
        client.readContract({
          address: poolMeta.address,
          abi: UNISWAP_V3_POOL_ABI,
          functionName: "liquidity",
        }),
        client.readContract({
          address: poolMeta.address,
          abi: UNISWAP_V3_POOL_ABI,
          functionName: "fee",
        }),
        client.readContract({
          address: poolMeta.address,
          abi: UNISWAP_V3_POOL_ABI,
          functionName: "tickSpacing",
        }),
        client.readContract({
          address: poolMeta.address,
          abi: UNISWAP_V3_POOL_ABI,
          functionName: "token0",
        }),
        client.readContract({
          address: poolMeta.address,
          abi: UNISWAP_V3_POOL_ABI,
          functionName: "token1",
        }),
      ]);

      const [sqrtPriceX96, tick, observationIndex, observationCardinality, , feeProtocol, unlocked] = slot0;

      const spotPrice = computeSpotPriceFromSqrtPriceX96(
        sqrtPriceX96,
        poolMeta.token0.decimals,
        poolMeta.token1.decimals,
        poolMeta.invertQuote
      );

      const risk = scoreUniswapPoolRisk({
        liquidity,
        fee,
        unlocked,
        observationCardinality,
      });

      const report = {
        schema: "latticemarket.uniswap-v3-risk-report.v1",
        source: "uniswap-v3-mainnet-rpc",
        rpcEndpoint: url,
        poolKey,
        poolLabel: poolMeta.label,
        poolAddress: poolMeta.address,
        chainId: poolMeta.chainId,
        blockNumber: blockNumber.toString(),
        token0Address: token0,
        token1Address: token1,
        token0Symbol: poolMeta.token0.symbol,
        token1Symbol: poolMeta.token1.symbol,
        sqrtPriceX96: sqrtPriceX96.toString(),
        tick: Number(tick),
        tickSpacing: Number(tickSpacing),
        activeLiquidityRaw: liquidity.toString(),
        feeRaw: Number(fee),
        feeBps: risk.feeBps,
        feeProtocol: Number(feeProtocol),
        observationIndex: Number(observationIndex),
        observationCardinality: Number(observationCardinality),
        unlocked: Boolean(unlocked),
        spotPrice,
        quoteUnit: poolMeta.quoteUnit,
        depthTier: risk.depthTier,
        riskScore: risk.riskScore,
        executionStatus: risk.executionStatus,
      };

      const canonicalPayload = canonicalizeJson(report);
      const deliveryHash = keccak256(toBytes(canonicalPayload));

      return {
        report,
        canonicalPayload,
        deliveryHash,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(`Failed to fetch live Uniswap v3 pool state across all RPC endpoints: ${lastError?.message}`);
}

/**
 * Verifier Agent deterministic audit function: recomputes spot price, risk tier,
 * and canonical keccak256 commitment from raw report bytes before PQ attestation.
 */
export function verifyUniswapPoolReport(canonicalPayload, expectedDeliveryHash) {
  const actualHash = keccak256(toBytes(canonicalPayload));
  if (actualHash.toLowerCase() !== expectedDeliveryHash.toLowerCase()) {
    return {
      valid: false,
      reason: `Delivery hash mismatch: expected ${expectedDeliveryHash}, got ${actualHash}`,
    };
  }

  const parsed = JSON.parse(canonicalPayload);
  if (parsed.schema !== "latticemarket.uniswap-v3-risk-report.v1") {
    return { valid: false, reason: `Unexpected report schema: ${parsed.schema}` };
  }
  if (!parsed.poolAddress || !parsed.sqrtPriceX96 || !parsed.activeLiquidityRaw || !parsed.blockNumber) {
    return { valid: false, reason: "Missing mandatory Uniswap v3 telemetry fields" };
  }

  const poolMeta = UNISWAP_V3_POOLS[parsed.poolKey];
  if (!poolMeta) {
    return { valid: false, reason: `Unknown poolKey: ${parsed.poolKey}` };
  }

  const recomputedSpot = computeSpotPriceFromSqrtPriceX96(
    parsed.sqrtPriceX96,
    poolMeta.token0.decimals,
    poolMeta.token1.decimals,
    poolMeta.invertQuote
  );
  if (recomputedSpot !== parsed.spotPrice) {
    return {
      valid: false,
      reason: `Spot price arithmetic tampering detected: claimed ${parsed.spotPrice}, recomputed ${recomputedSpot}`,
    };
  }

  const recomputedRisk = scoreUniswapPoolRisk({
    liquidity: parsed.activeLiquidityRaw,
    fee: parsed.feeRaw,
    unlocked: parsed.unlocked,
    observationCardinality: parsed.observationCardinality,
  });
  if (recomputedRisk.riskScore !== parsed.riskScore || recomputedRisk.depthTier !== parsed.depthTier) {
    return {
      valid: false,
      reason: "Risk score or depth tier does not match deterministic Uniswap pool state",
    };
  }

  return {
    valid: true,
    deliveryHash: actualHash,
    poolLabel: parsed.poolLabel,
    blockNumber: parsed.blockNumber,
    spotPrice: parsed.spotPrice,
    quoteUnit: parsed.quoteUnit,
    riskScore: parsed.riskScore,
    executionStatus: parsed.executionStatus,
  };
}

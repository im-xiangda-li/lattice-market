/// <reference types="vite/client" />

declare module "@pq-crypto" {
  export const MLDSA44_PARAMS: {
    PK_SIZE: number;
    SIG_SIZE: number;
    BLOB_SIZE: number;
    MIN_NON_DEGENERATE_COEFFS: number;
  };
  export function generateAgentPQIdentity(seed32?: Uint8Array): {
    publicKey: Uint8Array;
    secretKey: Uint8Array;
    publicKeyHex: string;
    blob: Uint8Array;
    blobHex: string;
    trHex: string;
    pkTrHash: string;
    elapsedMs: number;
    degeneracy: {
      valid: boolean;
      strongCount: number;
      totalCoeffs: number;
      threshold: number;
    };
  };
  export function validateNonDegeneratePublicKey(pkBytes: Uint8Array): {
    valid: boolean;
    strongCount: number;
    totalCoeffs: number;
    threshold: number;
  };
  export function signMLDSA44(
    secretKey: Uint8Array,
    message: Uint8Array | string
  ): { signature: Uint8Array; signatureHex: string };
  export function verifyMLDSA44(
    publicKey: Uint8Array,
    message: Uint8Array | string,
    signature: Uint8Array | string
  ): boolean;
}

declare module "@uniswap-telemetry" {
  export function canonicalizeJson(value: unknown): string;
  export function fetchUniswapPoolIntelligence(
    poolKey?: string
  ): Promise<{
    report: {
      poolKey: string;
      poolLabel: string;
      poolAddress: string;
      blockNumber: string;
      sqrtPriceX96: string;
      tick: number;
      activeLiquidityRaw: string;
      feeBps: number;
      spotPrice: string;
      quoteUnit: string;
      depthTier: string;
      riskScore: number;
      executionStatus: string;
      rpcEndpoint: string;
    };
    canonicalPayload: string;
    deliveryHash: string;
  }>;
  export function verifyUniswapPoolReport(
    canonicalPayload: string,
    expectedDeliveryHash: string
  ): {
    valid: boolean;
    reason?: string;
    spotPrice?: string;
    riskScore?: number;
  };
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title IMLDSA44Verifier
/// @notice Minimal interface for FIPS 204 ML-DSA-44 on-chain verification
///         backed by fireblocks-labs/evm-ml-dsa-verifier (commit cca262b, UNAUDITED research code).
interface IMLDSA44Verifier {
    /// @notice Verifies a 2,420-byte FIPS 204 ML-DSA-44 signature (empty context)
    ///         against an expanded 20,545-byte public-key data contract (`pkBlob`).
    function verify(
        address pkBlob,
        bytes calldata message,
        bytes calldata signature
    ) external view returns (bool accepted);
}

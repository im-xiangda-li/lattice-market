// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IMLDSA44Verifier} from "../../src/interfaces/IMLDSA44Verifier.sol";

/// @title MockMLDSA44Verifier
/// @notice Deterministic test double for Foundry unit & invariant tests.
///         Real cryptographic verification against fireblocks-labs/evm-ml-dsa-verifier
///         (MLDSA44Verifier + f1600Helper) is executed in E2E Anvil and Hedera Testnet runs.
contract MockMLDSA44Verifier is IMLDSA44Verifier {
    uint256 public constant EXPECTED_SIG_LEN = 2420;
    uint256 public constant EXPECTED_BLOB_LEN = 20545;

    function buildValidSignature(address pkBlob, bytes memory message)
        external
        pure
        returns (bytes memory sig)
    {
        bytes32 tag = keccak256(abi.encodePacked("MOCK_MLDSA44_SIG", pkBlob, keccak256(message)));
        sig = new bytes(EXPECTED_SIG_LEN);
        assembly {
            mstore(add(sig, 32), tag)
        }
    }

    function verify(address pkBlob, bytes calldata message, bytes calldata signature)
        external
        view
        override
        returns (bool)
    {
        if (pkBlob.code.length != EXPECTED_BLOB_LEN) return false;
        if (signature.length != EXPECTED_SIG_LEN) return false;
        bytes32 expectedTag =
            keccak256(abi.encodePacked("MOCK_MLDSA44_SIG", pkBlob, keccak256(message)));
        bytes32 providedTag;
        assembly {
            providedTag := calldataload(signature.offset)
        }
        if (providedTag != expectedTag) return false;
        // Ensure zero-padded tail isn't tampered (catches arbitrary 1-byte signature mutation).
        for (uint256 i = 32; i < EXPECTED_SIG_LEN; i++) {
            if (signature[i] != 0) return false;
        }
        return true;
    }
}

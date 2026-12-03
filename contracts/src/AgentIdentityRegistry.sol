// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IMLDSA44Verifier} from "./interfaces/IMLDSA44Verifier.sol";

/// @title AgentIdentityRegistry
/// @notice ERC-8004-aligned autonomous agent registry with amortized NIST FIPS 204
///         ML-DSA-44 public-key bytecode pinning (`EXTCODEHASH`) and irreversible
///         classical-to-post-quantum authority cutover gated by live Proof-of-Possession.
contract AgentIdentityRegistry {
    enum AgentRole {
        BUYER,
        SELLER,
        VERIFIER
    }

    enum AuthMode {
        LEGACY_ECDSA,
        PQ_ENFORCED
    }

    struct AgentRecord {
        uint256 agentId;
        AgentRole role;
        AuthMode authMode;
        address classicalController;
        address payoutAddress;
        address pkBlob;
        bytes32 pkCodeHash;
        bytes32 pkTrHash;
        bytes32 serviceTypeHash;
        uint256 basePriceWei;
        uint64 registeredBlock;
        uint64 cutoverBlock;
        string ensName;
        bool active;
    }

    /// @notice Exact bytecode size of an EIP-3541-safe ML-DSA-44 expanded public key:
    ///         1-byte 0x00 prefix + 64-byte tr + 4,096-byte t1hat + 16,384-byte Ahat.
    uint256 public constant EXPECTED_PK_BLOB_SIZE = 20545;

    IMLDSA44Verifier public immutable verifier;
    uint256 public nextAgentId = 1;

    mapping(uint256 => AgentRecord) private _agents;
    mapping(bytes32 => bool) public usedPkTrHashes;

    event AgentRegistered(
        uint256 indexed agentId,
        AgentRole indexed role,
        address indexed classicalController,
        address payoutAddress,
        bytes32 serviceTypeHash,
        uint256 basePriceWei,
        string ensName
    );

    event AgentCutoverToPQ(
        uint256 indexed agentId,
        address indexed pkBlob,
        bytes32 pkCodeHash,
        bytes32 pkTrHash,
        uint64 cutoverBlock
    );

    error ZeroVerifierAddress();
    error ZeroPayoutAddress();
    error AgentNotFound(uint256 agentId);
    error UnauthorizedController(uint256 agentId, address caller);
    error AlreadyPQEnforced(uint256 agentId);
    error InvalidPkBlobLength(address pkBlob, uint256 actualLength);
    error ZeroPkTrHash();
    error DuplicatePkTrHash(bytes32 pkTrHash);
    error InvalidProofOfPossession(uint256 agentId);
    error PkBlobCodeHashMismatch(uint256 agentId, bytes32 expectedHash, bytes32 actualHash);

    constructor(address verifierAddress) {
        if (verifierAddress == address(0)) revert ZeroVerifierAddress();
        verifier = IMLDSA44Verifier(verifierAddress);
    }

    /// @notice Registers a new autonomous agent starting in `LEGACY_ECDSA` mode.
    function registerAgent(
        AgentRole role,
        address payoutAddress,
        bytes32 serviceTypeHash,
        uint256 basePriceWei,
        string calldata ensName
    ) external returns (uint256 agentId) {
        if (payoutAddress == address(0)) revert ZeroPayoutAddress();

        agentId = nextAgentId++;
        _agents[agentId] = AgentRecord({
            agentId: agentId,
            role: role,
            authMode: AuthMode.LEGACY_ECDSA,
            classicalController: msg.sender,
            payoutAddress: payoutAddress,
            pkBlob: address(0),
            pkCodeHash: bytes32(0),
            pkTrHash: bytes32(0),
            serviceTypeHash: serviceTypeHash,
            basePriceWei: basePriceWei,
            registeredBlock: uint64(block.number),
            cutoverBlock: 0,
            ensName: ensName,
            active: true
        });

        emit AgentRegistered(
            agentId,
            role,
            msg.sender,
            payoutAddress,
            serviceTypeHash,
            basePriceWei,
            ensName
        );
    }

    /// @notice Computes the domain-separated Proof-of-Possession digest signed by
    ///         the candidate ML-DSA-44 key during irreversible cutover.
    function computePopDigest(
        uint256 agentId,
        address controller,
        address pkBlob,
        bytes32 pkCodeHash,
        bytes32 pkTrHash
    ) public view returns (bytes32) {
        return keccak256(
            abi.encode(
                "LATTICEMARKET_POP_V1",
                block.chainid,
                address(this),
                agentId,
                controller,
                pkBlob,
                pkCodeHash,
                pkTrHash
            )
        );
    }

    /// @notice Irreversibly upgrades an agent from `LEGACY_ECDSA` to `PQ_ENFORCED`.
    ///         Requires exact 20,545-byte `pkBlob` bytecode, unique `pkTrHash`, and a
    ///         valid on-chain ML-DSA-44 Proof-of-Possession signature to prevent self-bricking.
    function cutoverToPQ(
        uint256 agentId,
        address pkBlob,
        bytes32 pkTrHash,
        bytes calldata popSignature
    ) external {
        AgentRecord storage rec = _agents[agentId];
        if (!rec.active) revert AgentNotFound(agentId);
        if (msg.sender != rec.classicalController) revert UnauthorizedController(agentId, msg.sender);
        if (rec.authMode == AuthMode.PQ_ENFORCED) revert AlreadyPQEnforced(agentId);
        if (pkBlob == address(0) || pkBlob.code.length != EXPECTED_PK_BLOB_SIZE) {
            revert InvalidPkBlobLength(pkBlob, pkBlob.code.length);
        }
        if (pkTrHash == bytes32(0)) revert ZeroPkTrHash();
        if (usedPkTrHashes[pkTrHash]) revert DuplicatePkTrHash(pkTrHash);

        bytes32 codeHash = pkBlob.codehash;
        bytes32 popDigest = computePopDigest(agentId, msg.sender, pkBlob, codeHash, pkTrHash);

        bool accepted = verifier.verify(pkBlob, abi.encodePacked(popDigest), popSignature);
        if (!accepted) revert InvalidProofOfPossession(agentId);

        usedPkTrHashes[pkTrHash] = true;
        rec.authMode = AuthMode.PQ_ENFORCED;
        rec.pkBlob = pkBlob;
        rec.pkCodeHash = codeHash;
        rec.pkTrHash = pkTrHash;
        rec.cutoverBlock = uint64(block.number);

        emit AgentCutoverToPQ(agentId, pkBlob, codeHash, pkTrHash, uint64(block.number));
    }

    /// @notice Returns the full AgentRecord struct for `agentId`.
    function getAgent(uint256 agentId) external view returns (AgentRecord memory rec) {
        rec = _agents[agentId];
        if (!rec.active) revert AgentNotFound(agentId);
    }

    /// @notice Returns whether an agent has irreversibly migrated to `PQ_ENFORCED`.
    function isPQEnforced(uint256 agentId) external view returns (bool) {
        AgentRecord storage rec = _agents[agentId];
        if (!rec.active) revert AgentNotFound(agentId);
        return rec.authMode == AuthMode.PQ_ENFORCED;
    }

    /// @notice Re-checks live `EXTCODEHASH` of a PQ-enforced agent's `pkBlob` against
    ///         the pinned digest recorded at cutover (SAFETY.md §3.2 defense against metamorphic code).
    function assertPkBlobIntegrity(uint256 agentId)
        external
        view
        returns (address pkBlob, bytes32 codeHash)
    {
        AgentRecord storage rec = _agents[agentId];
        if (!rec.active) revert AgentNotFound(agentId);
        pkBlob = rec.pkBlob;
        bytes32 actual = pkBlob.codehash;
        if (actual != rec.pkCodeHash) {
            revert PkBlobCodeHashMismatch(agentId, rec.pkCodeHash, actual);
        }
        return (pkBlob, actual);
    }
}

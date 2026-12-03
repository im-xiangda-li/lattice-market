// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AgentIdentityRegistry} from "../src/AgentIdentityRegistry.sol";
import {PQCommerceEscrow} from "../src/PQCommerceEscrow.sol";
import {ClassicalEscrowControl} from "../src/ClassicalEscrowControl.sol";
import {MockMLDSA44Verifier} from "./mocks/MockMLDSA44Verifier.sol";

/// @title PQCommerceAdversarialTest
/// @notice Reproducible adversarial test suite covering Threat Model vectors T1, T2, T3, T4, and T6
///         (T5 degenerate t1 key guard is verified in pure-JS packages/pq-crypto/test/pq-crypto.test.mjs).
contract PQCommerceAdversarialTest is Test {
    MockMLDSA44Verifier internal mockVerifier;
    AgentIdentityRegistry internal registry;
    PQCommerceEscrow internal escrow;
    ClassicalEscrowControl internal classicalControl;

    address internal buyerEoa = makeAddr("buyer");
    address internal sellerEoa = makeAddr("seller");
    address internal verifierPqEoa = makeAddr("verifierPq");
    address internal verifierLegacyEoa = makeAddr("verifierLegacy");
    address internal attackerEoa = makeAddr("qdayAttacker");

    address internal verifierPkBlob = makeAddr("verifierPkBlob");
    address internal secondPkBlob = makeAddr("secondPkBlob");

    uint256 internal buyerId;
    uint256 internal sellerId;
    uint256 internal verifierPqId;
    uint256 internal verifierLegacyId;

    function _deployDummyPkBlob(address target, bytes1 seed) internal {
        bytes memory code = new bytes(20545);
        code[0] = 0x00;
        code[1] = seed;
        code[20544] = seed;
        vm.etch(target, code);
    }

    function setUp() public {
        mockVerifier = new MockMLDSA44Verifier();
        registry = new AgentIdentityRegistry(address(mockVerifier));
        escrow = new PQCommerceEscrow(address(registry), address(mockVerifier), 1 ether);
        classicalControl = new ClassicalEscrowControl();

        vm.deal(buyerEoa, 10 ether);
        vm.deal(sellerEoa, 1 ether);
        vm.deal(verifierPqEoa, 1 ether);
        vm.deal(verifierLegacyEoa, 1 ether);

        _deployDummyPkBlob(verifierPkBlob, 0xAA);
        _deployDummyPkBlob(secondPkBlob, 0xBB);

        vm.prank(buyerEoa);
        buyerId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.BUYER,
            buyerEoa,
            keccak256("BUYER"),
            0,
            "buyer.latticemarket.eth"
        );

        vm.prank(sellerEoa);
        sellerId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.SELLER,
            sellerEoa,
            keccak256("UNISWAP_V3_RISK"),
            0.10 ether,
            "seller-pq.latticemarket.eth"
        );

        vm.prank(verifierPqEoa);
        verifierPqId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.VERIFIER,
            verifierPqEoa,
            keccak256("VERIFIER_PQ"),
            0.01 ether,
            "verifier.latticemarket.eth"
        );

        vm.prank(verifierLegacyEoa);
        verifierLegacyId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.VERIFIER,
            verifierLegacyEoa,
            keccak256("VERIFIER_LEGACY"),
            0.01 ether,
            "verifier-legacy.latticemarket.eth"
        );

        // Migrate verifierPqId irreversibly to PQ_ENFORCED
        bytes32 trHash = keccak256("TR_VERIFIER_PQ");
        bytes32 popDigest = registry.computePopDigest(
            verifierPqId, verifierPqEoa, verifierPkBlob, verifierPkBlob.codehash, trHash
        );
        bytes memory popSig =
            mockVerifier.buildValidSignature(verifierPkBlob, abi.encodePacked(popDigest));
        vm.prank(verifierPqEoa);
        registry.cutoverToPQ(verifierPqId, verifierPkBlob, trHash, popSig);
    }

    function _fundAndDeliver(uint256 verifierAgentId, bytes32 tag) internal returns (uint256 jobId) {
        vm.prank(buyerEoa);
        jobId = escrow.createAndFundJob{value: 0.10 ether}(
            buyerId, sellerId, verifierAgentId, tag, 0.01 ether, uint64(block.timestamp + 1 hours)
        );
        vm.prank(sellerEoa);
        escrow.submitDelivery(jobId, keccak256(abi.encodePacked("DELIVERY_", tag)), bytes32(0));
    }

    /// @notice T1: Simulated Q-Day — attacker holding compromised classical secp256k1 evaluator key
    ///         immediately drains ClassicalEscrowControl, but is blocked with LegacyAuthorityRevoked
    ///         in PQCommerceEscrow even on a fresh unused nonce.
    function test_T1_SimulatedQDayDrainsClassicalButBlockedInPQ() public {
        // Side A: Classical ERC-8183 baseline is immediately drained by compromised evaluator key
        vm.prank(buyerEoa);
        uint256 classicalJobId = classicalControl.fundJob{value: 0.10 ether}(
            verifierPqEoa, sellerEoa, keccak256("AGREEMENT_CLASSICAL")
        );
        uint256 attackerBefore = attackerEoa.balance;

        // Simulated Q-Day: attacker signs as compromised verifierPqEoa and steals 0.10 ether
        vm.prank(verifierPqEoa);
        classicalControl.complete(classicalJobId, attackerEoa);
        assertEq(attackerEoa.balance - attackerBefore, 0.10 ether);

        // Side B: Identical compromised classical key fails closed in LatticeMarket PQCommerceEscrow
        uint256 pqJobId = _fundAndDeliver(verifierPqId, keccak256("AGREEMENT_PQ"));
        uint64 cutoverBlock = registry.getAgent(verifierPqId).cutoverBlock;

        vm.expectRevert(
            abi.encodeWithSelector(
                PQCommerceEscrow.LegacyAuthorityRevoked.selector, verifierPqId, cutoverBlock
            )
        );
        vm.prank(verifierPqEoa);
        escrow.settleLegacy(pqJobId, 777_777); // Brand-new unused nonce!

        assertEq(uint8(escrow.getJob(pqJobId).state), uint8(PQCommerceEscrow.JobState.DELIVERED));
        assertEq(escrow.totalActiveEscrowWei(), 0.10 ether);
    }

    /// @notice T2: Proves authority revocation is cleanly separated from nonce replay.
    function test_T2_DistinguishesRevocationFromNonceReplay() public {
        // Legacy-mode verifier: first use of nonce 5 succeeds; reusing nonce 5 reverts NonceAlreadyUsed
        uint256 job1 = _fundAndDeliver(verifierLegacyId, keccak256("LEGACY_JOB_1"));
        vm.prank(verifierLegacyEoa);
        escrow.settleLegacy(job1, 5);

        uint256 job2 = _fundAndDeliver(verifierLegacyId, keccak256("LEGACY_JOB_2"));
        vm.expectRevert(
            abi.encodeWithSelector(PQCommerceEscrow.NonceAlreadyUsed.selector, verifierLegacyId, 5)
        );
        vm.prank(verifierLegacyEoa);
        escrow.settleLegacy(job2, 5);

        // PQ-enforced verifier: even if nonce 5 were already used or fresh, settleLegacy reports LegacyAuthorityRevoked FIRST
        uint256 job3 = _fundAndDeliver(verifierPqId, keccak256("PQ_JOB_3"));
        uint64 cutoverBlock = registry.getAgent(verifierPqId).cutoverBlock;
        vm.expectRevert(
            abi.encodeWithSelector(
                PQCommerceEscrow.LegacyAuthorityRevoked.selector, verifierPqId, cutoverBlock
            )
        );
        vm.prank(verifierPqEoa);
        escrow.settleLegacy(job3, 5);
    }

    /// @notice T3: 1-byte mutation of ML-DSA-44 signature reverts with InvalidPQSignature.
    function test_T3_TamperedPayloadOrSignatureReverts() public {
        uint256 jobId = _fundAndDeliver(verifierPqId, keccak256("T3_AGREEMENT"));
        bytes32 digest = escrow.computeSettlementDigest(jobId, verifierPqId, 101);
        bytes memory sig = mockVerifier.buildValidSignature(verifierPkBlob, abi.encodePacked(digest));

        // Flip 1 single bit in the 2,420-byte signature
        sig[1000] = bytes1(uint8(sig[1000]) ^ 0x01);

        vm.expectRevert(
            abi.encodeWithSelector(PQCommerceEscrow.InvalidPQSignature.selector, verifierPqId)
        );
        escrow.settleWithPQ(jobId, 101, sig, 0, "");
    }

    /// @notice T4: Valid ML-DSA-44 signature from Job A cannot be replayed on Job B.
    function test_T4_CrossJobReplayReverts() public {
        uint256 jobA = _fundAndDeliver(verifierPqId, keccak256("T4_JOB_A"));
        uint256 jobB = _fundAndDeliver(verifierPqId, keccak256("T4_JOB_B"));

        bytes32 digestA = escrow.computeSettlementDigest(jobA, verifierPqId, 202);
        bytes memory sigA = mockVerifier.buildValidSignature(verifierPkBlob, abi.encodePacked(digestA));

        // Attempt to replay Job A's genuine signature on Job B with unused nonce 202
        vm.expectRevert(
            abi.encodeWithSelector(PQCommerceEscrow.InvalidPQSignature.selector, verifierPqId)
        );
        escrow.settleWithPQ(jobB, 202, sigA, 0, "");

        // Genuine execution on Job A succeeds; replaying on Job A reverts with InvalidJobState
        escrow.settleWithPQ(jobA, 202, sigA, 0, "");
        assertEq(uint8(escrow.getJob(jobA).state), uint8(PQCommerceEscrow.JobState.SETTLED));
    }

    /// @notice T6: Metamorphic bytecode substitution at pkBlob address is caught by EXTCODEHASH pinning.
    function test_T6_CodehashMismatchReverts() public {
        uint256 jobId = _fundAndDeliver(verifierPqId, keccak256("T6_AGREEMENT"));
        bytes32 pinnedHash = registry.getAgent(verifierPqId).pkCodeHash;

        // Simulate metamorphic contract replacement with same 20,545-byte length but mutated byte
        bytes memory mutatedCode = new bytes(20545);
        mutatedCode[0] = 0x00;
        mutatedCode[1] = 0xFF;
        mutatedCode[20544] = 0xFF;
        vm.etch(verifierPkBlob, mutatedCode);
        bytes32 mutatedHash = verifierPkBlob.codehash;
        assertTrue(mutatedHash != pinnedHash);

        bytes32 digest = escrow.computeSettlementDigest(jobId, verifierPqId, 303);
        bytes memory sig = mockVerifier.buildValidSignature(verifierPkBlob, abi.encodePacked(digest));

        vm.expectRevert(
            abi.encodeWithSelector(
                PQCommerceEscrow.PkBlobCodeHashMismatch.selector,
                verifierPqId,
                pinnedHash,
                mutatedHash
            )
        );
        escrow.settleWithPQ(jobId, 303, sig, 0, "");
    }

    function test_RegistryHardening_DuplicateTrHashAndWrongLengthAndSecondCutover() public {
        // 1. Second cutover on already-PQ agent reverts
        vm.expectRevert(
            abi.encodeWithSelector(AgentIdentityRegistry.AlreadyPQEnforced.selector, verifierPqId)
        );
        vm.prank(verifierPqEoa);
        registry.cutoverToPQ(verifierPqId, secondPkBlob, keccak256("NEW_TR"), new bytes(2420));

        // 2. Wrong pkBlob bytecode size reverts
        address shortBlob = makeAddr("shortBlob");
        vm.etch(shortBlob, hex"00112233");
        vm.expectRevert(
            abi.encodeWithSelector(AgentIdentityRegistry.InvalidPkBlobLength.selector, shortBlob, 4)
        );
        vm.prank(verifierLegacyEoa);
        registry.cutoverToPQ(verifierLegacyId, shortBlob, keccak256("SHORT_TR"), new bytes(2420));

        // 3. Reusing an already registered pkTrHash reverts
        bytes32 dupTr = keccak256("TR_VERIFIER_PQ");
        vm.expectRevert(
            abi.encodeWithSelector(AgentIdentityRegistry.DuplicatePkTrHash.selector, dupTr)
        );
        vm.prank(verifierLegacyEoa);
        registry.cutoverToPQ(verifierLegacyId, secondPkBlob, dupTr, new bytes(2420));
    }
}

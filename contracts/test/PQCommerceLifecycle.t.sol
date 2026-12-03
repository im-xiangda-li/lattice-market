// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AgentIdentityRegistry} from "../src/AgentIdentityRegistry.sol";
import {PQCommerceEscrow} from "../src/PQCommerceEscrow.sol";
import {MockMLDSA44Verifier} from "./mocks/MockMLDSA44Verifier.sol";

contract PQCommerceLifecycleTest is Test {
    MockMLDSA44Verifier internal mockVerifier;
    AgentIdentityRegistry internal registry;
    PQCommerceEscrow internal escrow;

    address internal buyerEoa = makeAddr("buyer");
    address internal sellerPqEoa = makeAddr("sellerPq");
    address internal sellerLegacyEoa = makeAddr("sellerLegacy");
    address internal verifierEoa = makeAddr("verifier");
    address internal relayerEoa = makeAddr("relayer");

    address internal buyerPkBlob = makeAddr("buyerPkBlob");
    address internal sellerPqBlob = makeAddr("sellerPqBlob");
    address internal verifierPkBlob = makeAddr("verifierPkBlob");

    uint256 internal buyerId;
    uint256 internal sellerPqId;
    uint256 internal sellerLegacyId;
    uint256 internal verifierId;

    uint256 internal constant BILATERAL_THRESHOLD = 1 ether;

    function _deployDummyPkBlob(address target, bytes1 seed) internal {
        bytes memory code = new bytes(20545);
        code[0] = 0x00; // EIP-3541 safe prefix
        code[1] = seed;
        code[20544] = seed;
        vm.etch(target, code);
    }

    function setUp() public {
        mockVerifier = new MockMLDSA44Verifier();
        registry = new AgentIdentityRegistry(address(mockVerifier));
        escrow = new PQCommerceEscrow(address(registry), address(mockVerifier), BILATERAL_THRESHOLD);

        vm.deal(buyerEoa, 10 ether);
        vm.deal(sellerPqEoa, 1 ether);
        vm.deal(verifierEoa, 1 ether);
        vm.deal(relayerEoa, 1 ether);

        _deployDummyPkBlob(buyerPkBlob, 0x11);
        _deployDummyPkBlob(sellerPqBlob, 0x22);
        _deployDummyPkBlob(verifierPkBlob, 0x33);

        vm.prank(buyerEoa);
        buyerId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.BUYER,
            buyerEoa,
            keccak256("AUTONOMOUS_DEFI_TREASURY_BUYER"),
            0,
            "buyer.latticemarket.eth"
        );

        vm.prank(sellerPqEoa);
        sellerPqId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.SELLER,
            sellerPqEoa,
            keccak256("UNISWAP_V3_POOL_RISK_INTELLIGENCE"),
            0.15 ether,
            "seller-pq.latticemarket.eth"
        );

        vm.prank(sellerLegacyEoa);
        sellerLegacyId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.SELLER,
            sellerLegacyEoa,
            keccak256("UNISWAP_V3_POOL_RISK_INTELLIGENCE"),
            0.12 ether,
            "seller-legacy.latticemarket.eth"
        );

        vm.prank(verifierEoa);
        verifierId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.VERIFIER,
            verifierEoa,
            keccak256("PQ_DELIVERY_AUDITOR"),
            0.01 ether,
            "verifier.latticemarket.eth"
        );

        _cutover(buyerId, buyerEoa, buyerPkBlob, keccak256("TR_BUYER"));
        _cutover(sellerPqId, sellerPqEoa, sellerPqBlob, keccak256("TR_SELLER_PQ"));
        _cutover(verifierId, verifierEoa, verifierPkBlob, keccak256("TR_VERIFIER"));
    }

    function _cutover(uint256 agentId, address controller, address blob, bytes32 trHash) internal {
        bytes32 popDigest = registry.computePopDigest(agentId, controller, blob, blob.codehash, trHash);
        bytes memory sig = mockVerifier.buildValidSignature(blob, abi.encodePacked(popDigest));
        vm.prank(controller);
        registry.cutoverToPQ(agentId, blob, trHash, sig);
    }

    function test_EndToEndAmortizedPQCommerceAndRevenueCostLedger() public {
        bytes32 agreementHash = keccak256("AP2_MANDATE_NEGOTIATED_0_10_HBAR");
        bytes32 deliveryHash = keccak256("UNISWAP_V3_USDC_WETH_REPORT_V1");
        bytes32 hcsAuditDigest = keccak256("HCS_TOPIC_MSG_SEQ_1");
        uint64 deadline = uint64(block.timestamp + 1 hours);

        uint256 sellerBalBefore = sellerPqEoa.balance;
        uint256 verifierBalBefore = verifierEoa.balance;

        // 1. Buyer funds conditional escrow (0.10 ether gross; 0.01 ether verifier fee -> 0.09 ether seller net)
        vm.prank(buyerEoa);
        uint256 jobId = escrow.createAndFundJob{value: 0.10 ether}(
            buyerId, sellerPqId, verifierId, agreementHash, 0.01 ether, deadline
        );
        assertEq(escrow.totalActiveEscrowWei(), 0.10 ether);
        assertFalse(escrow.getJob(jobId).bilateralRequired);

        // 2. Seller submits deterministic Uniswap report commitment
        vm.prank(sellerPqEoa);
        escrow.submitDelivery(jobId, deliveryHash, hcsAuditDigest);
        assertEq(uint8(escrow.getJob(jobId).state), uint8(PQCommerceEscrow.JobState.DELIVERED));

        // 3. Verifier signs ML-DSA-44 settlement attestation; ANY untrusted relayer submits on-chain
        uint256 verifierNonce = 1;
        bytes32 vDigest = escrow.computeSettlementDigest(jobId, verifierId, verifierNonce);
        bytes memory vSig = mockVerifier.buildValidSignature(verifierPkBlob, abi.encodePacked(vDigest));

        vm.prank(relayerEoa);
        escrow.settleWithPQ(jobId, verifierNonce, vSig, 0, "");

        assertEq(uint8(escrow.getJob(jobId).state), uint8(PQCommerceEscrow.JobState.SETTLED));
        assertEq(escrow.totalActiveEscrowWei(), 0);
        assertEq(sellerPqEoa.balance - sellerBalBefore, 0.09 ether);
        assertEq(verifierEoa.balance - verifierBalBefore, 0.01 ether);

        // External counterparty revenue & cost ledger checks (Hedera AI & Agentic Payments Track)
        assertEq(escrow.agentTotalSpentWei(buyerId), 0.10 ether);
        assertEq(escrow.agentTotalEarnedWei(sellerPqId), 0.10 ether);
        assertEq(escrow.agentTotalSpentWei(sellerPqId), 0.01 ether);
        assertEq(escrow.agentTotalEarnedWei(verifierId), 0.01 ether);
    }

    function test_HighValueBilateral2of2RequiresBuyerAndVerifierPQSigs() public {
        uint64 deadline = uint64(block.timestamp + 1 hours);

        vm.prank(buyerEoa);
        uint256 jobId = escrow.createAndFundJob{value: 1.5 ether}(
            buyerId, sellerPqId, verifierId, keccak256("HIGH_VALUE_AGREEMENT"), 0.05 ether, deadline
        );
        assertTrue(escrow.getJob(jobId).bilateralRequired);

        vm.prank(sellerPqEoa);
        escrow.submitDelivery(jobId, keccak256("HIGH_VALUE_REPORT"), keccak256("HCS_2"));

        bytes32 vDigest = escrow.computeSettlementDigest(jobId, verifierId, 7);
        bytes memory vSig = mockVerifier.buildValidSignature(verifierPkBlob, abi.encodePacked(vDigest));

        // Omitting Buyer PQ signature must revert
        vm.expectRevert(
            abi.encodeWithSelector(
                PQCommerceEscrow.BilateralBuyerSignatureRequired.selector,
                jobId,
                1.5 ether,
                BILATERAL_THRESHOLD
            )
        );
        vm.prank(relayerEoa);
        escrow.settleWithPQ(jobId, 7, vSig, 0, "");

        // Providing both Verifier and Buyer PQ signatures succeeds
        bytes32 bDigest = escrow.computeSettlementDigest(jobId, buyerId, 42);
        bytes memory bSig = mockVerifier.buildValidSignature(buyerPkBlob, abi.encodePacked(bDigest));

        vm.prank(relayerEoa);
        escrow.settleWithPQ(jobId, 7, vSig, 42, bSig);
        assertEq(uint8(escrow.getJob(jobId).state), uint8(PQCommerceEscrow.JobState.SETTLED));
    }

    function test_PQEnforcedRejectionRefundsBuyer() public {
        uint64 deadline = uint64(block.timestamp + 1 hours);
        uint256 buyerBefore = buyerEoa.balance;

        vm.prank(buyerEoa);
        uint256 jobId = escrow.createAndFundJob{value: 0.2 ether}(
            buyerId, sellerPqId, verifierId, keccak256("AGREEMENT_REJECT"), 0.02 ether, deadline
        );
        vm.prank(sellerPqEoa);
        escrow.submitDelivery(jobId, keccak256("BAD_PAYLOAD"), bytes32(0));

        bytes32 reasonHash = keccak256("SPOT_PRICE_ARITHMETIC_MISMATCH");
        // Classical rejection without PQ sig must fail with LegacyAuthorityRevoked
        vm.expectRevert(
            abi.encodeWithSelector(
                PQCommerceEscrow.LegacyAuthorityRevoked.selector,
                verifierId,
                registry.getAgent(verifierId).cutoverBlock
            )
        );
        vm.prank(verifierEoa);
        escrow.rejectJob(jobId, reasonHash, 99, "");

        bytes32 rDigest = escrow.computeRejectionDigest(jobId, reasonHash, 99);
        bytes memory rSig = mockVerifier.buildValidSignature(verifierPkBlob, abi.encodePacked(rDigest));
        vm.prank(relayerEoa);
        escrow.rejectJob(jobId, reasonHash, 99, rSig);

        assertEq(uint8(escrow.getJob(jobId).state), uint8(PQCommerceEscrow.JobState.REJECTED));
        assertEq(buyerEoa.balance, buyerBefore);
        assertEq(escrow.totalActiveEscrowWei(), 0);
    }

    function test_ExpiredJobRefundsPermissionlessly() public {
        uint64 deadline = uint64(block.timestamp + 10 minutes);
        uint256 buyerBefore = buyerEoa.balance;

        vm.prank(buyerEoa);
        uint256 jobId = escrow.createAndFundJob{value: 0.25 ether}(
            buyerId, sellerPqId, verifierId, keccak256("EXPIRE_AGREEMENT"), 0.01 ether, deadline
        );

        vm.expectRevert(
            abi.encodeWithSelector(PQCommerceEscrow.JobNotExpiredError.selector, jobId, deadline)
        );
        escrow.claimExpiredRefund(jobId);

        vm.warp(deadline + 1);
        vm.prank(relayerEoa);
        escrow.claimExpiredRefund(jobId);

        assertEq(uint8(escrow.getJob(jobId).state), uint8(PQCommerceEscrow.JobState.EXPIRED));
        assertEq(buyerEoa.balance, buyerBefore);
        assertEq(escrow.totalActiveEscrowWei(), 0);
    }
}

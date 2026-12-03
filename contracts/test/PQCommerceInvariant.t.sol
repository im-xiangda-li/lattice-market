// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {AgentIdentityRegistry} from "../src/AgentIdentityRegistry.sol";
import {PQCommerceEscrow} from "../src/PQCommerceEscrow.sol";
import {MockMLDSA44Verifier} from "./mocks/MockMLDSA44Verifier.sol";

contract EscrowHandler is Test {
    MockMLDSA44Verifier public mockVerifier;
    AgentIdentityRegistry public registry;
    PQCommerceEscrow public escrow;

    address public buyerEoa = makeAddr("invBuyer");
    address public sellerEoa = makeAddr("invSeller");
    address public verifierEoa = makeAddr("invVerifier");
    address public verifierPkBlob = makeAddr("invVerifierPkBlob");

    uint256 public buyerId;
    uint256 public sellerId;
    uint256 public verifierId;

    bool public verifierCutoverExecuted;
    bytes32 public pinnedCodeHashAfterCutover;
    uint256 public legacyDrainsAfterCutover;
    uint256[] public createdJobs;
    uint256 public nonceCounter = 1;

    constructor(
        MockMLDSA44Verifier _mockVerifier,
        AgentIdentityRegistry _registry,
        PQCommerceEscrow _escrow
    ) {
        mockVerifier = _mockVerifier;
        registry = _registry;
        escrow = _escrow;

        vm.deal(buyerEoa, 1000 ether);
        bytes memory code = new bytes(20545);
        code[0] = 0x00;
        code[1] = 0x77;
        vm.etch(verifierPkBlob, code);

        vm.prank(buyerEoa);
        buyerId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.BUYER, buyerEoa, keccak256("B"), 0, "b.eth"
        );
        vm.prank(sellerEoa);
        sellerId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.SELLER, sellerEoa, keccak256("S"), 0.1 ether, "s.eth"
        );
        vm.prank(verifierEoa);
        verifierId = registry.registerAgent(
            AgentIdentityRegistry.AgentRole.VERIFIER, verifierEoa, keccak256("V"), 0.01 ether, "v.eth"
        );
    }

    function action_cutoverVerifier() external {
        if (verifierCutoverExecuted) return;
        bytes32 trHash = keccak256("INV_TR_VERIFIER");
        bytes32 pop = registry.computePopDigest(
            verifierId, verifierEoa, verifierPkBlob, verifierPkBlob.codehash, trHash
        );
        bytes memory sig = mockVerifier.buildValidSignature(verifierPkBlob, abi.encodePacked(pop));
        vm.prank(verifierEoa);
        registry.cutoverToPQ(verifierId, verifierPkBlob, trHash, sig);
        verifierCutoverExecuted = true;
        pinnedCodeHashAfterCutover = verifierPkBlob.codehash;
    }

    function action_fundJob(uint96 rawAmount) external {
        uint256 amount = bound(uint256(rawAmount), 0.02 ether, 0.5 ether);
        uint256 fee = amount / 10;
        vm.prank(buyerEoa);
        uint256 jobId = escrow.createAndFundJob{value: amount}(
            buyerId,
            sellerId,
            verifierId,
            keccak256(abi.encodePacked("AGREE", createdJobs.length)),
            fee,
            uint64(block.timestamp + 1 hours)
        );
        createdJobs.push(jobId);
    }

    function action_deliverJob(uint256 idxSeed) external {
        if (createdJobs.length == 0) return;
        uint256 jobId = createdJobs[idxSeed % createdJobs.length];
        if (escrow.getJob(jobId).state != PQCommerceEscrow.JobState.FUNDED) return;
        if (block.timestamp > escrow.getJob(jobId).deadline) return;
        vm.prank(sellerEoa);
        escrow.submitDelivery(jobId, keccak256(abi.encodePacked("DELIVER", jobId)), bytes32(0));
    }

    function action_settlePQ(uint256 idxSeed) external {
        if (!verifierCutoverExecuted || createdJobs.length == 0) return;
        uint256 jobId = createdJobs[idxSeed % createdJobs.length];
        PQCommerceEscrow.Job memory job = escrow.getJob(jobId);
        if (job.state != PQCommerceEscrow.JobState.DELIVERED || block.timestamp > job.deadline) {
            return;
        }
        uint256 n = nonceCounter++;
        bytes32 digest = escrow.computeSettlementDigest(jobId, verifierId, n);
        bytes memory sig = mockVerifier.buildValidSignature(verifierPkBlob, abi.encodePacked(digest));
        escrow.settleWithPQ(jobId, n, sig, 0, "");
    }

    function action_attemptLegacySettle(uint256 idxSeed) external {
        if (createdJobs.length == 0) return;
        uint256 jobId = createdJobs[idxSeed % createdJobs.length];
        PQCommerceEscrow.Job memory job = escrow.getJob(jobId);
        if (job.state != PQCommerceEscrow.JobState.DELIVERED || block.timestamp > job.deadline) {
            return;
        }
        uint256 n = nonceCounter++;
        vm.prank(verifierEoa);
        try escrow.settleLegacy(jobId, n) {
            if (verifierCutoverExecuted) {
                legacyDrainsAfterCutover++;
            }
        } catch {}
    }

    function action_expireAndRefund(uint256 idxSeed) external {
        if (createdJobs.length == 0) return;
        uint256 jobId = createdJobs[idxSeed % createdJobs.length];
        PQCommerceEscrow.Job memory job = escrow.getJob(jobId);
        if (
            job.state != PQCommerceEscrow.JobState.FUNDED
                && job.state != PQCommerceEscrow.JobState.DELIVERED
        ) {
            return;
        }
        vm.warp(job.deadline + 1);
        escrow.claimExpiredRefund(jobId);
    }
}

contract PQCommerceInvariantTest is Test {
    MockMLDSA44Verifier internal mockVerifier;
    AgentIdentityRegistry internal registry;
    PQCommerceEscrow internal escrow;
    EscrowHandler internal handler;

    function setUp() public {
        mockVerifier = new MockMLDSA44Verifier();
        registry = new AgentIdentityRegistry(address(mockVerifier));
        escrow = new PQCommerceEscrow(address(registry), address(mockVerifier), 1 ether);
        handler = new EscrowHandler(mockVerifier, registry, escrow);
        targetContract(address(handler));
    }

    /// @notice Escrow contract balance must always cover active locked escrow liabilities.
    function invariant_escrowSolvent() public view {
        assertGe(address(escrow).balance, escrow.totalActiveEscrowWei());
    }

    /// @notice Once an agent cuts over to PQ_ENFORCED, its mode and pinned pkCodeHash never revert.
    function invariant_authModeIrreversible() public view {
        if (handler.verifierCutoverExecuted()) {
            AgentIdentityRegistry.AgentRecord memory rec = registry.getAgent(handler.verifierId());
            assertEq(uint8(rec.authMode), uint8(AgentIdentityRegistry.AuthMode.PQ_ENFORCED));
            assertEq(rec.pkBlob, handler.verifierPkBlob());
            assertEq(rec.pkCodeHash, handler.pinnedCodeHashAfterCutover());
        }
    }

    /// @notice Zero classical ECDSA drains may ever succeed after PQ cutover.
    function invariant_noClassicalDrainAfterCutover() public view {
        assertEq(handler.legacyDrainsAfterCutover(), 0);
    }
}

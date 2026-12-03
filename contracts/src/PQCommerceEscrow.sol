// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {IMLDSA44Verifier} from "./interfaces/IMLDSA44Verifier.sol";
import {AgentIdentityRegistry} from "./AgentIdentityRegistry.sol";

/// @title PQCommerceEscrow
/// @notice ERC-8183-aligned conditional commerce escrow enforcing NIST FIPS 204
///         ML-DSA-44 verification at settlement, AP2 mandate hash binding, automatic
///         external-counterparty revenue/cost ledger splits, and explicit revocation forensics.
contract PQCommerceEscrow {
    enum JobState {
        NONE,
        FUNDED,
        DELIVERED,
        SETTLED,
        REJECTED,
        EXPIRED
    }

    struct Job {
        uint256 jobId;
        uint256 buyerAgentId;
        uint256 sellerAgentId;
        uint256 verifierAgentId;
        bytes32 agreementHash;
        bytes32 deliveryHash;
        bytes32 hcsAuditDigest;
        uint256 priceWei;
        uint256 verifierFeeWei;
        uint64 deadline;
        bool bilateralRequired;
        JobState state;
    }

    AgentIdentityRegistry public immutable registry;
    IMLDSA44Verifier public immutable verifier;
    uint256 public immutable bilateralThresholdWei;

    uint256 public nextJobId = 1;
    uint256 public totalActiveEscrowWei;

    mapping(uint256 => Job) private _jobs;
    mapping(uint256 => mapping(uint256 => bool)) public usedNonces;
    mapping(uint256 => uint256) public agentTotalEarnedWei;
    mapping(uint256 => uint256) public agentTotalSpentWei;

    event JobFunded(
        uint256 indexed jobId,
        uint256 indexed buyerAgentId,
        uint256 indexed sellerAgentId,
        uint256 verifierAgentId,
        bytes32 agreementHash,
        uint256 priceWei,
        uint256 verifierFeeWei,
        bool bilateralRequired,
        uint64 deadline
    );

    event DeliverySubmitted(
        uint256 indexed jobId,
        uint256 indexed sellerAgentId,
        bytes32 deliveryHash,
        bytes32 hcsAuditDigest
    );

    event JobSettledPQ(
        uint256 indexed jobId,
        uint256 indexed sellerAgentId,
        uint256 indexed verifierAgentId,
        uint256 sellerNetWei,
        uint256 verifierFeeWei,
        uint256 verifierNonce,
        bool bilateralVerified
    );

    event JobSettledLegacy(
        uint256 indexed jobId,
        uint256 indexed sellerAgentId,
        uint256 indexed verifierAgentId,
        uint256 sellerNetWei,
        uint256 verifierFeeWei,
        uint256 verifierNonce
    );

    event JobRejected(
        uint256 indexed jobId,
        uint256 indexed buyerAgentId,
        uint256 refundWei,
        bytes32 reasonHash
    );

    event JobExpiredRefunded(
        uint256 indexed jobId,
        uint256 indexed buyerAgentId,
        uint256 refundWei
    );

    /// @notice Auditable external revenue and cost ledger event indexed on HashScan / Mirror Node.
    event AgentLedgerEntry(
        uint256 indexed jobId,
        uint256 indexed counterpartyAgentId,
        uint256 indexed agentId,
        address payoutAddress,
        string entryType,
        uint256 amountWei,
        bool pqVerified
    );

    error ZeroAddressConfig();
    error InvalidRole(uint256 agentId);
    error SelfDealingNotPermitted(uint256 buyerAgentId, uint256 sellerAgentId);
    error UnauthorizedCaller(address caller);
    error InvalidEscrowFunding();
    error InvalidAgreementHash();
    error InvalidDeliveryHash();
    error InvalidDeadline(uint64 deadline);
    error InvalidJobState(uint256 jobId, JobState expected, JobState actual);
    error JobExpiredError(uint256 jobId, uint64 deadline);
    error JobNotExpiredError(uint256 jobId, uint64 deadline);
    error LegacyAuthorityRevoked(uint256 agentId, uint64 cutoverBlock);
    error NonceAlreadyUsed(uint256 agentId, uint256 nonce);
    error VerifierNotPQEnforced(uint256 verifierAgentId);
    error BuyerNotPQEnforced(uint256 buyerAgentId);
    error BilateralBuyerSignatureRequired(uint256 jobId, uint256 priceWei, uint256 thresholdWei);
    error InvalidPQSignature(uint256 agentId);
    error PkBlobCodeHashMismatch(uint256 agentId, bytes32 expectedHash, bytes32 actualHash);
    error TransferFailed(address recipient, uint256 amount);

    constructor(address registryAddress, address verifierAddress, uint256 bilateralThresholdWei_) {
        if (registryAddress == address(0) || verifierAddress == address(0)) {
            revert ZeroAddressConfig();
        }
        registry = AgentIdentityRegistry(registryAddress);
        verifier = IMLDSA44Verifier(verifierAddress);
        bilateralThresholdWei = bilateralThresholdWei_;
    }

    /// @notice Buyer creates and funds a conditional commerce escrow bound to an AP2 agreementHash.
    function createAndFundJob(
        uint256 buyerAgentId,
        uint256 sellerAgentId,
        uint256 verifierAgentId,
        bytes32 agreementHash,
        uint256 verifierFeeWei,
        uint64 deadline
    ) external payable returns (uint256 jobId) {
        if (msg.value == 0 || verifierFeeWei >= msg.value) revert InvalidEscrowFunding();
        if (agreementHash == bytes32(0)) revert InvalidAgreementHash();
        if (deadline <= uint64(block.timestamp)) revert InvalidDeadline(deadline);
        if (buyerAgentId == sellerAgentId) revert SelfDealingNotPermitted(buyerAgentId, sellerAgentId);

        AgentIdentityRegistry.AgentRecord memory buyer = registry.getAgent(buyerAgentId);
        AgentIdentityRegistry.AgentRecord memory seller = registry.getAgent(sellerAgentId);
        AgentIdentityRegistry.AgentRecord memory verifierRec = registry.getAgent(verifierAgentId);

        if (buyer.role != AgentIdentityRegistry.AgentRole.BUYER) revert InvalidRole(buyerAgentId);
        if (seller.role != AgentIdentityRegistry.AgentRole.SELLER) revert InvalidRole(sellerAgentId);
        if (verifierRec.role != AgentIdentityRegistry.AgentRole.VERIFIER) {
            revert InvalidRole(verifierAgentId);
        }
        if (msg.sender != buyer.classicalController) revert UnauthorizedCaller(msg.sender);

        bool bilateralRequired = msg.value >= bilateralThresholdWei;
        jobId = nextJobId++;

        _jobs[jobId] = Job({
            jobId: jobId,
            buyerAgentId: buyerAgentId,
            sellerAgentId: sellerAgentId,
            verifierAgentId: verifierAgentId,
            agreementHash: agreementHash,
            deliveryHash: bytes32(0),
            hcsAuditDigest: bytes32(0),
            priceWei: msg.value,
            verifierFeeWei: verifierFeeWei,
            deadline: deadline,
            bilateralRequired: bilateralRequired,
            state: JobState.FUNDED
        });

        totalActiveEscrowWei += msg.value;
        agentTotalSpentWei[buyerAgentId] += msg.value;

        emit JobFunded(
            jobId,
            buyerAgentId,
            sellerAgentId,
            verifierAgentId,
            agreementHash,
            msg.value,
            verifierFeeWei,
            bilateralRequired,
            deadline
        );

        emit AgentLedgerEntry(
            jobId,
            sellerAgentId,
            buyerAgentId,
            buyer.payoutAddress,
            "BUYER_ESCROW_FUND_SPEND",
            msg.value,
            buyer.authMode == AgentIdentityRegistry.AuthMode.PQ_ENFORCED
        );
    }

    /// @notice Seller commits the deterministic keccak256 digest of the delivered service
    ///         (e.g., live Uniswap v3 pool intelligence report) and optional HCS audit digest.
    function submitDelivery(
        uint256 jobId,
        bytes32 deliveryHash,
        bytes32 hcsAuditDigest
    ) external {
        Job storage job = _jobs[jobId];
        if (job.state != JobState.FUNDED) {
            revert InvalidJobState(jobId, JobState.FUNDED, job.state);
        }
        if (uint64(block.timestamp) > job.deadline) revert JobExpiredError(jobId, job.deadline);
        if (deliveryHash == bytes32(0)) revert InvalidDeliveryHash();

        AgentIdentityRegistry.AgentRecord memory seller = registry.getAgent(job.sellerAgentId);
        if (msg.sender != seller.classicalController) revert UnauthorizedCaller(msg.sender);

        job.deliveryHash = deliveryHash;
        job.hcsAuditDigest = hcsAuditDigest;
        job.state = JobState.DELIVERED;

        emit DeliverySubmitted(jobId, job.sellerAgentId, deliveryHash, hcsAuditDigest);
    }

    /// @notice Domain-separated settlement digest binding chainId, escrow address, jobId,
    ///         AP2 agreementHash, deliveryHash, seller & verifier payouts, amounts, signerAgentId, and nonce.
    function computeSettlementDigest(
        uint256 jobId,
        uint256 signerAgentId,
        uint256 nonce
    ) public view returns (bytes32) {
        Job storage job = _jobs[jobId];
        AgentIdentityRegistry.AgentRecord memory seller = registry.getAgent(job.sellerAgentId);
        AgentIdentityRegistry.AgentRecord memory verifierRec = registry.getAgent(job.verifierAgentId);
        bytes32 termsHash = keccak256(
            abi.encode(job.agreementHash, job.deliveryHash, job.priceWei, job.verifierFeeWei)
        );
        bytes32 partiesHash = keccak256(
            abi.encode(
                job.sellerAgentId,
                seller.payoutAddress,
                job.verifierAgentId,
                verifierRec.payoutAddress
            )
        );
        return keccak256(
            abi.encode(
                "LATTICEMARKET_SETTLE_V1",
                block.chainid,
                address(this),
                jobId,
                termsHash,
                partiesHash,
                signerAgentId,
                nonce
            )
        );
    }

    /// @notice Domain-separated rejection digest for PQ-enforced Verifier refund authorization.
    function computeRejectionDigest(
        uint256 jobId,
        bytes32 reasonHash,
        uint256 verifierNonce
    ) public view returns (bytes32) {
        Job storage job = _jobs[jobId];
        return keccak256(
            abi.encode(
                "LATTICEMARKET_REJECT_V1",
                block.chainid,
                address(this),
                jobId,
                job.agreementHash,
                reasonHash,
                job.verifierAgentId,
                verifierNonce
            )
        );
    }

    /// @notice Releases escrowed funds using real on-chain FIPS 204 ML-DSA-44 verification.
    ///         Any relayer may submit valid signatures; inner PQ signatures authorize payout.
    function settleWithPQ(
        uint256 jobId,
        uint256 verifierNonce,
        bytes calldata verifierPqSig,
        uint256 buyerNonce,
        bytes calldata buyerPqSig
    ) external {
        Job storage job = _jobs[jobId];
        if (job.state != JobState.DELIVERED) {
            revert InvalidJobState(jobId, JobState.DELIVERED, job.state);
        }
        if (uint64(block.timestamp) > job.deadline) revert JobExpiredError(jobId, job.deadline);

        _verifyAndConsumePQSettlementSig(jobId, job.verifierAgentId, verifierNonce, verifierPqSig, true);

        bool bilateralVerified = false;
        if (job.bilateralRequired) {
            if (buyerPqSig.length == 0) {
                revert BilateralBuyerSignatureRequired(jobId, job.priceWei, bilateralThresholdWei);
            }
            _verifyAndConsumePQSettlementSig(jobId, job.buyerAgentId, buyerNonce, buyerPqSig, false);
            bilateralVerified = true;
        }

        (uint256 sellerNetWei, uint256 feeWei) = _executeSettlementTransfers(job, true);

        emit JobSettledPQ(
            jobId,
            job.sellerAgentId,
            job.verifierAgentId,
            sellerNetWei,
            feeWei,
            verifierNonce,
            bilateralVerified
        );
    }

    function _verifyAndConsumePQSettlementSig(
        uint256 jobId,
        uint256 agentId,
        uint256 nonce,
        bytes calldata pqSig,
        bool isVerifier
    ) internal {
        AgentIdentityRegistry.AgentRecord memory rec = registry.getAgent(agentId);
        if (rec.authMode != AgentIdentityRegistry.AuthMode.PQ_ENFORCED) {
            if (isVerifier) revert VerifierNotPQEnforced(agentId);
            revert BuyerNotPQEnforced(agentId);
        }
        if (usedNonces[agentId][nonce]) revert NonceAlreadyUsed(agentId, nonce);
        _checkPkCodeHash(agentId, rec.pkBlob, rec.pkCodeHash);

        bytes32 digest = computeSettlementDigest(jobId, agentId, nonce);
        if (!verifier.verify(rec.pkBlob, abi.encodePacked(digest), pqSig)) {
            revert InvalidPQSignature(agentId);
        }
        usedNonces[agentId][nonce] = true;
    }

    /// @notice Classical ECDSA settlement path strictly permitted ONLY for agents still
    ///         in `LEGACY_ECDSA` mode. Explicitly checks `LegacyAuthorityRevoked` BEFORE
    ///         `NonceAlreadyUsed` to guarantee unambiguous post-cutover forensic attribution.
    function settleLegacy(uint256 jobId, uint256 verifierNonce) external {
        Job storage job = _jobs[jobId];
        if (job.state != JobState.DELIVERED) {
            revert InvalidJobState(jobId, JobState.DELIVERED, job.state);
        }
        if (uint64(block.timestamp) > job.deadline) revert JobExpiredError(jobId, job.deadline);

        AgentIdentityRegistry.AgentRecord memory verifierRec = registry.getAgent(job.verifierAgentId);
        if (msg.sender != verifierRec.classicalController) revert UnauthorizedCaller(msg.sender);

        // Forensic check ordering (T1 / T2): authority revocation MUST precede nonce replay.
        if (verifierRec.authMode == AgentIdentityRegistry.AuthMode.PQ_ENFORCED) {
            revert LegacyAuthorityRevoked(job.verifierAgentId, verifierRec.cutoverBlock);
        }
        if (usedNonces[job.verifierAgentId][verifierNonce]) {
            revert NonceAlreadyUsed(job.verifierAgentId, verifierNonce);
        }

        usedNonces[job.verifierAgentId][verifierNonce] = true;
        (uint256 sellerNetWei, uint256 feeWei) = _executeSettlementTransfers(job, false);

        emit JobSettledLegacy(
            jobId,
            job.sellerAgentId,
            job.verifierAgentId,
            sellerNetWei,
            feeWei,
            verifierNonce
        );
    }

    /// @notice Rejects a delivered job and refunds the Buyer. If the Verifier is `PQ_ENFORCED`,
    ///         a valid ML-DSA-44 rejection signature is required; classical key alone cannot reject.
    function rejectJob(
        uint256 jobId,
        bytes32 reasonHash,
        uint256 verifierNonce,
        bytes calldata verifierPqSig
    ) external {
        Job storage job = _jobs[jobId];
        if (job.state != JobState.DELIVERED) {
            revert InvalidJobState(jobId, JobState.DELIVERED, job.state);
        }

        AgentIdentityRegistry.AgentRecord memory verifierRec = registry.getAgent(job.verifierAgentId);
        if (verifierRec.authMode == AgentIdentityRegistry.AuthMode.PQ_ENFORCED) {
            if (verifierPqSig.length == 0) {
                revert LegacyAuthorityRevoked(job.verifierAgentId, verifierRec.cutoverBlock);
            }
            if (usedNonces[job.verifierAgentId][verifierNonce]) {
                revert NonceAlreadyUsed(job.verifierAgentId, verifierNonce);
            }
            _checkPkCodeHash(job.verifierAgentId, verifierRec.pkBlob, verifierRec.pkCodeHash);
            bytes32 rDigest = computeRejectionDigest(jobId, reasonHash, verifierNonce);
            if (!verifier.verify(verifierRec.pkBlob, abi.encodePacked(rDigest), verifierPqSig)) {
                revert InvalidPQSignature(job.verifierAgentId);
            }
            usedNonces[job.verifierAgentId][verifierNonce] = true;
        } else {
            if (msg.sender != verifierRec.classicalController) revert UnauthorizedCaller(msg.sender);
            if (usedNonces[job.verifierAgentId][verifierNonce]) {
                revert NonceAlreadyUsed(job.verifierAgentId, verifierNonce);
            }
            usedNonces[job.verifierAgentId][verifierNonce] = true;
        }

        AgentIdentityRegistry.AgentRecord memory buyerRec = registry.getAgent(job.buyerAgentId);
        uint256 refundWei = job.priceWei;
        job.state = JobState.REJECTED;
        totalActiveEscrowWei -= refundWei;

        _safeTransfer(buyerRec.payoutAddress, refundWei);
        emit JobRejected(jobId, job.buyerAgentId, refundWei, reasonHash);
    }

    /// @notice Permissionless timeout refund after `job.deadline` for uncompleted escrows.
    function claimExpiredRefund(uint256 jobId) external {
        Job storage job = _jobs[jobId];
        if (job.state != JobState.FUNDED && job.state != JobState.DELIVERED) {
            revert InvalidJobState(jobId, JobState.FUNDED, job.state);
        }
        if (uint64(block.timestamp) <= job.deadline) {
            revert JobNotExpiredError(jobId, job.deadline);
        }

        AgentIdentityRegistry.AgentRecord memory buyerRec = registry.getAgent(job.buyerAgentId);
        uint256 refundWei = job.priceWei;
        job.state = JobState.EXPIRED;
        totalActiveEscrowWei -= refundWei;

        _safeTransfer(buyerRec.payoutAddress, refundWei);
        emit JobExpiredRefunded(jobId, job.buyerAgentId, refundWei);
    }

    /// @notice Returns the full Job state.
    function getJob(uint256 jobId) external view returns (Job memory) {
        return _jobs[jobId];
    }

    function _checkPkCodeHash(uint256 agentId, address pkBlob, bytes32 expectedHash) internal view {
        bytes32 actual = pkBlob.codehash;
        if (actual != expectedHash) {
            revert PkBlobCodeHashMismatch(agentId, expectedHash, actual);
        }
    }

    function _executeSettlementTransfers(
        Job storage job,
        bool pqVerified
    ) internal returns (uint256 sellerNetWei, uint256 feeWei) {
        AgentIdentityRegistry.AgentRecord memory seller = registry.getAgent(job.sellerAgentId);
        AgentIdentityRegistry.AgentRecord memory verifierRec = registry.getAgent(job.verifierAgentId);

        uint256 grossWei = job.priceWei;
        feeWei = job.verifierFeeWei;
        sellerNetWei = grossWei - feeWei;

        // Effects before interactions (CEI).
        job.state = JobState.SETTLED;
        totalActiveEscrowWei -= grossWei;

        // External counterparty revenue & verification input cost ledger:
        // Seller earns gross external revenue from Buyer and pays verification fee to Verifier.
        agentTotalEarnedWei[job.sellerAgentId] += grossWei;
        if (feeWei > 0) {
            agentTotalSpentWei[job.sellerAgentId] += feeWei;
            agentTotalEarnedWei[job.verifierAgentId] += feeWei;
        }

        emit AgentLedgerEntry(
            job.jobId,
            job.buyerAgentId,
            job.sellerAgentId,
            seller.payoutAddress,
            "SELLER_EXTERNAL_REVENUE_GROSS",
            grossWei,
            pqVerified
        );

        if (feeWei > 0) {
            emit AgentLedgerEntry(
                job.jobId,
                job.verifierAgentId,
                job.sellerAgentId,
                verifierRec.payoutAddress,
                "SELLER_VERIFICATION_INPUT_COST",
                feeWei,
                pqVerified
            );
            emit AgentLedgerEntry(
                job.jobId,
                job.sellerAgentId,
                job.verifierAgentId,
                verifierRec.payoutAddress,
                "VERIFIER_ATTESTATION_FEE_EARNED",
                feeWei,
                pqVerified
            );
        }

        _safeTransfer(seller.payoutAddress, sellerNetWei);
        if (feeWei > 0) {
            _safeTransfer(verifierRec.payoutAddress, feeWei);
        }
    }

    function _safeTransfer(address recipient, uint256 amount) internal {
        (bool ok,) = payable(recipient).call{value: amount}("");
        if (!ok) revert TransferFailed(recipient, amount);
    }
}

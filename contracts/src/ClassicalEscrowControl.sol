// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title ClassicalEscrowControl
/// @notice Minimal classical ERC-8183-style baseline escrow that authorizes payout strictly
///         via classical ECDSA `msg.sender == evaluator`. Used exclusively as a reproducible
///         control contract for side-by-side Simulated Q-Day experiments against PQCommerceEscrow.
contract ClassicalEscrowControl {
    enum State {
        NONE,
        FUNDED,
        COMPLETED
    }

    struct ClassicalJob {
        address buyer;
        address evaluator;
        address recipient;
        uint256 amountWei;
        bytes32 agreementHash;
        State state;
    }

    uint256 public nextJobId = 1;
    mapping(uint256 => ClassicalJob) public jobs;

    event ClassicalJobFunded(
        uint256 indexed jobId,
        address indexed buyer,
        address indexed evaluator,
        address recipient,
        uint256 amountWei,
        bytes32 agreementHash
    );

    event ClassicalJobCompleted(
        uint256 indexed jobId,
        address indexed evaluator,
        address indexed payoutRecipient,
        uint256 amountWei
    );

    error ZeroFunding();
    error InvalidState();
    error NotEvaluator();
    error TransferFailed();

    function fundJob(
        address evaluator,
        address defaultRecipient,
        bytes32 agreementHash
    ) external payable returns (uint256 jobId) {
        if (msg.value == 0) revert ZeroFunding();
        jobId = nextJobId++;
        jobs[jobId] = ClassicalJob({
            buyer: msg.sender,
            evaluator: evaluator,
            recipient: defaultRecipient,
            amountWei: msg.value,
            agreementHash: agreementHash,
            state: State.FUNDED
        });
        emit ClassicalJobFunded(jobId, msg.sender, evaluator, defaultRecipient, msg.value, agreementHash);
    }

    /// @notice Classical ECDSA completion: whoever controls `evaluator`'s secp256k1 private key
    ///         can immediately authorize release (including redirecting funds under Simulated Q-Day).
    function complete(uint256 jobId, address payoutRecipient) external {
        ClassicalJob storage job = jobs[jobId];
        if (job.state != State.FUNDED) revert InvalidState();
        if (msg.sender != job.evaluator) revert NotEvaluator();

        address target = payoutRecipient == address(0) ? job.recipient : payoutRecipient;
        uint256 amount = job.amountWei;
        job.state = State.COMPLETED;

        (bool ok,) = payable(target).call{value: amount}("");
        if (!ok) revert TransferFailed();

        emit ClassicalJobCompleted(jobId, msg.sender, target, amount);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ConditionalVault} from "./ConditionalVault.sol";

/// @notice Resolves one market from a report by the reporter (the team's multisig).
/// The reporter proposes an outcome with its source. For two hours the reporter can cancel a wrong
/// report; after two hours anyone can finalize it.
contract AttestedResolver {
    uint256 public constant CANCEL_WINDOW = 2 hours;

    ConditionalVault public immutable vault;
    address public immutable reporter;
    uint64 public immutable deadline;

    address private immutable _deployer;
    uint256 public marketId;

    struct Proposal {
        bool active;
        bool yes;
        uint64 proposedAt;
        string sourceUrl;
    }

    Proposal private _proposal;
    bool public finalized;

    event Proposed(bool yes, string sourceUrl, uint64 proposedAt);
    event Cancelled();
    event Finalized(bool yes);

    error NotDeployer();
    error AlreadyInitialized();
    error WrongMarket();
    error NotReporter();
    error ProposalActive();
    error NoActiveProposal();
    error NoBeforeDeadline();
    error TooEarly();

    modifier onlyReporter() {
        if (msg.sender != reporter) revert NotReporter();
        _;
    }

    constructor(address vault_, address reporter_, uint64 deadline_) {
        vault = ConditionalVault(vault_);
        reporter = reporter_;
        deadline = deadline_;
        _deployer = msg.sender;
    }

    /// @notice Deployer, once. The vault must list this contract as the market's resolver, with the same deadline.
    function init(uint256 marketId_) external {
        if (msg.sender != _deployer) revert NotDeployer();
        if (marketId != 0) revert AlreadyInitialized();
        ConditionalVault.Market memory m = vault.getMarket(marketId_);
        if (m.resolver != address(this) || m.deadline != deadline) revert WrongMarket();
        marketId = marketId_;
    }

    function proposal() external view returns (bool active, bool yes, uint64 proposedAt, string memory sourceUrl) {
        Proposal storage p = _proposal;
        return (p.active, p.yes, p.proposedAt, p.sourceUrl);
    }

    /// @notice YES may be proposed as soon as the source is published. NO only after the deadline.
    function propose(bool yes, string calldata sourceUrl) external onlyReporter {
        if (_proposal.active) revert ProposalActive();
        if (!yes && block.timestamp <= deadline) revert NoBeforeDeadline();
        _proposal = Proposal(true, yes, uint64(block.timestamp), sourceUrl);
        emit Proposed(yes, sourceUrl, uint64(block.timestamp));
    }

    /// @notice Withdraws a report that has not been finalized.
    function cancel() external onlyReporter {
        if (!_proposal.active || finalized) revert NoActiveProposal();
        delete _proposal;
        emit Cancelled();
    }

    /// @notice Anyone, once the active proposal is two hours old.
    function finalize() external {
        Proposal storage p = _proposal;
        if (!p.active || finalized) revert NoActiveProposal();
        if (block.timestamp < uint256(p.proposedAt) + CANCEL_WINDOW) revert TooEarly();
        finalized = true;
        vault.resolve(marketId, p.yes ? ConditionalVault.State.YES : ConditionalVault.State.NO);
        emit Finalized(p.yes);
    }
}

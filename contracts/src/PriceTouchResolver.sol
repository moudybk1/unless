// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ConditionalVault} from "./ConditionalVault.sol";
import {AggregatorV3Interface} from "./interfaces/AggregatorV3Interface.sol";

/// @notice Resolves one market from a Chainlink price feed, with no reporter.
/// YES: any feed round recorded between the start time and the deadline whose price meets the
/// threshold. NO: from one hour after the deadline, if YES has not been resolved.
/// Only a price recorded in a feed round counts. A spike between two rounds does not.
contract PriceTouchResolver {
    uint256 public constant NO_DELAY = 1 hours;

    ConditionalVault public immutable vault;
    AggregatorV3Interface public immutable feed;
    /// @notice In the feed's own decimals (8 for BTC / USD).
    int256 public immutable threshold;
    /// @notice True: YES when the price is at or above the threshold. False: at or below.
    bool public immutable above;
    uint64 public immutable startTime;
    uint64 public immutable deadline;

    address private immutable _deployer;
    uint256 public marketId;

    error NotDeployer();
    error AlreadyInitialized();
    error WrongMarket();
    error RoundOutsideWindow();
    error ThresholdNotMet();
    error TooEarly();

    constructor(address vault_, address feed_, int256 threshold_, bool above_, uint64 startTime_, uint64 deadline_) {
        vault = ConditionalVault(vault_);
        feed = AggregatorV3Interface(feed_);
        threshold = threshold_;
        above = above_;
        startTime = startTime_;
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

    /// @notice Anyone. Has no time limit of its own: it works until the market is resolved.
    function resolveYes(uint80 roundId) external {
        (, int256 answer,, uint256 updatedAt,) = feed.getRoundData(roundId);
        if (updatedAt < startTime || updatedAt > deadline) revert RoundOutsideWindow();
        if (answer <= 0 || (above ? answer < threshold : answer > threshold)) revert ThresholdNotMet();
        vault.resolve(marketId, ConditionalVault.State.YES);
    }

    /// @notice Anyone, from one hour after the deadline.
    function resolveNo() external {
        if (block.timestamp < uint256(deadline) + NO_DELAY) revert TooEarly();
        vault.resolve(marketId, ConditionalVault.State.NO);
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";

import {UnlessSetup, BaseAddresses} from "./base/UnlessSetup.sol";
import {ConditionalVault} from "../src/ConditionalVault.sol";
import {UnlessGuardHook} from "../src/UnlessGuardHook.sol";
import {PriceTouchResolver} from "../src/PriceTouchResolver.sol";
import {AttestedResolver} from "../src/AttestedResolver.sol";
import {AggregatorV3Interface} from "../src/interfaces/AggregatorV3Interface.sol";

/// @dev Mock tokens only (tests, Base Sepolia). With Coinbase's real stock tokens use script/mainnet.sh:
/// Foundry runs a script in its local EVM first, and that EVM cannot run the stock tokens (0xef code).
/// @notice Deploys the resolver, calls createMarket, init and registerPool for both pools, then
/// initializes both pools at the reference price. Run by the vault and hook owner.
///
/// Env, every market: VAULT, HOOK, STOCK, FREEZE_TIME, DEADLINE (unix seconds), KIND ("price" or "attested"),
///   and the reference price as either STOCK_FEED (that token's Chainlink feed) or REFERENCE_PRICE (8 decimals).
///   USDC is optional (default: USDC on Base).
/// KIND=price:    FEED (default: Chainlink BTC/USD on Base), ABOVE (default true), and THRESHOLD in the
///                feed's decimals. Without THRESHOLD it is the feed price now x 1.04, rounded to the nearest $250.
/// KIND=attested: REPORTER (the multisig that reports the outcome).
contract CreateMarket is Script, UnlessSetup {
    function run() external {
        ConditionalVault vault = ConditionalVault(vm.envAddress("VAULT"));
        UnlessGuardHook hook = UnlessGuardHook(vm.envAddress("HOOK"));
        address stock = vm.envAddress("STOCK");
        address usdc = vm.envOr("USDC", BaseAddresses.USDC);
        uint64 freezeTime = uint64(vm.envUint("FREEZE_TIME"));
        uint64 deadline = uint64(vm.envUint("DEADLINE"));
        uint256 price8 = vm.envOr("REFERENCE_PRICE", uint256(0));
        if (price8 == 0) price8 = _latest(vm.envAddress("STOCK_FEED"));
        bool isPrice = keccak256(bytes(vm.envString("KIND"))) == keccak256("price");

        vm.startBroadcast();
        address resolver;
        if (isPrice) {
            address feed = vm.envOr("FEED", BaseAddresses.BTC_USD_FEED);
            int256 threshold = vm.envOr("THRESHOLD", int256(0));
            if (threshold == 0) threshold = int256(_roundTo250(_latest(feed) * 104 / 100));
            resolver = address(
                new PriceTouchResolver(
                    address(vault), feed, threshold, vm.envOr("ABOVE", true), uint64(block.timestamp), deadline
                )
            );
            console.log("THRESHOLD", uint256(threshold));
        } else {
            resolver = address(new AttestedResolver(address(vault), vm.envAddress("REPORTER"), deadline));
        }
        uint256 id = _openMarket(vault, hook, stock, usdc, resolver, freezeTime, deadline, price8);
        vm.stopBroadcast();

        console.log("MARKET_ID", id);
        console.log("RESOLVER ", resolver);
        console.log("REFERENCE_PRICE", price8);
    }

    function _latest(address feed) private view returns (uint256) {
        (, int256 answer,,,) = AggregatorV3Interface(feed).latestRoundData();
        require(answer > 0, "feed has no price");
        return uint256(answer);
    }

    /// @dev Nearest $250 in 8 decimals.
    function _roundTo250(uint256 price8) private pure returns (uint256) {
        uint256 step = 250e8;
        return (price8 + step / 2) / step * step;
    }
}

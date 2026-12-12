// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {UnlessSetup} from "./base/UnlessSetup.sol";
import {ConditionalVault} from "../src/ConditionalVault.sol";
import {UnlessRouter} from "../src/UnlessRouter.sol";

/// @dev Mock tokens only (tests, Base Sepolia). With Coinbase's real stock tokens use script/mainnet.sh:
/// Foundry runs a script in its local EVM first, and that EVM cannot run the stock tokens (0xef code).
/// @notice Approves the router for the stock token and USDC, then calls seedDualLiquidity.
/// Env: ROUTER, MARKET_ID, STOCK_AMOUNT (raw, 8 decimals), USDC_AMOUNT (raw, 6 decimals), and optionally
/// MAX_TICK_MOVE (default 100, which is 1%).
/// Liquidity is added at each pool's current price: check both pool prices right before running. The
/// transaction reverts if a pool has moved more than MAX_TICK_MOVE ticks from what this script read.
contract Seed is Script, UnlessSetup {
    function run() external {
        UnlessRouter router = UnlessRouter(vm.envAddress("ROUTER"));
        uint256 id = vm.envUint("MARKET_ID");
        uint256 stockAmount = vm.envUint("STOCK_AMOUNT");
        uint256 usdcAmount = vm.envUint("USDC_AMOUNT");
        ConditionalVault.Market memory m = router.vault().getMarket(id);
        (int24 yesTick, int24 noTick) = _poolTicks(router.hook(), id);
        uint24 maxTickMove = uint24(vm.envOr("MAX_TICK_MOVE", uint256(100)));

        vm.startBroadcast();
        IERC20(m.stock).approve(address(router), stockAmount);
        IERC20(m.usdc).approve(address(router), usdcAmount);
        (uint256 yesTokenId, uint256 noTokenId) =
            router.seedDualLiquidity(id, stockAmount, usdcAmount, yesTick, noTick, maxTickMove);
        vm.stopBroadcast();

        console.log("YES position", yesTokenId);
        console.log("NO position ", noTokenId);
    }
}

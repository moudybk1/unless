// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";

import {UnlessSetup, BaseAddresses} from "./base/UnlessSetup.sol";
import {ConditionalVault} from "../src/ConditionalVault.sol";
import {UnlessGuardHook} from "../src/UnlessGuardHook.sol";
import {UnlessRouter} from "../src/UnlessRouter.sol";

/// @notice Deploys the vault, mines the hook address and deploys the hook through CREATE2, then deploys the router.
/// Env (all optional): OWNER (default: the broadcaster), POOL_MANAGER, POSITION_MANAGER, PERMIT2 (default: Base mainnet).
///   forge script script/Deploy.s.sol --rpc-url $BASE_RPC_URL --broadcast --verify --account <keystore>
contract Deploy is Script, UnlessSetup {
    function run() external {
        vm.startBroadcast();
        (, address broadcaster,) = vm.readCallers();
        (ConditionalVault vault, UnlessGuardHook hook, UnlessRouter router) = _deployCore(
            vm.envOr("OWNER", broadcaster),
            CREATE2_FACTORY,
            IPoolManager(vm.envOr("POOL_MANAGER", BaseAddresses.POOL_MANAGER)),
            IPositionManager(vm.envOr("POSITION_MANAGER", BaseAddresses.POSITION_MANAGER)),
            IAllowanceTransfer(vm.envOr("PERMIT2", BaseAddresses.PERMIT2))
        );
        vm.stopBroadcast();

        console.log("VAULT ", address(vault));
        console.log("HOOK  ", address(hook));
        console.log("ROUTER", address(router));
    }
}

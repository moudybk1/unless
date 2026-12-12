// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console} from "forge-std/Script.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";

import {UnlessSetup, BaseAddresses, SepoliaAddresses} from "./base/UnlessSetup.sol";
import {ConditionalVault} from "../src/ConditionalVault.sol";
import {UnlessGuardHook} from "../src/UnlessGuardHook.sol";
import {UnlessRouter} from "../src/UnlessRouter.sol";
import {PriceTouchResolver} from "../src/PriceTouchResolver.sol";
import {AttestedResolver} from "../src/AttestedResolver.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockFeed} from "../src/mocks/MockFeed.sol";

/// @notice One-shot sandbox: mock tokens and feeds, the three markets, seeded pools, on real Uniswap v4.
/// Local (chain 31337, an anvil fork of Base; sandbox.sh runs this):
///   forge script script/DeploySandbox.s.sol --rpc-url http://127.0.0.1:8545 --broadcast \
///     --unlocked --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
/// Base Sepolia (chain 84532), so anyone can try the app without real money:
///   forge script script/DeploySandbox.s.sol --rpc-url https://sepolia.base.org --broadcast --account <keystore>
/// Writes deployments/local.json or deployments/sepolia.json. Sandbox only: the tokens and feeds here
/// are mocks with open faucets, and anyone can push a BTC round to the mock feed.
contract DeploySandbox is Script, UnlessSetup {
    address internal constant TRADER = 0x70997970C51812dc3A010C7d01b50e0d17dc79C8; // anvil account 1

    uint256 internal constant BTC_PRICE = 50_500e8;
    uint256 internal constant BTC_THRESHOLD = 52_500e8; // price x 1.04, rounded to the nearest $250

    uint64 internal constant NVDA_FREEZE = 1802736000; // 2027-02-16 00:00 UTC
    uint64 internal constant NVDA_DEADLINE = 1806451200; // 2027-03-31 00:00 UTC
    uint64 internal constant TSLA_DEADLINE = 1806537540; // 2027-03-31 23:59 UTC

    uint256 internal constant SEED_USDC = 50_000e6;

    ConditionalVault vault;
    UnlessGuardHook hook;
    UnlessRouter router;
    MockERC20 usdc;
    MockFeed btcFeed;
    address deployer;
    string marketsJson;

    function run() external {
        bool local = block.chainid == 31337;
        require(local || block.chainid == 84532, "sandbox chains only: local fork or Base Sepolia");
        // The local chain forks Base mainnet, so it has mainnet's v4 addresses.
        (address pm, address posm, address quoter, address stateView, address permit2) = local
            ? (
                BaseAddresses.POOL_MANAGER,
                BaseAddresses.POSITION_MANAGER,
                BaseAddresses.QUOTER,
                BaseAddresses.STATE_VIEW,
                BaseAddresses.PERMIT2
            )
            : (
                SepoliaAddresses.POOL_MANAGER,
                SepoliaAddresses.POSITION_MANAGER,
                SepoliaAddresses.QUOTER,
                SepoliaAddresses.STATE_VIEW,
                SepoliaAddresses.PERMIT2
            );
        vm.startBroadcast();
        (, deployer,) = vm.readCallers();

        usdc = new MockERC20("USD Coin (sandbox)", "USDC", 6);
        btcFeed = new MockFeed(8, "BTC / USD", int256(BTC_PRICE));
        (vault, hook, router) = _deployCore(
            deployer,
            CREATE2_FACTORY,
            IPoolManager(pm),
            IPositionManager(posm),
            IAllowanceTransfer(permit2)
        );
        usdc.mint(deployer, 100_000e6 + 3 * SEED_USDC);
        if (local) usdc.mint(TRADER, 100_000e6);
        usdc.approve(address(router), type(uint256).max);

        uint64 soon = uint64(block.timestamp + 2 days);
        address r1 = address(
            new PriceTouchResolver(
                address(vault), address(btcFeed), int256(BTC_THRESHOLD), true, uint64(block.timestamp), soon
            )
        );
        _market("MSTRc", 69.04e8, r1, "price", soon, soon);
        address r2 = address(new AttestedResolver(address(vault), deployer, NVDA_DEADLINE));
        _market("NVDAc", 130.95e8, r2, "attested", NVDA_FREEZE, NVDA_DEADLINE);
        address r3 = address(new AttestedResolver(address(vault), deployer, TSLA_DEADLINE));
        _market("TSLAc", 353.11e8, r3, "attested", TSLA_DEADLINE, TSLA_DEADLINE);
        vm.stopBroadcast();

        string memory json = string.concat(
            // First block after the fork point: log queries from here never reach the upstream RPC.
            '{"chainId":',
            vm.toString(block.chainid),
            ',"deployBlock":',
            vm.toString(block.number + 1),
            ',"vault":"',
            vm.toString(address(vault)),
            '","hook":"',
            vm.toString(address(hook)),
            '","router":"',
            vm.toString(address(router))
        );
        json = string.concat(
            json,
            '","poolManager":"',
            vm.toString(pm),
            '","positionManager":"',
            vm.toString(posm),
            '","quoter":"',
            vm.toString(quoter),
            '","stateView":"',
            vm.toString(stateView)
        );
        json = string.concat(
            json,
            '","permit2":"',
            vm.toString(permit2),
            '","usdc":"',
            vm.toString(address(usdc)),
            '","btcFeed":"',
            vm.toString(address(btcFeed)),
            '","markets":[',
            marketsJson,
            '],"team":["',
            vm.toString(deployer), // the deployer's transactions are team transactions in the usage figures
            '"]}'
        );
        string memory file = local ? "deployments/local.json" : "deployments/sepolia.json";
        vm.writeFile(file, json);
        console.log("wrote", file);
    }

    /// @dev Mock stock and reference feed, the market, both pools, test balances, seed liquidity.
    function _market(
        string memory symbol,
        uint256 price8,
        address resolver,
        string memory kind,
        uint64 freezeTime,
        uint64 deadline
    ) private {
        MockERC20 stock = new MockERC20(string.concat(symbol, " (sandbox)"), symbol, 8);
        MockFeed stockFeed = new MockFeed(8, string.concat(symbol, " / USD"), int256(price8));
        uint256 id = _openMarket(vault, hook, address(stock), address(usdc), resolver, freezeTime, deadline, price8);

        // 50,000 USDC worth of stock at the reference price: 8 decimals out of 6 + 8.
        uint256 seedStock = SEED_USDC * 1e10 / price8;
        stock.mint(deployer, 1_000e8 + seedStock);
        if (block.chainid == 31337) stock.mint(TRADER, 1_000e8);
        stock.approve(address(router), type(uint256).max);
        (int24 yesTick, int24 noTick) = _poolTicks(hook, id);
        router.seedDualLiquidity(id, seedStock, SEED_USDC, yesTick, noTick, 100); // within 1% of the opening price

        marketsJson = string.concat(
            marketsJson,
            bytes(marketsJson).length == 0 ? "" : ",",
            '{"id":',
            vm.toString(id),
            ',"symbol":"',
            symbol,
            '","stock":"',
            vm.toString(address(stock))
        );
        marketsJson = string.concat(
            marketsJson,
            '","stockFeed":"',
            vm.toString(address(stockFeed)),
            '","resolver":"',
            vm.toString(resolver),
            '","resolverKind":"',
            kind,
            '"}'
        );
    }
}

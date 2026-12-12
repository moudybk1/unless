// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {FullMath} from "@uniswap/v4-core/src/libraries/FullMath.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {HookMiner} from "@uniswap/v4-periphery/src/utils/HookMiner.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";

import {ConditionalVault} from "../../src/ConditionalVault.sol";
import {UnlessGuardHook} from "../../src/UnlessGuardHook.sol";
import {UnlessRouter} from "../../src/UnlessRouter.sol";

/// @notice Addresses on Base mainnet (chain ID 8453), from document 01 "Verified facts".
library BaseAddresses {
    address internal constant POOL_MANAGER = 0x498581fF718922c3f8e6A244956aF099B2652b2b;
    address internal constant POSITION_MANAGER = 0x7C5f5A4bBd8fD63184577525326123B519429bDc;
    address internal constant QUOTER = 0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47;
    address internal constant STATE_VIEW = 0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71;
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address internal constant BTC_USD_FEED = 0x64c911996D3c6aC71f9b455B1E8E7266BcbD848F;
    // Not opened at its source in the planning session: match against Circle's page before mainnet use.
    address internal constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
}

/// @notice Uniswap v4 on Base Sepolia (chain ID 84532), from Uniswap's v4 deployments page, checked onchain
/// on 10 Dec 2026 (each contract's poolManager() is the PoolManager below). For the public sandbox only.
library SepoliaAddresses {
    address internal constant POOL_MANAGER = 0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408;
    address internal constant POSITION_MANAGER = 0x4B2C77d209D3405F41a037Ec6c77F7F5b8e2ca80;
    address internal constant QUOTER = 0x5e6B8B8AFA7e5CEF6C09dd2A67aBA9FB12C75623;
    address internal constant STATE_VIEW = 0x571291b572ed32ce6751a2Cb2486EbEe8DEfB9B4;
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
}

interface IResolverInit {
    function init(uint256 marketId) external;
}

/// @notice Deployment steps shared by the scripts and the tests, so both run the same code.
abstract contract UnlessSetup {
    uint24 internal constant POOL_FEE = 1500; // 0.15%
    int24 internal constant TICK_SPACING = 30;
    uint160 internal constant HOOK_FLAGS =
        Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG;

    /// @param create2Deployer Who runs CREATE2: the CREATE2 deployer proxy in a broadcast script,
    /// the test contract itself in a test.
    function _deployCore(
        address owner,
        address create2Deployer,
        IPoolManager poolManager,
        IPositionManager positionManager,
        IAllowanceTransfer permit2
    ) internal returns (ConditionalVault vault, UnlessGuardHook hook, UnlessRouter router) {
        vault = new ConditionalVault(owner);
        (address mined, bytes32 salt) = HookMiner.find(
            create2Deployer, HOOK_FLAGS, type(UnlessGuardHook).creationCode, abi.encode(poolManager, vault, owner)
        );
        hook = new UnlessGuardHook{salt: salt}(poolManager, vault, owner);
        require(address(hook) == mined, "hook address mismatch");
        router = new UnlessRouter(vault, hook, poolManager, positionManager, permit2);
    }

    /// @notice createMarket, init, registerPool for both pools, then initialize both at the reference price.
    /// The caller must be the vault and hook owner and the resolver's deployer.
    /// @param price8 Reference price in USD per share with 8 decimals, as a Chainlink feed reports it.
    function _openMarket(
        ConditionalVault vault,
        UnlessGuardHook hook,
        address stock,
        address usdc,
        address resolver,
        uint64 freezeTime,
        uint64 deadline,
        uint256 price8
    ) internal returns (uint256 id) {
        id = vault.createMarket(stock, usdc, resolver, freezeTime, deadline);
        IResolverInit(resolver).init(id);

        ConditionalVault.Market memory m = vault.getMarket(id);
        _openPool(hook, id, true, m.stockYes, m.usdcYes, price8);
        _openPool(hook, id, false, m.stockNo, m.usdcNo, price8);
    }

    function _openPool(
        UnlessGuardHook hook,
        uint256 id,
        bool isYesPool,
        address stockSide,
        address usdcSide,
        uint256 price8
    ) private {
        PoolKey memory key = _poolKey(stockSide, usdcSide, address(hook));
        hook.registerPool(key, id, isYesPool);
        hook.poolManager().initialize(key, _sqrtPriceX96(stockSide < usdcSide, price8));
    }

    /// @notice Both pools' current ticks, to pass to seedDualLiquidity as the prices the caller saw.
    function _poolTicks(UnlessGuardHook hook, uint256 id) internal view returns (int24 yesTick, int24 noTick) {
        IPoolManager poolManager = hook.poolManager();
        (, yesTick,,) = StateLibrary.getSlot0(poolManager, PoolIdLibrary.toId(hook.poolKey(id, true)));
        (, noTick,,) = StateLibrary.getSlot0(poolManager, PoolIdLibrary.toId(hook.poolKey(id, false)));
    }

    /// @dev currency0 is the lower address.
    function _poolKey(address stockSide, address usdcSide, address hook) internal pure returns (PoolKey memory) {
        (address c0, address c1) = stockSide < usdcSide ? (stockSide, usdcSide) : (usdcSide, stockSide);
        return PoolKey(Currency.wrap(c0), Currency.wrap(c1), POOL_FEE, TICK_SPACING, IHooks(hook));
    }

    /// @notice sqrtPriceX96 = sqrt(raw price) x 2^96, raw price = raw units of currency1 per raw unit of currency0.
    /// @dev Stock tokens have 8 decimals and USDC has 6, so a USD price P is a raw price of P / 100 when
    /// the stock token is currency0, and 100 / P when the USDC token is. With price8 = P x 1e8 that is
    /// price8 / 1e10 and 1e10 / price8.
    function _sqrtPriceX96(bool stockIsCurrency0, uint256 price8) internal pure returns (uint160) {
        (uint256 num, uint256 den) = stockIsCurrency0 ? (price8, uint256(1e10)) : (uint256(1e10), price8);
        return uint160(Math.sqrt(FullMath.mulDiv(num, 1 << 192, den)));
    }
}

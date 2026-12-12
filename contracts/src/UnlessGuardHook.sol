// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {BaseHook} from "@openzeppelin/uniswap-hooks/src/base/BaseHook.sol";

import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {SwapParams, ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";

import {ConditionalVault} from "./ConditionalVault.sol";

/// @notice Attached to the YES pool and the NO pool of every market.
/// It keeps a registry of the pools that belong to a market, blocks swaps and new liquidity once a
/// market is frozen or resolved, records each pool's price after every swap, and keeps a tick
/// accumulator for a display-only average price. No outcome ever reads a pool price.
contract UnlessGuardHook is BaseHook, Ownable {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    struct PoolInfo {
        uint240 marketId;
        bool isYesPool;
        bool registered;
    }

    /// @dev One per block at most: the time, and the sum of (tick x seconds) up to that time.
    struct Observation {
        uint32 timestamp;
        int56 tickCumulative;
    }

    ConditionalVault public immutable vault;

    mapping(PoolId => PoolInfo) public poolInfo;
    mapping(uint256 marketId => mapping(bool isYesPool => PoolKey)) private _keys;
    mapping(PoolId => Observation[]) private _observations;

    event PoolRegistered(uint256 indexed marketId, bool indexed isYesPool, PoolId indexed poolId);
    event CausalPriceUpdated(
        uint256 indexed marketId, bool indexed isYesPool, uint160 sqrtPriceX96, int24 tick, uint256 timestamp
    );

    error UnknownMarket();
    error WrongTokens();
    error AlreadyRegistered();
    error PoolNotRegistered();
    error MarketNotTradable();

    constructor(IPoolManager poolManager_, ConditionalVault vault_, address owner_)
        BaseHook(poolManager_)
        Ownable(owner_)
    {
        vault = vault_;
    }

    function getHookPermissions() public pure override returns (Hooks.Permissions memory) {
        return Hooks.Permissions({
            beforeInitialize: true,
            afterInitialize: false,
            beforeAddLiquidity: true,
            afterAddLiquidity: false,
            beforeRemoveLiquidity: false, // removing liquidity is always allowed
            afterRemoveLiquidity: false,
            beforeSwap: true,
            afterSwap: true,
            beforeDonate: false,
            afterDonate: false,
            beforeSwapReturnDelta: false,
            afterSwapReturnDelta: false,
            afterAddLiquidityReturnDelta: false,
            afterRemoveLiquidityReturnDelta: false
        });
    }

    // ---------------------------------------------------------------- registry

    /// @notice Owner only, once per market side, before the pool is initialized. The owner then
    /// initializes the pool itself: PoolManager.initialize reverts for any other caller.
    /// The key must use this hook and pair that market's stock and USDC tokens for the stated side.
    function registerPool(PoolKey calldata key, uint256 marketId, bool isYesPool) external onlyOwner {
        if (address(key.hooks) != address(this)) revert InvalidPool();

        ConditionalVault.Market memory m = vault.getMarket(marketId);
        if (m.stock == address(0)) revert UnknownMarket();
        (address a, address b) = isYesPool ? (m.stockYes, m.usdcYes) : (m.stockNo, m.usdcNo);
        if (a > b) (a, b) = (b, a);
        if (Currency.unwrap(key.currency0) != a || Currency.unwrap(key.currency1) != b) revert WrongTokens();
        if (address(_keys[marketId][isYesPool].hooks) != address(0)) revert AlreadyRegistered();

        PoolId id = key.toId();
        _keys[marketId][isYesPool] = key;
        poolInfo[id] = PoolInfo(uint240(marketId), isYesPool, true);
        emit PoolRegistered(marketId, isYesPool, id);
    }

    /// @notice The registered key of a market side. The router reads it; reverts if none is registered.
    function poolKey(uint256 marketId, bool isYesPool) external view returns (PoolKey memory key) {
        key = _keys[marketId][isYesPool];
        if (address(key.hooks) == address(0)) revert PoolNotRegistered();
    }

    // ---------------------------------------------------------------- average price (display only)

    /// @notice Average tick over the last `window` seconds. If the pool is younger than that, the
    /// average runs from its oldest observation.
    function twapTick(PoolId poolId, uint32 window) external view returns (int24) {
        Observation[] storage obs = _observations[poolId];
        uint256 n = obs.length;
        if (n == 0) revert PoolNotRegistered();

        (, int24 tick,,) = poolManager.getSlot0(poolId);
        uint32 nowTs = uint32(block.timestamp);
        Observation memory last = obs[n - 1];
        int56 cumNow = last.tickCumulative + int56(tick) * int56(uint56(nowTs - last.timestamp));

        // Latest observation at or before the start of the window.
        uint32 target = nowTs > window ? nowTs - window : 0;
        uint256 lo;
        uint256 hi = n - 1;
        while (lo < hi) {
            uint256 mid = (lo + hi + 1) / 2;
            if (obs[mid].timestamp <= target) lo = mid;
            else hi = mid - 1;
        }
        Observation memory start = obs[lo];
        if (start.timestamp < target) {
            // The tick is constant between two observations, so the accumulator at `target` is exact.
            (uint32 nextTs, int56 nextCum) =
                lo == n - 1 ? (nowTs, cumNow) : (obs[lo + 1].timestamp, obs[lo + 1].tickCumulative);
            int56 tickBetween = (nextCum - start.tickCumulative) / int56(uint56(nextTs - start.timestamp));
            start = Observation(target, start.tickCumulative + tickBetween * int56(uint56(target - start.timestamp)));
        }

        int56 elapsed = int56(uint56(nowTs - start.timestamp));
        if (elapsed == 0) return tick;
        int56 delta = cumNow - start.tickCumulative;
        int24 average = int24(delta / elapsed);
        if (delta < 0 && delta % elapsed != 0) average--; // round toward negative infinity
        return average;
    }

    // ---------------------------------------------------------------- hook callbacks

    /// @dev Owner only. A pool is initialized once and whoever does it chooses its opening price, so a
    /// registered pool left open to anyone could be opened at any price before the owner's transaction.
    function _beforeInitialize(address sender, PoolKey calldata key, uint160) internal override returns (bytes4) {
        PoolId id = key.toId();
        if (!poolInfo[id].registered) revert PoolNotRegistered();
        if (sender != owner()) revert OwnableUnauthorizedAccount(sender);
        _observations[id].push(Observation(uint32(block.timestamp), 0));
        return BaseHook.beforeInitialize.selector;
    }

    function _beforeAddLiquidity(address, PoolKey calldata key, ModifyLiquidityParams calldata, bytes calldata)
        internal
        view
        override
        returns (bytes4)
    {
        if (!vault.isTradable(poolInfo[key.toId()].marketId)) revert MarketNotTradable();
        return BaseHook.beforeAddLiquidity.selector;
    }

    function _beforeSwap(address, PoolKey calldata key, SwapParams calldata, bytes calldata)
        internal
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        PoolId id = key.toId();
        if (!vault.isTradable(poolInfo[id].marketId)) revert MarketNotTradable();

        // Before the swap runs, write the current tick to the accumulator (once per block).
        Observation[] storage obs = _observations[id];
        Observation memory last = obs[obs.length - 1];
        uint32 nowTs = uint32(block.timestamp);
        if (nowTs != last.timestamp) {
            (, int24 tick,,) = poolManager.getSlot0(id);
            obs.push(Observation(nowTs, last.tickCumulative + int56(tick) * int56(uint56(nowTs - last.timestamp))));
        }
        return (BaseHook.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    function _afterSwap(address, PoolKey calldata key, SwapParams calldata, BalanceDelta, bytes calldata)
        internal
        override
        returns (bytes4, int128)
    {
        PoolId id = key.toId();
        PoolInfo memory info = poolInfo[id];
        (uint160 sqrtPriceX96, int24 tick,,) = poolManager.getSlot0(id);
        emit CausalPriceUpdated(info.marketId, info.isYesPool, sqrtPriceX96, tick, block.timestamp);
        return (BaseHook.afterSwap.selector, 0);
    }
}

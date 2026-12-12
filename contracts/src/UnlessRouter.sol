// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {LiquidityAmounts} from "@uniswap/v4-periphery/src/libraries/LiquidityAmounts.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";

import {ConditionalVault} from "./ConditionalVault.sol";
import {UnlessGuardHook} from "./UnlessGuardHook.sol";

/// @notice Splits and swaps in one transaction. Holds no balance once a call has finished:
/// whatever it holds at the end of a call is sent to the caller.
/// Users approve the router for the token they send with an ordinary ERC-20 approval.
/// Redemption does not go through the router: users call vault.redeem directly.
contract UnlessRouter is IUnlockCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    int24 internal constant TICK_LOWER = -887250;
    int24 internal constant TICK_UPPER = 887250;

    ConditionalVault public immutable vault;
    UnlessGuardHook public immutable hook;
    IPoolManager public immutable poolManager;
    IPositionManager public immutable positionManager;
    IAllowanceTransfer public immutable permit2;

    event ConditionalBuy(uint256 indexed id, address indexed account, bool onYes, uint256 usdcIn, uint256 stockOut);
    event ConditionalSell(uint256 indexed id, address indexed account, bool onYes, uint256 stockIn, uint256 usdcOut);
    event LiquiditySeeded(uint256 indexed id, address indexed provider, uint256 yesTokenId, uint256 noTokenId);

    error Expired();
    error Slippage();
    error PriceMoved();
    error NotPoolManager();

    constructor(
        ConditionalVault vault_,
        UnlessGuardHook hook_,
        IPoolManager poolManager_,
        IPositionManager positionManager_,
        IAllowanceTransfer permit2_
    ) {
        vault = vault_;
        hook = hook_;
        poolManager = poolManager_;
        positionManager = positionManager_;
        permit2 = permit2_;
    }

    // ---------------------------------------------------------------- one-click trades

    /// @notice Buy the stock only in one outcome. The caller sends USDC and receives the chosen
    /// side's stock token plus `usdcIn` of the opposite side's USDC token.
    function buyStockIf(uint256 id, bool onYes, uint256 usdcIn, uint256 minStockOut, uint256 deadline)
        external
        nonReentrant
        returns (uint256 stockOut)
    {
        if (block.timestamp > deadline) revert Expired();
        ConditionalVault.Market memory m = vault.getMarket(id);
        _pullAndSplit(id, false, m.usdc, usdcIn);

        (address tokenIn, address opposite) = onYes ? (m.usdcYes, m.usdcNo) : (m.usdcNo, m.usdcYes);
        _sweep(opposite);
        stockOut = _swap(id, onYes, tokenIn);
        if (stockOut < minStockOut) revert Slippage();
        emit ConditionalBuy(id, msg.sender, onYes, usdcIn, stockOut);
    }

    /// @notice Sell the stock only in one outcome. The caller sends stock and receives the chosen
    /// side's USDC token plus `stockIn` of the opposite side's stock token.
    function sellStockIf(uint256 id, bool onYes, uint256 stockIn, uint256 minUsdcOut, uint256 deadline)
        external
        nonReentrant
        returns (uint256 usdcOut)
    {
        if (block.timestamp > deadline) revert Expired();
        ConditionalVault.Market memory m = vault.getMarket(id);
        _pullAndSplit(id, true, m.stock, stockIn);

        (address tokenIn, address opposite) = onYes ? (m.stockYes, m.stockNo) : (m.stockNo, m.stockYes);
        _sweep(opposite);
        usdcOut = _swap(id, onYes, tokenIn);
        if (usdcOut < minUsdcOut) revert Slippage();
        emit ConditionalSell(id, msg.sender, onYes, stockIn, usdcOut);
    }

    // ---------------------------------------------------------------- dual-pool liquidity

    /// @notice Splits stock and USDC, then adds full-range liquidity to the YES pool and the NO pool.
    /// Both positions are owned by the caller. Conditional tokens the pools did not take are returned.
    /// @param yesTick The YES pool's tick as the caller last read it (slot0), and `noTick` the NO pool's.
    /// @param maxTickMove How many ticks each pool may be away from that. One tick is a 0.01% step in price.
    /// @dev Liquidity is added at each pool's current price. The bound stops a trade placed just ahead
    /// of this call from choosing that price.
    function seedDualLiquidity(
        uint256 id,
        uint256 stockAmount,
        uint256 usdcAmount,
        int24 yesTick,
        int24 noTick,
        uint24 maxTickMove
    ) external nonReentrant returns (uint256 yesTokenId, uint256 noTokenId) {
        ConditionalVault.Market memory m = vault.getMarket(id);
        _pullAndSplit(id, true, m.stock, stockAmount);
        _pullAndSplit(id, false, m.usdc, usdcAmount);
        yesTokenId = _addFullRange(hook.poolKey(id, true), yesTick, maxTickMove);
        noTokenId = _addFullRange(hook.poolKey(id, false), noTick, maxTickMove);
        emit LiquiditySeeded(id, msg.sender, yesTokenId, noTokenId);
    }

    // ---------------------------------------------------------------- PoolManager callback

    /// @dev Only PoolManager may call. The pool key comes from the hook's registry, never from user input.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPoolManager();
        (uint256 id, bool onYes, address tokenIn, uint256 amountIn, address recipient) =
            abi.decode(data, (uint256, bool, address, uint256, address));

        PoolKey memory key = hook.poolKey(id, onYes);
        bool zeroForOne = Currency.unwrap(key.currency0) == tokenIn;

        // Exact input: amountSpecified is negative, with the price limit at the far end.
        BalanceDelta delta = poolManager.swap(
            key,
            SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            ""
        );
        (int128 deltaIn, int128 deltaOut) =
            zeroForOne ? (delta.amount0(), delta.amount1()) : (delta.amount1(), delta.amount0());
        uint256 amountOut = uint256(uint128(deltaOut));

        // Pay the pool, then send the output straight to the recipient.
        poolManager.sync(zeroForOne ? key.currency0 : key.currency1);
        IERC20(tokenIn).safeTransfer(address(poolManager), uint256(uint128(-deltaIn)));
        poolManager.settle();
        poolManager.take(zeroForOne ? key.currency1 : key.currency0, recipient, amountOut);
        return abi.encode(amountOut);
    }

    // ---------------------------------------------------------------- internal

    function _pullAndSplit(uint256 id, bool isStock, address collateral, uint256 amount) private {
        IERC20(collateral).safeTransferFrom(msg.sender, address(this), amount);
        IERC20(collateral).forceApprove(address(vault), amount);
        vault.split(id, isStock, amount);
    }

    /// @dev Swaps everything the router holds of `tokenIn` in that side's pool, output to the caller.
    /// Input the pool could not use is returned to the caller.
    function _swap(uint256 id, bool onYes, address tokenIn) private returns (uint256 amountOut) {
        uint256 amountIn = IERC20(tokenIn).balanceOf(address(this));
        amountOut = abi.decode(poolManager.unlock(abi.encode(id, onYes, tokenIn, amountIn, msg.sender)), (uint256));
        _sweep(tokenIn);
    }

    function _addFullRange(PoolKey memory key, int24 expectedTick, uint24 maxTickMove)
        private
        returns (uint256 tokenId)
    {
        address token0 = Currency.unwrap(key.currency0);
        address token1 = Currency.unwrap(key.currency1);
        uint256 amount0 = IERC20(token0).balanceOf(address(this));
        uint256 amount1 = IERC20(token1).balanceOf(address(this));

        (uint160 sqrtPriceX96, int24 tick,,) = poolManager.getSlot0(key.toId());
        int256 moved = int256(tick) - expectedTick;
        if (moved < 0) moved = -moved;
        if (uint256(moved) > maxTickMove) revert PriceMoved();

        uint128 liquidity = LiquidityAmounts.getLiquidityForAmounts(
            sqrtPriceX96,
            TickMath.getSqrtPriceAtTick(TICK_LOWER),
            TickMath.getSqrtPriceAtTick(TICK_UPPER),
            amount0,
            amount1
        );

        // PositionManager pulls through Permit2, so the router sets its own allowances for this call.
        _approvePositionManager(token0, amount0);
        _approvePositionManager(token1, amount1);

        tokenId = positionManager.nextTokenId();
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(key, TICK_LOWER, TICK_UPPER, liquidity, amount0, amount1, msg.sender, bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1);
        positionManager.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.MINT_POSITION), uint8(Actions.SETTLE_PAIR)), params),
            block.timestamp
        );

        _sweep(token0);
        _sweep(token1);
    }

    function _approvePositionManager(address token, uint256 amount) private {
        IERC20(token).forceApprove(address(permit2), amount);
        permit2.approve(token, address(positionManager), uint160(amount), uint48(block.timestamp));
    }

    function _sweep(address token) private {
        uint256 balance = IERC20(token).balanceOf(address(this));
        if (balance != 0) IERC20(token).safeTransfer(msg.sender, balance);
    }
}

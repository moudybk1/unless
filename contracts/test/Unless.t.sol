// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test, Vm} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {BaseHook} from "@openzeppelin/uniswap-hooks/src/base/BaseHook.sol";

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Hooks} from "@uniswap/v4-core/src/libraries/Hooks.sol";
import {CustomRevert} from "@uniswap/v4-core/src/libraries/CustomRevert.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "@uniswap/v4-core/src/types/PoolId.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "@uniswap/v4-core/src/libraries/StateLibrary.sol";
import {IPositionManager} from "@uniswap/v4-periphery/src/interfaces/IPositionManager.sol";
import {Actions} from "@uniswap/v4-periphery/src/libraries/Actions.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";

import {UnlessSetup, BaseAddresses} from "../script/base/UnlessSetup.sol";
import {ConditionalVault} from "../src/ConditionalVault.sol";
import {UnlessGuardHook} from "../src/UnlessGuardHook.sol";
import {UnlessRouter} from "../src/UnlessRouter.sol";
import {PriceTouchResolver} from "../src/PriceTouchResolver.sol";
import {AttestedResolver} from "../src/AttestedResolver.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockFeed} from "../src/mocks/MockFeed.sol";

/// @notice The "tests that must pass before mainnet" from document 02, run on a Base fork against the
/// real Uniswap v4 PoolManager, PositionManager and Permit2, with a mock 8-decimal stock token, a mock
/// 6-decimal USDC and a mock price feed.
contract UnlessTest is Test, UnlessSetup {
    using StateLibrary for IPoolManager;
    using PoolIdLibrary for PoolKey;

    IPoolManager constant poolManager = IPoolManager(BaseAddresses.POOL_MANAGER);
    IPositionManager constant positionManager = IPositionManager(BaseAddresses.POSITION_MANAGER);
    IAllowanceTransfer constant permit2 = IAllowanceTransfer(BaseAddresses.PERMIT2);

    uint256 constant PRICE8 = 69.04e8; // MSTRc reference price
    int256 constant THRESHOLD = 52_500e8; // BTC $50,500 x 1.04, nearest $250
    uint256 constant SEED_USDC = 50_000e6;
    uint256 constant SEED_STOCK = SEED_USDC * 1e10 / PRICE8;

    ConditionalVault vault;
    UnlessGuardHook hook;
    UnlessRouter router;
    MockERC20 stock;
    MockERC20 usdc;
    MockFeed feed;
    PriceTouchResolver priceResolver; // market `id`
    AttestedResolver attestedResolver; // market `id2`

    uint256 id;
    uint256 id2;
    ConditionalVault.Market m;
    uint64 start;
    uint64 deadline; // also the freeze time of market `id`
    uint256 yesTokenId;
    uint256 noTokenId;

    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address reporter = makeAddr("reporter");

    function setUp() public {
        vm.createSelectFork(
            vm.envOr("BASE_RPC_URL", string("https://mainnet.base.org")), vm.envOr("FORK_BLOCK", uint256(68336448))
        );

        stock = new MockERC20("Stock (test)", "MSTRc", 8);
        usdc = new MockERC20("USD Coin (test)", "USDC", 6);
        feed = new MockFeed(8, "BTC / USD", 50_500e8);
        (vault, hook, router) = _deployCore(address(this), address(this), poolManager, positionManager, permit2);

        start = uint64(block.timestamp);
        deadline = start + 1 days;
        priceResolver = new PriceTouchResolver(address(vault), address(feed), THRESHOLD, true, start, deadline);
        id = _openMarket(vault, hook, address(stock), address(usdc), address(priceResolver), deadline, deadline, PRICE8);
        m = vault.getMarket(id);

        attestedResolver = new AttestedResolver(address(vault), reporter, deadline + 30 days);
        id2 = _openMarket(
            vault, hook, address(stock), address(usdc), address(attestedResolver), deadline, deadline + 30 days, PRICE8
        );

        // This contract seeds the pools of market `id`.
        _fund(address(this), SEED_STOCK, SEED_USDC);
        (yesTokenId, noTokenId) = _seed(address(this), SEED_STOCK, SEED_USDC);

        _fund(alice, 100e8, 10_000e6);
        _fund(bob, 100e8, 10_000e6);
    }

    // ------------------------------------------------------------------ vault

    /// Split then merge returns exactly the same amount, for an 8-decimal and a 6-decimal token.
    function test_splitThenMerge_returnsExactAmount() public {
        uint256 stockAmount = 1.23456789e8;
        uint256 usdcAmount = 987.654321e6;

        vm.startPrank(alice);
        vault.split(id, true, stockAmount);
        vault.split(id, false, usdcAmount);

        assertEq(IERC20Metadata(m.stockYes).decimals(), 8);
        assertEq(IERC20Metadata(m.usdcYes).decimals(), 6);
        assertEq(IERC20Metadata(m.stockYes).symbol(), "MSTRc-YES-1");
        assertEq(IERC20Metadata(m.usdcNo).symbol(), "USDC-NO-1");
        assertEq(IERC20(m.stockYes).balanceOf(alice), stockAmount);
        assertEq(IERC20(m.stockNo).balanceOf(alice), stockAmount);
        assertEq(IERC20(m.usdcYes).balanceOf(alice), usdcAmount);
        assertEq(IERC20(m.usdcNo).balanceOf(alice), usdcAmount);
        assertEq(stock.balanceOf(alice), 100e8 - stockAmount);

        vault.merge(id, true, stockAmount);
        vault.merge(id, false, usdcAmount);
        vm.stopPrank();

        assertEq(stock.balanceOf(alice), 100e8);
        assertEq(usdc.balanceOf(alice), 10_000e6);
        assertEq(IERC20(m.stockYes).balanceOf(alice), 0);
        assertEq(IERC20(m.usdcNo).balanceOf(alice), 0);
    }

    /// While OPEN, YES supply equals NO supply and the vault's balance covers it.
    function testFuzz_whileOpen_suppliesMatchAndVaultCovers(uint256 a, uint256 b, uint256 c, uint256 d) public {
        a = bound(a, 1, 100e8);
        b = bound(b, 1, 5_000e6);
        c = bound(c, 0, a);
        d = bound(d, 1e6, 500e6);
        _assertSolvent();

        vm.prank(alice);
        vault.split(id, true, a);
        _assertSolvent();

        vm.prank(bob);
        vault.split(id, false, b);
        _assertSolvent();

        vm.prank(alice);
        vault.merge(id, true, c);
        _assertSolvent();

        vm.prank(bob);
        vault.split(id2, false, b / 2 + 1); // a second market on the same collateral
        _assertSolvent();

        vm.prank(alice);
        router.buyStockIf(id, true, d, 0, block.timestamp);
        vm.prank(bob);
        router.sellStockIf(id, false, 1e8, 0, block.timestamp);
        _assertSolvent();
    }

    /// After YES, stock-YES and USDC-YES redeem 1:1 and redeeming a NO token reverts.
    function test_afterYes_yesRedeemsOneToOne_noReverts() public {
        _splitAndGiveNoSideToBob(2e8, 500e6);
        uint256 stockBefore = stock.balanceOf(alice);
        uint256 usdcBefore = usdc.balanceOf(alice);
        usdc.mint(address(this), 10e6);
        vault.split(id, false, 10e6);

        _resolveYes(); // before the freeze time
        assertEq(uint8(vault.getMarket(id).state), uint8(ConditionalVault.State.YES));
        assertFalse(vault.isTradable(id));
        assertLt(block.timestamp, deadline);

        // Once the outcome is known the pools stop trading, and nothing new can be split.
        PoolKey memory key = hook.poolKey(id, true);
        vm.expectRevert(_hookRevert(IHooks.beforeSwap.selector, UnlessGuardHook.MarketNotTradable.selector));
        this.directSwap(key, m.usdcYes, 10e6);
        vm.prank(alice);
        vm.expectRevert(ConditionalVault.NotTradable.selector);
        vault.split(id, false, 1e6);

        vm.startPrank(alice);
        vault.redeem(id, true, 2e8);
        vault.redeem(id, false, 500e6);
        vm.stopPrank();
        assertEq(stock.balanceOf(alice), stockBefore + 2e8);
        assertEq(usdc.balanceOf(alice), usdcBefore + 500e6);

        vm.startPrank(bob); // holds NO tokens only
        vm.expectRevert();
        vault.redeem(id, true, 2e8);
        vm.expectRevert();
        vault.redeem(id, false, 500e6);
        vm.stopPrank();
    }

    /// After NO, the reverse.
    function test_afterNo_noRedeemsOneToOne_yesReverts() public {
        _splitAndGiveNoSideToBob(2e8, 500e6);
        uint256 stockBefore = stock.balanceOf(bob);
        uint256 usdcBefore = usdc.balanceOf(bob);

        _resolveNo();
        assertEq(uint8(vault.getMarket(id).state), uint8(ConditionalVault.State.NO));

        vm.startPrank(bob);
        vault.redeem(id, true, 2e8);
        vault.redeem(id, false, 500e6);
        vm.stopPrank();
        assertEq(stock.balanceOf(bob), stockBefore + 2e8);
        assertEq(usdc.balanceOf(bob), usdcBefore + 500e6);

        vm.startPrank(alice); // holds YES tokens only
        vm.expectRevert();
        vault.redeem(id, true, 2e8);
        vm.expectRevert();
        vault.redeem(id, false, 500e6);
        vm.stopPrank();
    }

    /// After VOID, every token redeems for half, merge still works, and the vault is left with rounding dust only.
    function test_afterVoid_halfRedemption_mergeWorks_dustOnly() public {
        // Its own collateral, so the vault's balance is this market's alone.
        MockERC20 s = new MockERC20("Void stock", "VOIDc", 8);
        MockERC20 u = new MockERC20("Void USDC", "USDC", 6);
        uint64 dl = uint64(block.timestamp + 1 days);
        uint256 v = vault.createMarket(address(s), address(u), address(0xdead), dl, dl);
        ConditionalVault.Market memory mv = vault.getMarket(v);

        s.mint(alice, 10e8 + 1);
        u.mint(alice, 300e6 + 1);
        vm.startPrank(alice);
        s.approve(address(vault), type(uint256).max);
        u.approve(address(vault), type(uint256).max);
        vault.split(v, true, 10e8 + 1);
        vault.split(v, false, 300e6 + 1);
        IERC20(mv.stockYes).transfer(bob, 3e8 + 1);
        IERC20(mv.usdcNo).transfer(bob, 100e6 + 1);
        vm.stopPrank();

        vm.warp(uint256(dl) + 7 days);
        vm.expectRevert(ConditionalVault.TooEarly.selector);
        vault.emergencyVoid(v);
        vm.expectRevert(ConditionalVault.WrongState.selector);
        vault.redeemVoid(v, true, true, 1);
        vm.warp(uint256(dl) + 7 days + 1);
        vm.prank(bob); // anyone
        vault.emergencyVoid(v);
        assertEq(uint8(vault.getMarket(v).state), uint8(ConditionalVault.State.VOID));

        vm.startPrank(alice);
        vault.merge(v, true, 2e8); // merge still works
        assertEq(s.balanceOf(alice), 2e8);
        vault.redeemVoid(v, true, true, 5e8); // even amount: exactly half
        assertEq(s.balanceOf(alice), 2e8 + 2.5e8);
        vault.redeemVoid(v, true, false, IERC20(mv.stockNo).balanceOf(alice));
        vault.redeemVoid(v, false, true, IERC20(mv.usdcYes).balanceOf(alice));
        vault.redeemVoid(v, false, false, IERC20(mv.usdcNo).balanceOf(alice));
        vm.stopPrank();
        vm.startPrank(bob);
        vault.redeemVoid(v, true, true, 3e8 + 1);
        vault.redeemVoid(v, false, false, 100e6 + 1);
        vm.stopPrank();
        assertEq(s.balanceOf(bob), 1.5e8); // (3e8 + 1) / 2, rounded down
        assertEq(u.balanceOf(bob), 50e6);

        assertEq(IERC20(mv.stockYes).totalSupply(), 0);
        assertEq(IERC20(mv.stockNo).totalSupply(), 0);
        assertEq(IERC20(mv.usdcYes).totalSupply(), 0);
        assertEq(IERC20(mv.usdcNo).totalSupply(), 0);
        assertLe(s.balanceOf(address(vault)), 2); // rounding dust only
        assertLe(u.balanceOf(address(vault)), 2);
        assertEq(s.balanceOf(alice) + s.balanceOf(bob) + s.balanceOf(address(vault)), 10e8 + 1);
    }

    /// resolve can be called only by the resolver, and only once.
    function test_resolve_onlyResolver_onlyOnce() public {
        vm.expectRevert(ConditionalVault.NotResolver.selector); // the owner cannot
        vault.resolve(id, ConditionalVault.State.YES);
        vm.prank(address(attestedResolver)); // another market's resolver cannot
        vm.expectRevert(ConditionalVault.NotResolver.selector);
        vault.resolve(id, ConditionalVault.State.YES);

        vm.startPrank(address(priceResolver));
        vm.expectRevert(ConditionalVault.BadOutcome.selector);
        vault.resolve(id, ConditionalVault.State.VOID);
        vm.expectRevert(ConditionalVault.BadOutcome.selector);
        vault.resolve(id, ConditionalVault.State.OPEN);

        vault.resolve(id, ConditionalVault.State.YES);
        vm.expectRevert(ConditionalVault.WrongState.selector);
        vault.resolve(id, ConditionalVault.State.NO);
        vm.stopPrank();
        assertEq(uint8(vault.getMarket(id).state), uint8(ConditionalVault.State.YES));
    }

    // ------------------------------------------------------------------ resolvers

    /// resolveYes rejects a round outside the time window and a round that misses the threshold;
    /// resolveNo reverts before the deadline + 1 hour.
    function test_priceResolver_rejectsBadRounds_andEarlyNo() public {
        vm.expectRevert(PriceTouchResolver.ThresholdNotMet.selector); // round 1: $50,500
        priceResolver.resolveYes(1);

        // A resolver whose deadline differs from the vault's cannot be attached.
        PriceTouchResolver wrong =
            new PriceTouchResolver(address(vault), address(feed), THRESHOLD, true, start, deadline + 1);
        uint256 other = vault.createMarket(address(stock), address(usdc), address(wrong), deadline, deadline);
        vm.expectRevert(PriceTouchResolver.WrongMarket.selector);
        wrong.init(other);

        vm.warp(deadline + 1);
        feed.pushAnswer(60_000e8); // round 2: meets the threshold, but after the deadline
        vm.expectRevert(PriceTouchResolver.RoundOutsideWindow.selector);
        priceResolver.resolveYes(2);

        // The same round is also before the start time of a later window.
        PriceTouchResolver later =
            new PriceTouchResolver(address(vault), address(feed), THRESHOLD, true, deadline + 10, deadline + 20);
        vm.expectRevert(PriceTouchResolver.RoundOutsideWindow.selector);
        later.resolveYes(2);

        vm.warp(uint256(deadline) + 1 hours - 1);
        vm.expectRevert(PriceTouchResolver.TooEarly.selector);
        priceResolver.resolveNo();

        vm.warp(uint256(deadline) + 1 hours);
        vm.prank(bob); // anyone
        priceResolver.resolveNo();
        assertEq(uint8(vault.getMarket(id).state), uint8(ConditionalVault.State.NO));
    }

    /// finalize reverts before two hours; cancel clears the proposal; NO cannot be proposed before the deadline.
    function test_attestedResolver_finalizeCancelAndNoRules() public {
        string memory url = "https://example.com/press-release";

        vm.prank(alice);
        vm.expectRevert(AttestedResolver.NotReporter.selector);
        attestedResolver.propose(true, url);

        vm.startPrank(reporter);
        vm.expectRevert(AttestedResolver.NoBeforeDeadline.selector);
        attestedResolver.propose(false, url);

        attestedResolver.propose(true, url);
        (bool active, bool yes, uint64 proposedAt, string memory source) = attestedResolver.proposal();
        assertTrue(active);
        assertTrue(yes);
        assertEq(proposedAt, block.timestamp);
        assertEq(source, url);
        vm.expectRevert(AttestedResolver.ProposalActive.selector);
        attestedResolver.propose(true, url);
        vm.stopPrank();

        vm.expectRevert(AttestedResolver.TooEarly.selector);
        attestedResolver.finalize();
        vm.warp(block.timestamp + 2 hours - 1);
        vm.expectRevert(AttestedResolver.TooEarly.selector);
        attestedResolver.finalize();

        vm.prank(reporter);
        attestedResolver.cancel();
        (active,,,) = attestedResolver.proposal();
        assertFalse(active);
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(AttestedResolver.NoActiveProposal.selector);
        attestedResolver.finalize();
        assertEq(uint8(vault.getMarket(id2).state), uint8(ConditionalVault.State.OPEN));

        vm.prank(reporter);
        attestedResolver.propose(true, url);
        vm.warp(block.timestamp + 2 hours);
        vm.prank(bob); // anyone
        attestedResolver.finalize();
        assertEq(uint8(vault.getMarket(id2).state), uint8(ConditionalVault.State.YES));

        vm.prank(reporter);
        vm.expectRevert(AttestedResolver.NoActiveProposal.selector);
        attestedResolver.cancel();
    }

    // ------------------------------------------------------------------ hook

    /// A pool cannot be initialized with this hook unless it is registered; registerPool is owner-only
    /// and reverts for tokens that are not that market's.
    function test_hook_onlyRegisteredPools_andRegisterGuards() public {
        MockERC20 a = new MockERC20("A", "A", 8);
        MockERC20 b = new MockERC20("B", "B", 6);
        PoolKey memory rogue = _poolKey(address(a), address(b), address(hook));
        uint160 price = _sqrtPriceX96(address(a) < address(b), PRICE8);

        vm.expectRevert(_hookRevert(IHooks.beforeInitialize.selector, UnlessGuardHook.PoolNotRegistered.selector));
        poolManager.initialize(rogue, price);

        // The market's own tokens under other pool parameters are a different, unregistered pool.
        PoolKey memory market1Key = hook.poolKey(id, true);
        PoolKey memory otherFee = hook.poolKey(id, true);
        otherFee.fee = 3000;
        otherFee.tickSpacing = 60;
        vm.expectRevert(_hookRevert(IHooks.beforeInitialize.selector, UnlessGuardHook.PoolNotRegistered.selector));
        poolManager.initialize(otherFee, price);

        // A fresh market with nothing registered yet.
        uint256 fresh = vault.createMarket(address(stock), address(usdc), address(0xdead), deadline, deadline);
        ConditionalVault.Market memory mf = vault.getMarket(fresh);
        PoolKey memory yesKey = _poolKey(mf.stockYes, mf.usdcYes, address(hook));
        vm.expectRevert(UnlessGuardHook.PoolNotRegistered.selector);
        hook.poolKey(fresh, true);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        hook.registerPool(yesKey, fresh, true);

        vm.expectRevert(UnlessGuardHook.WrongTokens.selector); // not that market's tokens
        hook.registerPool(rogue, fresh, true);
        vm.expectRevert(UnlessGuardHook.WrongTokens.selector); // the YES pair on the NO side
        hook.registerPool(yesKey, fresh, false);
        vm.expectRevert(UnlessGuardHook.WrongTokens.selector); // another market's pair
        hook.registerPool(market1Key, fresh, true);
        vm.expectRevert(UnlessGuardHook.UnknownMarket.selector);
        hook.registerPool(yesKey, 999, true);
        PoolKey memory otherHook = _poolKey(mf.stockYes, mf.usdcYes, address(0xBEEF));
        vm.expectRevert(BaseHook.InvalidPool.selector); // key.hooks is not this hook
        hook.registerPool(otherHook, fresh, true);

        hook.registerPool(yesKey, fresh, true);
        vm.expectRevert(UnlessGuardHook.AlreadyRegistered.selector);
        hook.registerPool(yesKey, fresh, true);

        // A registered pool is opened by the owner only: nobody else can choose its opening price.
        vm.prank(alice);
        vm.expectRevert(
            _hookRevert(
                IHooks.beforeInitialize.selector,
                abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice)
            )
        );
        poolManager.initialize(yesKey, _sqrtPriceX96(mf.stockYes < mf.usdcYes, 100 * PRICE8));
        poolManager.initialize(yesKey, _sqrtPriceX96(mf.stockYes < mf.usdcYes, PRICE8)); // now it initializes
        (uint160 opened,,,) = poolManager.getSlot0(yesKey.toId());
        assertEq(opened, _sqrtPriceX96(mf.stockYes < mf.usdcYes, PRICE8));
    }

    /// Swaps and new liquidity revert after the freeze; removing liquidity still succeeds.
    function test_afterFreeze_swapsAndNewLiquidityRevert_removalSucceeds() public {
        // Conditional tokens held from before the freeze, so the pool itself is what refuses.
        stock.mint(address(this), 1e8);
        usdc.mint(address(this), 100e6);
        vault.split(id, true, 1e8);
        vault.split(id, false, 100e6);
        PoolKey memory key = hook.poolKey(id, true);
        _approvePositionManager(m.stockYes);
        _approvePositionManager(m.usdcYes);

        // Before the freeze both work.
        _directSwap(key, m.usdcYes, 10e6);
        _increase(key, yesTokenId, 1e6);

        vm.warp(deadline); // freeze time reached
        assertFalse(vault.isTradable(id));

        vm.expectRevert(_hookRevert(IHooks.beforeSwap.selector, UnlessGuardHook.MarketNotTradable.selector));
        this.directSwap(key, m.usdcYes, 10e6);
        vm.expectRevert(_hookRevert(IHooks.beforeAddLiquidity.selector, UnlessGuardHook.MarketNotTradable.selector));
        this.increase(key, yesTokenId, 1e6);
        vm.prank(alice);
        vm.expectRevert(ConditionalVault.NotTradable.selector);
        router.buyStockIf(id, true, 10e6, 0, block.timestamp);
        (int24 yesTick, int24 noTick) = _poolTicks(hook, id);
        vm.prank(alice);
        vm.expectRevert(ConditionalVault.NotTradable.selector);
        router.seedDualLiquidity(id, 1e8, 69e6, yesTick, noTick, 100);

        uint256 stockYesBefore = IERC20(m.stockYes).balanceOf(address(this));
        uint256 usdcYesBefore = IERC20(m.usdcYes).balanceOf(address(this));
        _decrease(key, yesTokenId, positionManager.getPositionLiquidity(yesTokenId), address(this));
        assertEq(positionManager.getPositionLiquidity(yesTokenId), 0);
        assertGt(IERC20(m.stockYes).balanceOf(address(this)), stockYesBefore);
        assertGt(IERC20(m.usdcYes).balanceOf(address(this)), usdcYesBefore);

        // While OPEN, matched pairs still merge back to collateral after the freeze.
        vault.merge(id, true, 1e8);
    }

    /// The CausalPriceUpdated event carries a non-zero price and tick, and twapTick changes after two
    /// swaps in different blocks.
    function test_causalPriceUpdated_nonZero_andTwapChanges() public {
        PoolId pid = hook.poolKey(id, true).toId();
        (, int24 openingTick,,) = poolManager.getSlot0(pid);
        int24 twapBefore = hook.twapTick(pid, 900);
        assertEq(twapBefore, openingTick); // no swap yet: the average is the opening tick

        vm.recordLogs();
        vm.prank(alice);
        router.buyStockIf(id, true, 500e6, 0, block.timestamp);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        bool found;
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter != address(hook) || logs[i].topics[0] != UnlessGuardHook.CausalPriceUpdated.selector) {
                continue;
            }
            (uint160 sqrtPriceX96, int24 tick, uint256 timestamp) = abi.decode(logs[i].data, (uint160, int24, uint256));
            (uint160 poolPrice, int24 poolTick,,) = poolManager.getSlot0(pid);
            assertEq(uint256(logs[i].topics[1]), id);
            assertEq(uint256(logs[i].topics[2]), 1); // isYesPool
            assertTrue(sqrtPriceX96 != 0 && tick != 0);
            assertEq(sqrtPriceX96, poolPrice); // the real pool price after the swap
            assertEq(tick, poolTick);
            assertEq(timestamp, block.timestamp);
            assertTrue(tick != openingTick);
            found = true;
        }
        assertTrue(found, "CausalPriceUpdated not emitted");

        vm.roll(block.number + 1);
        vm.warp(block.timestamp + 60);
        vm.prank(alice);
        router.buyStockIf(id, true, 500e6, 0, block.timestamp);

        vm.roll(block.number + 1);
        vm.warp(block.timestamp + 60);
        int24 twapAfter = hook.twapTick(pid, 900);
        (, int24 tickNow,,) = poolManager.getSlot0(pid);
        assertTrue(twapAfter != twapBefore);
        // The average sits between the opening tick and the current one.
        assertTrue(
            openingTick < tickNow
                ? (twapAfter > openingTick && twapAfter < tickNow)
                : (twapAfter < openingTick && twapAfter > tickNow)
        );
        assertEq(hook.twapTick(pid, 0), tickNow); // a zero window is the current tick

        // A window that starts between two observations uses the exact accumulator value at its start.
        vm.warp(block.timestamp + 3600);
        assertEq(hook.twapTick(pid, 900), tickNow); // price unchanged for the whole window
    }

    // ------------------------------------------------------------------ router

    /// unlockCallback rejects any caller other than PoolManager.
    function test_unlockCallback_rejectsNonPoolManager() public {
        bytes memory data = abi.encode(id, true, m.usdcYes, uint256(1e6), alice);
        vm.expectRevert(UnlessRouter.NotPoolManager.selector);
        router.unlockCallback(data);
        vm.prank(alice);
        vm.expectRevert(UnlessRouter.NotPoolManager.selector);
        router.unlockCallback(data);
    }

    /// After buyStockIf, the user holds at least minStockOut of the stock token and usdcIn of the
    /// opposite side's USDC token, and the router's balances are zero.
    function test_buyStockIf_userHoldsStockAndOppositeUsdc_routerEmpty() public {
        uint256 usdcIn = 10e6;
        uint256 minStockOut = 0.144e8; // 10 / 69.04 = 0.1448 before the fee and price impact

        vm.startPrank(alice);
        uint256 out = router.buyStockIf(id, true, usdcIn, minStockOut, block.timestamp);
        assertGe(out, minStockOut);
        assertLt(out, 0.1449e8);
        assertEq(IERC20(m.stockYes).balanceOf(alice), out);
        assertEq(IERC20(m.usdcNo).balanceOf(alice), usdcIn);
        assertEq(IERC20(m.usdcYes).balanceOf(alice), 0);
        assertEq(IERC20(m.stockNo).balanceOf(alice), 0);
        assertEq(usdc.balanceOf(alice), 10_000e6 - usdcIn);
        _assertRouterEmpty();

        // The NO side mirrors it.
        out = router.buyStockIf(id, false, usdcIn, minStockOut, block.timestamp);
        assertEq(IERC20(m.stockNo).balanceOf(alice), out);
        assertEq(IERC20(m.usdcYes).balanceOf(alice), usdcIn);
        _assertRouterEmpty();

        vm.expectRevert(UnlessRouter.Slippage.selector);
        router.buyStockIf(id, true, usdcIn, 0.15e8, block.timestamp);
        vm.expectRevert(UnlessRouter.Expired.selector);
        router.buyStockIf(id, true, usdcIn, 0, block.timestamp - 1);
        vm.stopPrank();
    }

    /// sellStockIf passes the mirror test.
    function test_sellStockIf_userHoldsUsdcAndOppositeStock_routerEmpty() public {
        uint256 stockIn = 1e8;
        uint256 minUsdcOut = 68.5e6; // 69.04 before the fee and price impact

        vm.startPrank(bob);
        uint256 out = router.sellStockIf(id, true, stockIn, minUsdcOut, block.timestamp);
        assertGe(out, minUsdcOut);
        assertLt(out, 69.04e6);
        assertEq(IERC20(m.usdcYes).balanceOf(bob), out);
        assertEq(IERC20(m.stockNo).balanceOf(bob), stockIn);
        assertEq(IERC20(m.stockYes).balanceOf(bob), 0);
        assertEq(IERC20(m.usdcNo).balanceOf(bob), 0);
        assertEq(stock.balanceOf(bob), 100e8 - stockIn);
        _assertRouterEmpty();

        out = router.sellStockIf(id, false, stockIn, minUsdcOut, block.timestamp);
        assertEq(IERC20(m.usdcNo).balanceOf(bob), out);
        assertEq(IERC20(m.stockYes).balanceOf(bob), stockIn);
        _assertRouterEmpty();

        vm.expectRevert(UnlessRouter.Slippage.selector);
        router.sellStockIf(id, true, stockIn, 70e6, block.timestamp);
        vm.expectRevert(UnlessRouter.Expired.selector);
        router.sellStockIf(id, true, stockIn, 0, block.timestamp - 1);
        vm.stopPrank();
    }

    /// A buyer whose outcome goes the other way redeems usdcIn USDC.
    function test_buyerOnLosingSide_redeemsUsdcIn() public {
        uint256 usdcIn = 10e6;
        vm.prank(alice);
        router.buyStockIf(id, true, usdcIn, 0, block.timestamp);
        assertEq(usdc.balanceOf(alice), 10_000e6 - usdcIn);

        _resolveNo();

        vm.startPrank(alice);
        vault.redeem(id, false, usdcIn);
        assertEq(usdc.balanceOf(alice), 10_000e6);
        vm.expectRevert(); // the stock-YES she bought is worth nothing
        vault.redeem(id, true, 1);
        vm.stopPrank();
    }

    /// seedDualLiquidity reverts when either pool's price is further from the ticks the caller read than
    /// the caller allows, so a trade placed just ahead of it cannot choose the price liquidity is added at.
    function test_seedDualLiquidity_revertsWhenAPoolPriceMoved() public {
        (int24 yesTick, int24 noTick) = _poolTicks(hook, id);

        // A buy ahead of the provider moves the YES pool by about 4%, some 400 ticks.
        vm.prank(alice);
        router.buyStockIf(id, true, 1_000e6, 0, block.timestamp);
        (int24 yesAfter,) = _poolTicks(hook, id);
        int24 moved = yesAfter > yesTick ? yesAfter - yesTick : yesTick - yesAfter;
        assertGt(moved, 300);

        uint256 stockBefore = stock.balanceOf(bob);
        uint256 usdcBefore = usdc.balanceOf(bob);
        vm.startPrank(bob);
        vm.expectRevert(UnlessRouter.PriceMoved.selector);
        router.seedDualLiquidity(id, 10e8, 690.4e6, yesTick, noTick, 100);
        vm.expectRevert(UnlessRouter.PriceMoved.selector); // one tick short of the move
        router.seedDualLiquidity(id, 10e8, 690.4e6, yesTick, noTick, uint24(moved) - 1);
        vm.expectRevert(UnlessRouter.PriceMoved.selector); // the NO pool is checked too, in both directions
        router.seedDualLiquidity(id, 10e8, 690.4e6, yesAfter, noTick + 101, 100);
        vm.expectRevert(UnlessRouter.PriceMoved.selector);
        router.seedDualLiquidity(id, 10e8, 690.4e6, yesAfter, noTick - 101, 100);
        assertEq(stock.balanceOf(bob), stockBefore); // a revert takes nothing
        assertEq(usdc.balanceOf(bob), usdcBefore);

        // Exactly at the bound, and with the ticks read again, it goes through.
        router.seedDualLiquidity(id, 10e8, 690.4e6, yesTick, noTick, uint24(moved));
        router.seedDualLiquidity(id, 10e8, 690.4e6, yesAfter, noTick, 0);
        vm.stopPrank();
        _assertRouterEmpty();
    }

    /// After seedDualLiquidity, the provider can remove liquidity from the winning pool and redeem both collaterals.
    function test_seedDualLiquidity_providerExitsWinningPool_andRedeemsBoth() public {
        uint256 stockIn = 10e8;
        uint256 usdcIn = 690.4e6;
        (uint256 yesId, uint256 noId) = _seed(bob, stockIn, usdcIn);
        assertEq(IERC721(address(positionManager)).ownerOf(yesId), bob);
        assertEq(IERC721(address(positionManager)).ownerOf(noId), bob);
        assertGt(positionManager.getPositionLiquidity(yesId), 0);
        assertGt(positionManager.getPositionLiquidity(noId), 0);
        _assertRouterEmpty();
        // Whatever the pools did not take came back as conditional tokens: nothing is lost.
        assertLe(IERC20(m.stockYes).balanceOf(bob), 1e4);
        assertLe(IERC20(m.usdcYes).balanceOf(bob), 1e4);

        vm.prank(alice);
        router.buyStockIf(id, true, 200e6, 0, block.timestamp); // some trading, fees to providers

        _resolveYes();

        PoolKey memory key = hook.poolKey(id, true);
        uint128 liquidity = positionManager.getPositionLiquidity(yesId);
        vm.prank(bob);
        _decrease(key, yesId, liquidity, bob);
        uint256 stockYes = IERC20(m.stockYes).balanceOf(bob);
        uint256 usdcYes = IERC20(m.usdcYes).balanceOf(bob);
        assertGt(stockYes, 9e8);
        assertGt(usdcYes, 690e6);

        uint256 stockBefore = stock.balanceOf(bob);
        uint256 usdcBefore = usdc.balanceOf(bob);
        vm.startPrank(bob);
        vault.redeem(id, true, stockYes);
        vault.redeem(id, false, usdcYes);
        vm.stopPrank();
        assertEq(stock.balanceOf(bob), stockBefore + stockYes);
        assertEq(usdc.balanceOf(bob), usdcBefore + usdcYes);
    }

    // ------------------------------------------------------------------ helpers

    function _fund(address who, uint256 stockAmount, uint256 usdcAmount) private {
        stock.mint(who, stockAmount);
        usdc.mint(who, usdcAmount);
        vm.startPrank(who);
        stock.approve(address(router), type(uint256).max);
        usdc.approve(address(router), type(uint256).max);
        stock.approve(address(vault), type(uint256).max);
        usdc.approve(address(vault), type(uint256).max);
        vm.stopPrank();
    }

    function _splitAndGiveNoSideToBob(uint256 stockAmount, uint256 usdcAmount) private {
        vm.startPrank(alice);
        vault.split(id, true, stockAmount);
        vault.split(id, false, usdcAmount);
        IERC20(m.stockNo).transfer(bob, stockAmount);
        IERC20(m.usdcNo).transfer(bob, usdcAmount);
        vm.stopPrank();
    }

    function _resolveYes() private {
        vm.warp(block.timestamp + 1 hours);
        feed.pushAnswer(THRESHOLD); // a round inside the window that meets the threshold
        (uint80 roundId,,,,) = feed.latestRoundData();
        vm.prank(bob); // anyone
        priceResolver.resolveYes(roundId);
    }

    function _resolveNo() private {
        vm.warp(uint256(deadline) + 1 hours);
        priceResolver.resolveNo();
    }

    function _assertSolvent() private view {
        ConditionalVault.Market memory m2 = vault.getMarket(id2);
        uint256 stockSupply = IERC20(m.stockYes).totalSupply() + IERC20(m2.stockYes).totalSupply();
        uint256 usdcSupply = IERC20(m.usdcYes).totalSupply() + IERC20(m2.usdcYes).totalSupply();
        assertEq(IERC20(m.stockYes).totalSupply(), IERC20(m.stockNo).totalSupply());
        assertEq(IERC20(m.usdcYes).totalSupply(), IERC20(m.usdcNo).totalSupply());
        assertEq(IERC20(m2.stockYes).totalSupply(), IERC20(m2.stockNo).totalSupply());
        assertEq(IERC20(m2.usdcYes).totalSupply(), IERC20(m2.usdcNo).totalSupply());
        assertGe(stock.balanceOf(address(vault)), stockSupply);
        assertGe(usdc.balanceOf(address(vault)), usdcSupply);
    }

    function _assertRouterEmpty() private view {
        address r = address(router);
        assertEq(stock.balanceOf(r), 0);
        assertEq(usdc.balanceOf(r), 0);
        assertEq(IERC20(m.stockYes).balanceOf(r), 0);
        assertEq(IERC20(m.stockNo).balanceOf(r), 0);
        assertEq(IERC20(m.usdcYes).balanceOf(r), 0);
        assertEq(IERC20(m.usdcNo).balanceOf(r), 0);
    }

    /// @dev PoolManager wraps a hook's revert (ERC-7751).
    function _hookRevert(bytes4 hookFunction, bytes4 reason) private view returns (bytes memory) {
        return _hookRevert(hookFunction, abi.encodeWithSelector(reason));
    }

    function _hookRevert(bytes4 hookFunction, bytes memory reason) private view returns (bytes memory) {
        return abi.encodeWithSelector(
            CustomRevert.WrappedError.selector,
            address(hook),
            hookFunction,
            reason,
            abi.encodeWithSelector(Hooks.HookCallFailed.selector)
        );
    }

    /// @dev seedDualLiquidity in market `id` at the pools' current prices, within 1%.
    function _seed(address provider, uint256 stockAmount, uint256 usdcAmount) private returns (uint256, uint256) {
        (int24 yesTick, int24 noTick) = _poolTicks(hook, id);
        vm.prank(provider);
        return router.seedDualLiquidity(id, stockAmount, usdcAmount, yesTick, noTick, 100);
    }

    // Direct pool access, bypassing the router, so the hook's own guards are what the tests exercise.

    function _approvePositionManager(address token) private {
        IERC20(token).approve(address(permit2), type(uint256).max);
        permit2.approve(token, address(positionManager), type(uint160).max, type(uint48).max);
    }

    function directSwap(PoolKey memory key, address tokenIn, uint256 amountIn) external {
        _directSwap(key, tokenIn, amountIn);
    }

    function _directSwap(PoolKey memory key, address tokenIn, uint256 amountIn) private {
        poolManager.unlock(abi.encode(key, tokenIn, amountIn));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(poolManager));
        (PoolKey memory key, address tokenIn, uint256 amountIn) = abi.decode(data, (PoolKey, address, uint256));
        bool zeroForOne = Currency.unwrap(key.currency0) == tokenIn;
        BalanceDelta delta = poolManager.swap(
            key,
            SwapParams(
                zeroForOne, -int256(amountIn), zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            ),
            ""
        );
        poolManager.sync(zeroForOne ? key.currency0 : key.currency1);
        IERC20(tokenIn).transfer(address(poolManager), amountIn);
        poolManager.settle();
        poolManager.take(
            zeroForOne ? key.currency1 : key.currency0,
            address(this),
            uint128(zeroForOne ? delta.amount1() : delta.amount0())
        );
        return "";
    }

    function increase(PoolKey memory key, uint256 tokenId, uint256 liquidity) external {
        _increase(key, tokenId, liquidity);
    }

    function _increase(PoolKey memory key, uint256 tokenId, uint256 liquidity) private {
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(tokenId, liquidity, type(uint128).max, type(uint128).max, bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1);
        positionManager.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.INCREASE_LIQUIDITY), uint8(Actions.SETTLE_PAIR)), params),
            block.timestamp
        );
    }

    /// @dev The caller (or the pranked address) must own the position.
    function _decrease(PoolKey memory key, uint256 tokenId, uint256 liquidity, address recipient) private {
        bytes[] memory params = new bytes[](2);
        params[0] = abi.encode(tokenId, liquidity, uint128(0), uint128(0), bytes(""));
        params[1] = abi.encode(key.currency0, key.currency1, recipient);
        positionManager.modifyLiquidities(
            abi.encode(abi.encodePacked(uint8(Actions.DECREASE_LIQUIDITY), uint8(Actions.TAKE_PAIR)), params),
            block.timestamp
        );
    }
}

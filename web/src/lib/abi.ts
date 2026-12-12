import { parseAbi } from "viem";

const poolKey =
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }";

// Custom errors of every Unless contract (and v4's hook wrapper), added to each ABI the app writes
// through, so a revert anywhere inside a call decodes to a name. Checked by abi.test.ts.
const errors = [
  "error NotTradable()",
  "error WrongState()",
  "error TooEarly()",
  "error UnknownMarket()",
  "error MarketNotTradable()",
  "error Expired()",
  "error Slippage()",
  "error PriceMoved()",
  "error RoundOutsideWindow()",
  "error ThresholdNotMet()",
  "error NotReporter()",
  "error ProposalActive()",
  "error NoActiveProposal()",
  "error NoBeforeDeadline()",
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  // Uniswap v4 wraps a hook's revert in this; `reason` starts with the hook's own error selector.
  "error WrappedError(address target, bytes4 selector, bytes reason, bytes details)",
] as const;

export const vaultAbi = parseAbi([
  ...errors,
  "struct Market { address stock; address usdc; address stockYes; address stockNo; address usdcYes; address usdcNo; address resolver; uint64 freezeTime; uint64 deadline; uint8 state; }",
  "function marketCount() view returns (uint256)",
  "function getMarket(uint256 id) view returns (Market)",
  "function isTradable(uint256 id) view returns (bool)",
  "function split(uint256 id, bool isStock, uint256 amount)",
  "function merge(uint256 id, bool isStock, uint256 amount)",
  "function emergencyVoid(uint256 id)",
  "function redeem(uint256 id, bool isStock, uint256 amount)",
  "function redeemVoid(uint256 id, bool isStock, bool isYesToken, uint256 amount)",
]);

export const hookAbi = parseAbi([
  poolKey,
  "function poolKey(uint256 marketId, bool isYesPool) view returns (PoolKey)",
  "function twapTick(bytes32 poolId, uint32 window) view returns (int24)",
  "event CausalPriceUpdated(uint256 indexed marketId, bool indexed isYesPool, uint160 sqrtPriceX96, int24 tick, uint256 timestamp)",
]);

export const routerAbi = parseAbi([
  ...errors,
  "function buyStockIf(uint256 id, bool onYes, uint256 usdcIn, uint256 minStockOut, uint256 deadline) returns (uint256 stockOut)",
  "function sellStockIf(uint256 id, bool onYes, uint256 stockIn, uint256 minUsdcOut, uint256 deadline) returns (uint256 usdcOut)",
  "function seedDualLiquidity(uint256 id, uint256 stockAmount, uint256 usdcAmount, int24 yesTick, int24 noTick, uint24 maxTickMove) returns (uint256 yesTokenId, uint256 noTokenId)",
  "event LiquiditySeeded(uint256 indexed id, address indexed provider, uint256 yesTokenId, uint256 noTokenId)",
]);

export const priceResolverAbi = parseAbi([
  ...errors,
  "function feed() view returns (address)",
  "function threshold() view returns (int256)",
  "function above() view returns (bool)",
  "function startTime() view returns (uint64)",
  "function deadline() view returns (uint64)",
  "function resolveYes(uint80 roundId)",
  "function resolveNo()",
]);

export const attestedResolverAbi = parseAbi([
  ...errors,
  "function reporter() view returns (address)",
  "function deadline() view returns (uint64)",
  "function proposal() view returns (bool active, bool yes, uint64 proposedAt, string sourceUrl)",
  "function propose(bool yes, string sourceUrl)",
  "function cancel()",
  "function finalize()",
]);

export const erc20Abi = parseAbi([
  ...errors,
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  // Coinbase stock tokens: balances stay raw; only this multiplier changes on a split or dividend.
  "function uiMultiplier() view returns (uint256)",
  // Sandbox mock tokens only.
  "function mint(address to, uint256 amount)",
]);

export const feedAbi = parseAbi([
  "function decimals() view returns (uint8)",
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function getRoundData(uint80 roundId) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  // Sandbox mock feed only.
  "function pushAnswer(int256 answer)",
]);

export const stateViewAbi = parseAbi([
  "function getSlot0(bytes32 poolId) view returns (uint160 sqrtPriceX96, int24 tick, uint24 protocolFee, uint24 lpFee)",
  "function getLiquidity(bytes32 poolId) view returns (uint128)",
  "function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)",
  "function getFeeGrowthInside(bytes32 poolId, int24 tickLower, int24 tickUpper) view returns (uint256 feeGrowthInside0X128, uint256 feeGrowthInside1X128)",
]);

export const quoterAbi = parseAbi([
  poolKey,
  "struct QuoteExactSingleParams { PoolKey poolKey; bool zeroForOne; uint128 exactAmount; bytes hookData; }",
  "function quoteExactInputSingle(QuoteExactSingleParams params) returns (uint256 amountOut, uint256 gasEstimate)",
]);

export const positionManagerAbi = parseAbi([
  ...errors,
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)",
  "function modifyLiquidities(bytes unlockData, uint256 deadline) payable",
]);

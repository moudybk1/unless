// Price math from document 02, "Causal Impact Card".
// Stock tokens have 8 decimals and USDC has 6, so one raw price unit is worth 10^(8-6) = 100.

export const STOCK_DECIMALS = 8;
export const USDC_DECIMALS = 6;
const DECIMAL_FACTOR = 10 ** (STOCK_DECIMALS - USDC_DECIMALS);
const Q96 = 2 ** 96;

/** Raw price = raw units of currency1 per one raw unit of currency0. */
export function sqrtPriceX96ToRaw(sqrtPriceX96: bigint): number {
  const s = Number(sqrtPriceX96) / Q96;
  return s * s;
}

export function tickToRaw(tick: number): number {
  return 1.0001 ** tick;
}

/** USD per share. If the USDC-side token is currency0 the raw price is inverted. */
export function rawToUsd(raw: number, stockIsCurrency0: boolean): number {
  if (raw === 0) return 0;
  return (stockIsCurrency0 ? raw : 1 / raw) * DECIMAL_FACTOR;
}

/**
 * Reserves of a pool whose liquidity is all full-range: x = L / sqrtP, y = L * sqrtP.
 * Used for the 2% trade cap; an estimate, not a quote.
 */
export function fullRangeReserves(liquidity: bigint, sqrtPriceX96: bigint) {
  if (sqrtPriceX96 === 0n) return { reserve0: 0n, reserve1: 0n };
  const q96 = 1n << 96n;
  return {
    reserve0: (liquidity * q96) / sqrtPriceX96,
    reserve1: (liquidity * sqrtPriceX96) / q96,
  };
}

/** Trade cap: 2% of the pool's reserve on the input side. */
export function tradeCap(inputReserve: bigint): bigint {
  return inputReserve / 50n;
}

/** minOut = quote minus a 1% tolerance. */
export function minOut(quote: bigint): bigint {
  return (quote * 99n) / 100n;
}

/** Fees owed to a position: (feeGrowthInside now - at last touch) * liquidity / 2^128, in uint256 wraparound. */
export function feesOwed(growthNow: bigint, growthLast: bigint, liquidity: bigint): bigint {
  const delta = (growthNow - growthLast) & ((1n << 256n) - 1n);
  return (delta * liquidity) >> 128n;
}

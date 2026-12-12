// Coinbase's public Tokenized Stocks API (GET https://api.coinbase.com/v1/tokenized-stocks).
export type TokenRow = {
  contract_address: string;
  multiplier?: number;
  nav_price?: number;
  nav_price_updated_at?: string;
};
export type TokenData = { navPrice: number | null; navUpdatedAt: number | null; multiplier: number | null };

/** Keeps the rows for the wanted token addresses (lower-case address -> symbol), keyed by symbol. */
export function pickTokenData(rows: TokenRow[], want: Map<string, string>): Record<string, TokenData> {
  const out: Record<string, TokenData> = {};
  for (const t of rows) {
    const symbol = want.get(t.contract_address.toLowerCase());
    if (!symbol) continue;
    // A missing or zero nav_price, or one with no timestamp, is not a usable price.
    const at = t.nav_price && t.nav_price_updated_at ? Date.parse(t.nav_price_updated_at) : NaN;
    const ok = Number.isFinite(at);
    out[symbol] = {
      navPrice: ok ? t.nav_price! : null,
      navUpdatedAt: ok ? Math.floor(at / 1000) : null,
      multiplier: t.multiplier ?? null,
    };
  }
  return out;
}

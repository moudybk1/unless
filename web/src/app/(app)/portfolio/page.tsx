"use client";

import Link from "next/link";
import { formatUnits } from "viem";
import { useConnection } from "wagmi";
import { PageHead, SideChoice, WithMarkets, page } from "@/components/app";
import { StatusBadge, marketStatus } from "@/components/ImpactCard";
import { Journey, useJourney } from "@/components/journey";
import { ActionGate, TxStatus } from "@/components/ui";
import { vaultAbi } from "@/lib/abi";
import { deployment } from "@/lib/chain";
import { amount, usd } from "@/lib/format";
import { useBalances, useChainNow, useImpact, usePositions, useTx } from "@/lib/hooks";
import { marketMeta } from "@/lib/markets";
import { STOCK_DECIMALS, USDC_DECIMALS } from "@/lib/math";
import type { MarketView, Position } from "@/lib/reads";

function MarketHoldings({ market: m }: { market: MarketView }) {
  const meta = marketMeta(m.id)!;
  const now = useChainNow();
  const { data: bal } = useBalances(m);
  const { data: impact } = useImpact(m);
  const { data: positions } = usePositions(m, impact);
  const tx = useTx();
  const s = m.symbol;
  const shares = (v: bigint) => Number(formatUnits(v, STOCK_DECIMALS));
  const dollars = (v: bigint) => Number(formatUnits(v, USDC_DECIMALS));

  // Value of each token under each outcome: the winning side redeems 1:1, the losing side is worth nothing.
  const rows = bal
    ? [
        { label: `${s}-YES`, bal: bal.stockYes, dec: STOCK_DECIMALS, isStock: true, isYes: true, ifYes: impact ? shares(bal.stockYes) * impact.yes.price : null, ifNo: 0 },
        { label: `${s}-NO`, bal: bal.stockNo, dec: STOCK_DECIMALS, isStock: true, isYes: false, ifYes: 0, ifNo: impact ? shares(bal.stockNo) * impact.no.price : null },
        { label: "USDC-YES", bal: bal.usdcYes, dec: USDC_DECIMALS, isStock: false, isYes: true, ifYes: dollars(bal.usdcYes), ifNo: 0 },
        { label: "USDC-NO", bal: bal.usdcNo, dec: USDC_DECIMALS, isStock: false, isYes: false, ifYes: 0, ifNo: dollars(bal.usdcNo) },
      ]
    : [];
  // A liquidity position holds one side's stock and USDC tokens, plus the fees it has not collected.
  const lp = (positions ?? []).filter((p) => p.liquidity > 0n);
  const lpValue = (p: Position) => {
    const price = p.isYes ? impact?.yes.price : impact?.no.price;
    const v = price === undefined ? null : shares(p.stockAmount + p.stockFees) * price + dollars(p.usdcAmount + p.usdcFees);
    return p.isYes ? { ifYes: v, ifNo: 0 } : { ifYes: 0, ifNo: v };
  };
  const total = (k: "ifYes" | "ifNo") => {
    const all = [...rows.map((r) => r[k]), ...lp.map((p) => lpValue(p)[k])];
    return all.some((v) => v === null) ? null : all.reduce<number>((a, v) => a + (v ?? 0), 0);
  };
  const holdsAny = rows.some((r) => r.bal > 0n) || lp.length > 0;
  const vault = { address: deployment.vault, abi: vaultAbi } as const;

  // Once the outcome is set: what each balance pays out, in real collateral.
  const payout = (r: (typeof rows)[number]) =>
    m.state === 3 ? r.bal / 2n : (m.state === 1) === r.isYes ? r.bal : 0n;
  const settled = m.state !== 0;
  const redeemable = settled ? rows.filter((r) => payout(r) > 0n) : [];

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 p-5 sm:p-6">
        <div>
          <h2 className="text-[2rem] leading-none tracking-[-0.03em]">
            <Link href={`/markets/${m.id}`} className="hover:underline">
              {s}
            </Link>
          </h2>
          <p className="mt-2 text-sm text-ink-2">{meta.shortQuestion}</p>
        </div>
        <span className="[&_.badge]:border-line [&_.badge]:text-ink">
          <StatusBadge market={m} now={now} />
        </span>
      </header>
      {!bal ? (
        <div className="border-t border-line-soft p-5 sm:px-6">
          <div className="skeleton h-24" aria-busy="true" aria-label="Reading balances" />
        </div>
      ) : !holdsAny ? (
        <p className="border-t border-line-soft p-5 text-sm text-ink-2 sm:px-6">
          You hold no conditional tokens in this market.{" "}
          {m.state === 0 && (
            <Link href={`/markets/${m.id}/trade`} className="font-medium text-cobalt underline">
              Trade {s}
            </Link>
          )}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-y border-line-soft text-left font-mono text-[11px] uppercase tracking-[0.12em] text-ink-2">
                <th className="px-5 py-3 font-medium sm:px-6">Token</th>
                <th className="px-3 py-3 text-right font-medium">Balance</th>
                {settled ? (
                  <th className="px-5 py-3 text-right font-medium sm:px-6">Redeems for</th>
                ) : (
                  <>
                    <th className="px-3 py-3 text-right font-medium">Value if YES</th>
                    <th className="px-5 py-3 text-right font-medium sm:px-6">Value if NO</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {rows.map((r) => (
                <tr key={r.label}>
                  <td className="px-5 py-3 font-display font-semibold sm:px-6">{r.label}</td>
                  <td className="num px-3 py-3 text-right">{amount(r.bal, r.dec, r.dec === 8 ? 6 : 2)}</td>
                  {settled ? (
                    <td className="num px-5 py-3 text-right sm:px-6">
                      {amount(payout(r), r.dec, r.dec === 8 ? 6 : 2)} {r.isStock ? s : "USDC"}
                    </td>
                  ) : (
                    <>
                      <td className="num px-3 py-3 text-right">{usd(r.ifYes)}</td>
                      <td className="num px-5 py-3 text-right sm:px-6">{usd(r.ifNo)}</td>
                    </>
                  )}
                </tr>
              ))}
              {lp.map((p) => {
                const side = p.isYes ? "YES" : "NO";
                const v = lpValue(p);
                return (
                  <tr key={p.tokenId.toString()}>
                    <td className="px-5 py-3 sm:px-6">
                      <span className="font-display font-semibold">{side} pool liquidity</span>
                      <span className="num ml-2 text-xs text-ink-2">#{p.tokenId.toString()}</span>
                    </td>
                    <td className="num px-3 py-3 text-right">
                      {amount(p.stockAmount, STOCK_DECIMALS, 6)} + {amount(p.usdcAmount, USDC_DECIMALS, 2)}
                    </td>
                    {settled ? (
                      <td className="px-5 py-3 text-right sm:px-6">
                        {m.state !== 3 && (m.state === 1) !== p.isYes ? (
                          // The losing side's tokens redeem for nothing, so there is nothing to remove it for.
                          <span className="text-ink-2">Nothing, {side} lost</span>
                        ) : (
                          <Link href={`/markets/${m.id}/liquidity`} className="font-medium text-cobalt underline">
                            Remove it first
                          </Link>
                        )}
                      </td>
                    ) : (
                      <>
                        <td className="num px-3 py-3 text-right">{usd(v.ifYes)}</td>
                        <td className="num px-5 py-3 text-right sm:px-6">{usd(v.ifNo)}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {!settled && (
              <tfoot>
                <tr className="border-t border-line font-semibold">
                  <td className="px-5 py-3 sm:px-6">Total</td>
                  <td />
                  <td className="num px-3 py-3 text-right">{usd(total("ifYes"))}</td>
                  <td className="num px-5 py-3 text-right sm:px-6">{usd(total("ifNo"))}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {bal && holdsAny && (
        <div className="border-t border-line-soft p-5 sm:px-6">
          {!settled ? (
            <p className="text-sm leading-relaxed text-ink-2">
              Stock tokens are valued at the current pool price for their outcome, and liquidity positions
              at their pool's price with uncollected fees. Redemption opens when the outcome is set. Matching YES and NO pairs can be merged back at any time.
            </p>
          ) : (
            <>
              <p className="text-sm leading-relaxed text-ink-2">
                {m.state === 3
                  ? "This market is void. Each token redeems for half of its collateral."
                  : `The outcome is ${m.state === 1 ? "YES" : "NO"}. Winning tokens redeem 1:1 for the real collateral. Stock and USDC are redeemed in separate transactions.`}
              </p>
              <ActionGate className="mt-3">
                <div className="mt-3 flex flex-wrap gap-2">
                  {redeemable.map((r) => (
                    <button
                      key={r.label}
                      className="btn btn-primary"
                      disabled={tx.busy}
                      onClick={() =>
                        tx.send(
                          `Redeem ${r.label}`,
                          m.state === 3
                            ? { ...vault, functionName: "redeemVoid", args: [BigInt(m.id), r.isStock, r.isYes, r.bal] }
                            : { ...vault, functionName: "redeem", args: [BigInt(m.id), r.isStock, r.bal] },
                        )
                      }
                    >
                      Redeem {r.label}
                    </button>
                  ))}
                  {redeemable.length === 0 && <p className="text-sm">Your tokens in this market are on the losing side and cannot be redeemed.</p>}
                </div>
              </ActionGate>
              <TxStatus state={tx.state} />
            </>
          )}
        </div>
      )}
    </section>
  );
}

/** What a conditional buy leaves in the wallet: the real token names, an example amount, no prices. */
function TokensExplainer({ symbol }: { symbol: string }) {
  const sides = [
    {
      o: "YES",
      tone: "on-cobalt bg-cobalt text-white",
      tokens: [
        [`${symbol}-YES`, `if YES, redeems for ${symbol}`],
        ["USDC-NO", "if NO, redeems for your 10 USDC"],
      ],
    },
    {
      o: "NO",
      tone: "on-dark bg-obsidian text-alabaster",
      tokens: [
        [`${symbol}-NO`, `if NO, redeems for ${symbol}`],
        ["USDC-YES", "if YES, redeems for your 10 USDC"],
      ],
    },
  ] as const;
  return (
    <section aria-labelledby="tokens-title" className="card p-5 sm:p-7">
      <h2 id="tokens-title" className="text-[1.375rem] leading-tight">
        What you will see here
      </h2>
      <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-ink-2">
        A conditional buy leaves two tokens in your wallet: the stock on your side and your USDC on the other.
        Whichever outcome happens, one of them redeems 1:1. This page lists them for every market, with what each is
        worth under each outcome.
      </p>
      <div className="mt-6 grid gap-2 sm:grid-cols-2">
        {sides.map((x) => (
          <div key={x.o} className={`rounded-panel p-4 sm:p-5 ${x.tone}`}>
            <p className="text-sm opacity-80">
              Buy {symbol} if {x.o} with 10 USDC, and you hold
            </p>
            <ul className="mt-4 space-y-1.5">
              {x.tokens.map(([name, note]) => (
                <li key={name} className="rounded-xl bg-white/10 px-3 py-2.5">
                  <span className="block font-display text-[15px] font-semibold">{name}</span>
                  <span className="block text-[13px] opacity-80">{note}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/** A connected wallet with no conditional tokens yet: the first decision, right here. */
function NoPositions({ market }: { market: MarketView }) {
  const { data: impact } = useImpact(market);
  const open = marketStatus(market, useChainNow()).key === "open";
  return (
    <section
      aria-labelledby="none-title"
      className="card grid gap-4 p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-center"
    >
      <div className="px-2 py-2 sm:px-4">
        <h2 id="none-title" className="text-[1.75rem] leading-tight">
          No positions yet
        </h2>
        <p className="mt-2 max-w-[48ch] text-[15px] leading-relaxed text-ink-2">
          After your first conditional buy, your tokens appear here with what they are worth under each outcome.
          Trading in {market.symbol} freezes first.
        </p>
      </div>
      <SideChoice market={market} impact={impact} open={open} />
    </section>
  );
}

function Holdings({ markets }: { markets: MarketView[] }) {
  const { isConnected } = useConnection();
  const j = useJourney(markets);
  if (!isConnected)
    return (
      <div className="mt-10 grid items-start gap-3 sm:mt-14 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-4">
        <Journey markets={markets} layout="stack" />
        <TokensExplainer symbol={j.featured.symbol} />
      </div>
    );
  return (
    <div className="mt-10 space-y-4 sm:mt-14">
      {j.loaded && j.held.length === 0 && <NoPositions market={j.featured} />}
      {markets.map((m) => (
        <MarketHoldings key={m.id} market={m} />
      ))}
    </div>
  );
}

export default function PortfolioPage() {
  return (
    <WithMarkets>
      {(markets) => (
        <div className={`${page} py-10 sm:py-12`}>
          <PageHead label="Your holdings" title="Portfolio">
            Your four conditional tokens in each market, and what they are worth under each outcome.
          </PageHead>
          <Holdings markets={markets} />
        </div>
      )}
    </WithMarkets>
  );
}

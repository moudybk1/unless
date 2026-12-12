"use client";

import Link from "next/link";
import { formatUnits } from "viem";
import { useConnection } from "wagmi";
import { BANNER, SideChoice, WithMarkets, page } from "@/components/app";
import { StatusBadge, marketStatus, useQuestion } from "@/components/ImpactCard";
import { Journey, useJourney } from "@/components/journey";
import { ActionGate, TxStatus } from "@/components/ui";
import { vaultAbi } from "@/lib/abi";
import { deployment } from "@/lib/chain";
import { amount, countdown, usd, utc } from "@/lib/format";
import { useBalances, useChainNow, useImpact, usePositions, useTx } from "@/lib/hooks";
import { marketMeta } from "@/lib/markets";
import { STOCK_DECIMALS, USDC_DECIMALS } from "@/lib/math";
import type { Balances, Impact, MarketView, Position } from "@/lib/reads";

const shares = (v: bigint) => Number(formatUnits(v, STOCK_DECIMALS));
const dollars = (v: bigint) => Number(formatUnits(v, USDC_DECIMALS));
const stockAmt = (v: bigint) => amount(v, STOCK_DECIMALS, 6);
const usdcAmt = (v: bigint) => amount(v, USDC_DECIMALS, 2);

/** What this wallet holds in one market: its four conditional tokens and its open liquidity positions. */
function useHoldings(m: MarketView) {
  const { data: bal } = useBalances(m);
  const { data: impact } = useImpact(m);
  const { data: positions } = usePositions(m, impact);
  const lp = (positions ?? []).filter((p) => p.liquidity > 0n);
  const tokens = bal ? bal.stockYes + bal.stockNo + bal.usdcYes + bal.usdcNo > 0n : false;
  return { bal, impact, lp, loaded: !!bal && !!positions, holds: tokens || lp.length > 0 };
}

/**
 * One outcome of one market: the tokens that pay if it happens and what they are worth. Before the
 * outcome they are valued at that side's pool price; after it, they show what they redeem for.
 */
function OutcomeCell({
  side,
  market: m,
  bal,
  impact,
  lp,
}: {
  side: "yes" | "no";
  market: MarketView;
  bal: Balances;
  impact?: Impact;
  lp: Position[];
}) {
  const yes = side === "yes";
  const O = yes ? "YES" : "NO";
  const s = m.symbol;
  const settled = m.state !== 0;
  const wins = m.state === 3 || (m.state === 1) === yes;
  const pay = (v: bigint) => (m.state === 3 ? v / 2n : wins ? v : 0n);
  const stock = yes ? bal.stockYes : bal.stockNo;
  const cash = yes ? bal.usdcYes : bal.usdcNo;
  const pools = lp.filter((p) => p.isYes === yes);
  const price = impact?.[side].price;
  const poolValue = (p: Position) =>
    price === undefined ? null : shares(p.stockAmount + p.stockFees) * price + dollars(p.usdcAmount + p.usdcFees);
  const value =
    price === undefined
      ? null
      : shares(stock) * price + dollars(cash) + pools.reduce((a, p) => a + (poolValue(p) ?? 0), 0);

  const rows: { label: string; value: React.ReactNode; empty: boolean }[] = [
    { label: `${s}-${O}`, value: settled ? `${stockAmt(pay(stock))} ${s}` : stockAmt(stock), empty: stock === 0n },
    { label: `USDC-${O}`, value: settled ? `${usdcAmt(pay(cash))} USDC` : usdcAmt(cash), empty: cash === 0n },
    ...pools.map((p) => ({
      label: `${O} pool #${p.tokenId}`,
      value: !settled ? (
        `≈ ${usd(poolValue(p))}`
      ) : wins ? (
        // Pool tokens are not in the wallet: they come back to it when the position is removed.
        <Link href={`/markets/${m.id}/liquidity`} className="underline underline-offset-2">
          Remove it first
        </Link>
      ) : (
        "Nothing"
      ),
      empty: false,
    })),
  ];

  // The headline figure: its value before the outcome; after it, the main thing it redeems for.
  const [caption, figure, unit] = !settled
    ? ["Worth now", usd(value), ""]
    : !wins
      ? ["Did not happen. Redeems for nothing", "0", ""]
      : [
          m.state === 3 ? "Void. You redeem half" : "Happened. You redeem",
          pay(stock) > 0n ? stockAmt(pay(stock)) : usdcAmt(pay(cash)),
          pay(stock) > 0n ? (pay(cash) > 0n ? `${s} + ${usdcAmt(pay(cash))} USDC` : s) : "USDC",
        ];
  // A side that lost keeps its label but gives up its outcome colour.
  const tone =
    settled && !wins
      ? "bg-alabaster text-ink-2"
      : yes
        ? "on-cobalt bg-cobalt text-white"
        : "on-dark bg-obsidian text-alabaster";

  return (
    <div className={`flex min-h-[13rem] flex-col rounded-panel p-4 sm:p-5 ${tone}`}>
      <span className="eyebrow opacity-80">If {O}</span>
      <span className="mt-5 text-xs opacity-80">{caption}</span>
      <span className="num mt-1.5 truncate text-[clamp(1.5rem,2.4vw,2rem)] font-medium leading-none tracking-[-0.04em]">
        {figure}
      </span>
      {unit && <span className="mt-1.5 font-display text-sm font-semibold">{unit}</span>}
      <dl className="mt-auto pt-5 text-[13px]">
        {rows.map((r) => (
          <div
            key={r.label}
            className={`flex flex-wrap items-baseline justify-between gap-x-3 border-t border-current/15 py-2 last:pb-0 ${
              r.empty ? "opacity-70" : ""
            }`}
          >
            <dt className="font-display font-semibold">{r.label}</dt>
            <dd className="num ml-auto">{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** A market this wallet holds something in: the market on the left, what it pays under each outcome on the right. */
function PositionCard({ market: m }: { market: MarketView }) {
  const meta = marketMeta(m.id)!;
  const now = useChainNow();
  const question = useQuestion(m);
  const status = marketStatus(m, now);
  const { bal, impact, lp, loaded, holds } = useHoldings(m);
  const tx = useTx();
  if (!loaded || !holds || !bal) return null;

  const s = m.symbol;
  const settled = m.state !== 0;
  const vault = { address: deployment.vault, abi: vaultAbi } as const;
  const tokens = [
    { label: `${s}-YES`, bal: bal.stockYes, isStock: true, isYes: true },
    { label: `${s}-NO`, bal: bal.stockNo, isStock: true, isYes: false },
    { label: "USDC-YES", bal: bal.usdcYes, isStock: false, isYes: true },
    { label: "USDC-NO", bal: bal.usdcNo, isStock: false, isYes: false },
  ];
  const redeemable = tokens.filter((t) => t.bal > 0n && (m.state === 3 || (m.state === 1) === t.isYes));

  return (
    <article className="card overflow-hidden">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        <div className="flex flex-col p-5 sm:p-7">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-ink-2">
            <StatusBadge market={m} now={now} />
            {status.key === "open" && now !== undefined && (
              <span>
                <span className="num text-ink">{countdown(m.freezeTime - now)}</span> to freeze
              </span>
            )}
            {status.key === "frozen" && (
              <span>
                Froze <span className="num">{utc(m.freezeTime)}</span>
              </span>
            )}
          </div>
          <h2 className="mt-5 flex flex-wrap items-baseline gap-x-3 text-[clamp(2rem,3.4vw,2.75rem)] leading-none">
            <Link href={`/markets/${m.id}`} className="hover:underline">
              {s}
            </Link>
            <span className="font-sans text-sm font-normal tracking-normal text-ink-2">{meta.company}</span>
          </h2>
          <p className="mt-3 max-w-[46ch] text-[15px] leading-snug">{question}</p>

          <div className="mt-7 lg:mt-auto lg:pt-8">
            {status.key === "open" && (
              <div className="flex flex-wrap gap-2">
                <Link href={`/markets/${m.id}/trade`} className="btn btn-sm btn-primary">
                  Buy or sell
                </Link>
                <Link href={`/markets/${m.id}/split`} className="btn btn-sm btn-outline">
                  Split and merge
                </Link>
                {lp.length > 0 && (
                  <Link href={`/markets/${m.id}/liquidity`} className="btn btn-sm btn-outline">
                    Liquidity
                  </Link>
                )}
              </div>
            )}
            {status.key === "frozen" && (
              <p className="text-sm leading-relaxed text-ink-2">
                Trading has stopped. Redemption opens here once the outcome is set.{" "}
                <Link href={`/markets/${m.id}/resolve`} className="font-medium text-cobalt underline underline-offset-2">
                  See how it resolves
                </Link>
              </p>
            )}
            {settled && (
              <>
                <p className="text-sm leading-relaxed text-ink-2">
                  {m.state === 3
                    ? "This market is void. Each token redeems for half of its collateral."
                    : "Winning tokens redeem 1:1 for the real collateral. Stock and USDC are redeemed in separate transactions."}
                </p>
                <ActionGate className="mt-4">
                  {redeemable.length > 0 ? (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {redeemable.map((t) => (
                        <button
                          key={t.label}
                          className="btn btn-sm btn-primary"
                          disabled={tx.busy}
                          onClick={() =>
                            tx.send(
                              `Redeem ${t.label}`,
                              m.state === 3
                                ? { ...vault, functionName: "redeemVoid", args: [BigInt(m.id), t.isStock, t.isYes, t.bal] }
                                : { ...vault, functionName: "redeem", args: [BigInt(m.id), t.isStock, t.bal] },
                            )
                          }
                        >
                          Redeem {t.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 text-sm font-medium">Nothing left to redeem in this market.</p>
                  )}
                </ActionGate>
                <TxStatus state={tx.state} />
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 px-2 pb-2 sm:px-3 sm:pb-3 lg:py-3 lg:pl-0">
          <OutcomeCell side="yes" market={m} bal={bal} impact={impact} lp={lp} />
          <OutcomeCell side="no" market={m} bal={bal} impact={impact} lp={lp} />
        </div>
      </div>
    </article>
  );
}

/** A market this wallet holds nothing in, as one line: both prices and the way in. */
function OtherMarket({ market: m }: { market: MarketView }) {
  const meta = marketMeta(m.id)!;
  const now = useChainNow();
  const { impact, loaded, holds } = useHoldings(m);
  if (!loaded || holds) return null;
  const open = marketStatus(m, now).key === "open";
  return (
    <li className="grid gap-4 p-5 sm:px-7 lg:grid-cols-[minmax(0,1fr)_7rem_14rem_9.5rem] lg:items-center lg:gap-6">
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2.5">
          <Link href={`/markets/${m.id}`} className="font-display text-xl font-semibold tracking-[-0.02em] hover:underline">
            {m.symbol}
          </Link>
          <span className="text-sm text-ink-2">{meta.company}</span>
        </p>
        <p className="mt-1 text-sm text-ink-2">{meta.shortQuestion}</p>
      </div>
      {/* One wrapping line on small screens; on wide ones each part takes its own column, aligned row to row. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 lg:contents">
        <div>
          <StatusBadge market={m} now={now} />
        </div>
        <dl className="grid grid-cols-2 gap-4 text-sm">
          {(
            [
              ["YES", impact?.yes.price, "bg-cobalt"],
              ["NO", impact?.no.price, "bg-obsidian"],
            ] as const
          ).map(([o, price, swatch]) => (
            <div key={o} className="flex items-center gap-1.5">
              <dt className="flex items-center gap-1.5 text-ink-2">
                <span className={`size-2 ${swatch}`} aria-hidden />
                {o}
              </dt>
              <dd className="num">{usd(price)}</dd>
            </div>
          ))}
        </dl>
        <Link
          href={open ? `/markets/${m.id}/trade` : `/markets/${m.id}`}
          className="btn btn-sm btn-outline w-full sm:w-auto lg:w-full"
        >
          {open ? `Trade ${m.symbol}` : "Market details"}
        </Link>
      </div>
    </li>
  );
}

/** USDC and ETH in the connected wallet: what is free to trade with, and what pays the gas. */
function WalletFacts({ market }: { market: MarketView }) {
  const { data: b } = useBalances(market);
  const facts: [string, string][] = [
    ["USDC in wallet", b ? usdcAmt(b.usdc) : "—"],
    ["ETH for gas", b ? amount(b.eth, 18, 4) : "—"],
  ];
  return (
    <dl className="grid w-full grid-cols-2 divide-x divide-line-soft rounded-panel bg-paper/85 backdrop-blur sm:w-auto">
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0 px-4 py-3.5 sm:min-w-[9.5rem] sm:px-5">
          <dt className="text-xs text-ink-2">{label}</dt>
          <dd className="num mt-1 text-lg leading-none tracking-[-0.03em] sm:text-[1.375rem]">{value}</dd>
        </div>
      ))}
    </dl>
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
      <div className="mt-6 grid items-start gap-3 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:gap-4">
        <Journey markets={markets} layout="stack" />
        <TokensExplainer symbol={j.featured.symbol} />
      </div>
    );
  if (!j.loaded)
    return (
      <div className="mt-6 space-y-3" aria-busy="true" aria-label="Reading your balances">
        <div className="skeleton h-72 !rounded-tile" />
        <div className="skeleton h-40 !rounded-tile" />
      </div>
    );

  // Markets to act on first: settled ones, where there may be something to redeem, then by freeze time.
  const settledFirst = (m: MarketView) => (m.state !== 0 ? 0 : 1);
  const sorted = [...markets].sort((a, b) => settledFirst(a) - settledFirst(b) || a.freezeTime - b.freezeTime);
  const none = j.held.length === 0;
  // Each card and row decides for itself whether the wallet holds something there (tokens or
  // liquidity), so the sections below show or hide by what they end up containing.
  return (
    <>
      <section aria-label="Your positions" className="group mt-6 space-y-3">
        {none && (
          <div className="group-has-[article]:hidden">
            <NoPositions market={j.featured} />
          </div>
        )}
        {sorted.map((m) => (
          <PositionCard key={m.id} market={m} />
        ))}
        <p className="hidden max-w-[72ch] px-1 pt-2 text-[13px] leading-relaxed text-ink-2 group-has-[article]:block">
          Before the outcome, stock tokens are valued at their side&apos;s pool price and liquidity positions include
          uncollected fees. Matching YES and NO tokens can be merged back into collateral at any time under Split and
          merge.
        </p>
      </section>

      <section aria-labelledby="other-title" className="mt-14 hidden has-[li]:block">
        <h2 id="other-title" className="text-[1.375rem] leading-tight">
          Other markets
        </h2>
        <ul className="card mt-4 divide-y divide-line-soft">
          {sorted
            .filter((m) => !none || m.id !== j.featured.id)
            .map((m) => (
              <OtherMarket key={m.id} market={m} />
            ))}
        </ul>
      </section>
    </>
  );
}

function Banner({ market }: { market: MarketView }) {
  const { isConnected } = useConnection();
  return (
    <header className="grain relative isolate flex flex-wrap items-end justify-between gap-x-10 gap-y-6 overflow-hidden rounded-frame px-6 pb-6 pt-12 sm:px-10 sm:pb-8 sm:pt-16">
      {BANNER}
      <div>
        <h1 className="display text-[clamp(2.75rem,6vw,5rem)]">Portfolio</h1>
        <p className="mt-4 max-w-[46ch] text-[clamp(1rem,1.3vw,1.125rem)] leading-relaxed">
          Your conditional tokens in every market, and what they pay under either outcome.
        </p>
      </div>
      {isConnected && <WalletFacts market={market} />}
    </header>
  );
}

export default function PortfolioPage() {
  return (
    <WithMarkets>
      {(markets) => (
        <div className={`${page} pb-10 pt-6 sm:pb-12`}>
          <Banner market={markets[0]} />
          <Holdings markets={markets} />
        </div>
      )}
    </WithMarkets>
  );
}

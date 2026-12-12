"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { SideChoice, WithMarket } from "@/components/app";
import { ImpactCard, marketStatus } from "@/components/ImpactCard";
import { AddressLink, Facts } from "@/components/ui";
import { amount, usd, utc } from "@/lib/format";
import { useChainNow, useHistory, useImpact } from "@/lib/hooks";
import { marketMeta, RULES } from "@/lib/markets";
import { STOCK_DECIMALS, USDC_DECIMALS } from "@/lib/math";
import type { TokenData } from "@/lib/tokens";
import { IS_SANDBOX } from "@/lib/chain";
import { fetchUiMultiplier, type MarketView, type PricePoint } from "@/lib/reads";

/** YES and NO pool prices over time, from the hook's CausalPriceUpdated events. */
function PriceChart({ points, now }: { points: PricePoint[]; now: number }) {
  const W = 640;
  const H = 220;
  const pad = { l: 56, r: 12, t: 12, b: 26 };
  const t0 = points[0].t;
  const t1 = Math.max(now, points[points.length - 1].t, t0 + 60);
  const prices = points.map((p) => p.price);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const m = Math.max((hi - lo) * 0.15, hi * 0.002);
  const x = (t: number) => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - (v - (lo - m)) / (hi - lo + 2 * m)) * (H - pad.t - pad.b);
  // Step line: a pool price holds until the next swap in that pool.
  const line = (isYes: boolean) => {
    const s = points.filter((p) => p.isYes === isYes);
    if (!s.length) return "";
    let d = `M${x(s[0].t).toFixed(1)} ${y(s[0].price).toFixed(1)}`;
    for (let i = 1; i < s.length; i++) d += `H${x(s[i].t).toFixed(1)}V${y(s[i].price).toFixed(1)}`;
    return `${d}H${x(t1).toFixed(1)}`;
  };
  // One line per distinct label: a single swap, or prices less than a cent apart, would repeat it.
  const ticks = [lo, (lo + hi) / 2, hi].filter((v, i, a) => a.findIndex((w) => usd(w) === usd(v)) === i);
  return (
    <figure>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="YES and NO pool prices over time">
        {ticks.map((v, i) => (
          <g key={i}>
            <path d={`M${pad.l} ${y(v).toFixed(1)}H${W - pad.r}`} stroke="var(--color-line)" />
            <text x={pad.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-ink-2)" fontFamily="var(--font-mono)">
              {usd(v)}
            </text>
          </g>
        ))}
        <path d={line(false)} fill="none" stroke="var(--color-obsidian)" strokeWidth="2" />
        <path d={line(true)} fill="none" stroke="var(--color-cobalt)" strokeWidth="2" />
        <text x={pad.l} y={H - 6} fontSize="11" fill="var(--color-ink-2)" fontFamily="var(--font-mono)">
          {utc(t0)}
        </text>
        <text x={W - pad.r} y={H - 6} textAnchor="end" fontSize="11" fill="var(--color-ink-2)" fontFamily="var(--font-mono)">
          now
        </text>
      </svg>
      <figcaption className="mt-2 flex gap-5 text-xs text-ink-2">
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-cobalt" aria-hidden /> YES pool
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-0.5 w-4 bg-obsidian" aria-hidden /> NO pool
        </span>
        <span className="ml-auto">{points.length} swaps</span>
      </figcaption>
    </figure>
  );
}

function Overview({ market: m }: { market: MarketView }) {
  const meta = marketMeta(m.id)!;
  const client = usePublicClient() as PublicClient | undefined;
  const { data: impact } = useImpact(m);
  const open = marketStatus(m, useChainNow()).key === "open";
  const { data: history, isError: historyFailed } = useHistory(m);
  const { data: multiplier } = useQuery({
    queryKey: ["ui-multiplier", m.stock],
    queryFn: () => fetchUiMultiplier(client!, m.stock),
    enabled: !!client,
    staleTime: 300_000,
  });
  const { data: coinbase, isError: coinbaseDown } = useQuery({
    queryKey: ["coinbase-token-data"],
    queryFn: async (): Promise<Record<string, TokenData>> => {
      const res = await fetch("/api/tokens");
      if (!res.ok) throw new Error("Token data could not be loaded.");
      return res.json();
    },
    staleTime: 300_000,
    retry: false,
  });
  const token = coinbase?.[m.symbol];
  const reserves = (p: "yes" | "no") =>
    impact
      ? `${amount(impact[p].stockReserve, STOCK_DECIMALS, 2)} ${m.symbol} · ${amount(impact[p].usdcReserve, USDC_DECIMALS, 0)} USDC`
      : "—";

  return (
    <div className="grid items-start gap-3 lg:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="space-y-3 lg:space-y-4">
        <section aria-labelledby="choose-side" className="card p-3 sm:p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-2 pb-4 pt-2 sm:px-3">
            <h2 id="choose-side" className="text-2xl leading-tight">
              {open ? "Choose your side" : "Pool prices"}
            </h2>
            <p className="text-sm text-ink-2">
              {open ? "You hold the stock only if your side is the outcome." : "Trading has stopped for this market."}
            </p>
          </div>
          <SideChoice market={m} impact={impact} open={open} />
          {open && (
            <p className="px-2 pb-1 pt-4 text-sm text-ink-2 sm:px-3">
              Want to earn fees instead?{" "}
              <Link href={`/markets/${m.id}/liquidity`} className="font-medium text-ink underline">
                Add liquidity to both pools
              </Link>
              .
            </p>
          )}
        </section>
        <ImpactCard market={m} heading={false} />

        <section className="card p-5 sm:p-6">
          <h2 className="text-2xl leading-tight">Pool prices over time</h2>
          <div className="mt-4">
            {history && history.length > 0 && impact ? (
              <PriceChart points={history} now={impact.blockTime} />
            ) : (
              <p className="text-sm leading-relaxed text-ink-2">
                {history
                  ? "No swaps yet. Both pools opened at the reference price, and the chart starts with the first trade."
                  : historyFailed
                    ? "The price history could not be read from the chain. Reload the page to try again."
                    : "Reading the hook's price events…"}
              </p>
            )}
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="text-2xl leading-tight">How this market resolves</h2>
          <ul className="mt-3 max-w-[70ch] space-y-3 text-[15px] leading-relaxed text-ink-2">
            {RULES[m.resolverKind].map((r) => (
              <li key={r}>{r}</li>
            ))}
            <li>{RULES.void}</li>
          </ul>
          <ul className="mt-4 max-w-[70ch] space-y-2 border-t border-line-soft pt-4 text-[15px] leading-relaxed">
            {meta.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <Link href={`/markets/${m.id}/resolve`} className="mt-4 inline-block text-sm font-medium text-cobalt underline">
            Resolution status and actions
          </Link>
        </section>
      </div>

      <div className="space-y-3 lg:space-y-4">
        <section className="card p-5 sm:p-6">
          <h2 className="eyebrow text-ink-2">Market</h2>
          <Facts
            rows={[
              ["Resolution path", meta.pathLabel],
              ["Outcome source", meta.source],
              ["Trading freeze", <span key="f" className="num text-[13px]">{utc(m.freezeTime)}</span>],
              ["Deadline", <span key="d" className="num text-[13px]">{utc(m.deadline)}</span>],
              ["Resolver", <AddressLink key="r" address={m.resolver} />],
            ]}
          />
        </section>
        <section className="card p-5 sm:p-6">
          <h2 className="eyebrow text-ink-2">{m.symbol} token</h2>
          <Facts
            rows={[
              ["Reference price", <span key="p" className="num">{usd(impact?.ref)}</span>],
              [
                "Feed updated",
                <span key="u" className="num text-[13px]">{impact?.refUpdatedAt ? utc(impact.refUpdatedAt) : "—"}</span>,
              ],
              [
                "Coinbase NAV",
                coinbaseDown ? "Unavailable" : <span key="n" className="num">{usd(token?.navPrice)}</span>,
              ],
              [
                "NAV updated",
                <span key="nu" className="num text-[13px]">{token?.navUpdatedAt ? utc(token.navUpdatedAt) : "—"}</span>,
              ],
              [
                "Multiplier",
                <span key="m" className="num">
                  {(multiplier ?? token?.multiplier) != null
                    ? (multiplier ?? token!.multiplier!).toLocaleString("en-US", { maximumFractionDigits: 6 })
                    : "—"}
                </span>,
              ],
              ["Token", <AddressLink key="t" address={m.stock} />],
              ["Price feed", <AddressLink key="f" address={m.stockFeed} />],
            ]}
          />
          <p className="mt-3 text-xs leading-relaxed text-ink-2">
            The reference price is a Chainlink feed, and the NAV is Coinbase&apos;s published value for
            {IS_SANDBOX ? ` the real ${m.symbol} on Base` : " this token"}. Both freeze on weekends and
            holidays, are shown for comparison only, and never decide an outcome.
          </p>
        </section>
        <section className="card p-5 sm:p-6">
          <h2 className="eyebrow text-ink-2">Pools</h2>
          <Facts
            rows={[
              ["YES pool reserves", <span key="y" className="num text-[13px]">{reserves("yes")}</span>],
              ["NO pool reserves", <span key="n" className="num text-[13px]">{reserves("no")}</span>],
              ["Fee", <span key="f" className="num">0.15%</span>],
            ]}
          />
          <p className="mt-3 text-xs leading-relaxed text-ink-2">
            Pools are small. A trade moves the price noticeably, so the card is an indication, not a quote.
          </p>
        </section>
      </div>
    </div>
  );
}

export default function MarketPage() {
  return <WithMarket>{(market) => <Overview market={market} />}</WithMarket>;
}

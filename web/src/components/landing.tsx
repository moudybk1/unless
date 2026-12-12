"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { type CSSProperties, useRef, useState } from "react";
import type { PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { IS_LOCAL, IS_SANDBOX } from "@/lib/chain";
import { amount, countdown, signedPct, signedUsd, usd } from "@/lib/format";
import { useChainNow, useImpact, useMarkets } from "@/lib/hooks";
import { MARKETS, marketMeta, type MarketMeta } from "@/lib/markets";
import { APP_URL } from "@/lib/site";
import { STOCK_DECIMALS, USDC_DECIMALS } from "@/lib/math";
import { quoteExactIn, type MarketView } from "@/lib/reads";
import { ImpactScale, marketStatus, useQuestion } from "./ImpactCard";

export function Arrow() {
  return (
    <svg
      width="14"
      height="10"
      viewBox="0 0 14 10"
      fill="none"
      aria-hidden
      className="transition-transform duration-300 ease-out-expo group-hover:translate-x-0.5"
    >
      <path d="M0 5h12M8.5 1 12.5 5l-4 4" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

const menuLink = "flex min-h-12 items-center rounded-xl px-4 text-[15px] font-medium hover:bg-alabaster";

/**
 * Below `lg` the section links move into this menu. It is a native popover, so a click outside and
 * Escape close it; a link closes it too.
 */
export function NavMenu({ sections }: { sections: readonly (readonly [string, string])[] }) {
  const menu = useRef<HTMLDivElement>(null);
  const close = () => menu.current?.hidePopover();
  return (
    <>
      {/* A plain icon button: the dark pill beside it is the bar's one action. */}
      <button
        type="button"
        popoverTarget="nav-menu"
        aria-label="Menu"
        className="grid size-11 place-items-center rounded-full text-ink transition-colors hover:bg-ink/[0.06] lg:hidden"
      >
        <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden>
          <path d="M1 1.5h16M1 10.5h16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      </button>
      <div
        ref={menu}
        id="nav-menu"
        popover="auto"
        className="fixed inset-auto left-1/2 top-[70px] m-0 sm:top-[76px] w-[min(calc(100vw-20px),24rem)] -translate-x-1/2 rounded-panel border border-line-soft bg-paper p-2 text-ink shadow-lift lg:hidden"
      >
        <nav aria-label="Sections">
          <ul>
            {sections.map(([href, label]) => (
              <li key={href}>
                <a className={menuLink} href={href} onClick={close}>
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </>
  );
}

/** "Unsupervised Robotaxi runs…" reads "unsupervised Robotaxi runs…" after "only if"; "BTC/USD" stays. */
const afterIf = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

const cell = "flex min-h-[15rem] flex-col rounded-panel p-5 sm:p-6";
const big = "num mt-5 text-[clamp(2.5rem,4.6vw,3.75rem)] font-medium leading-none tracking-[-0.04em]";

/** The product window over the hero: pick a market, read both prices, see a live conditional quote. */
export function LiveWindow() {
  const { data: markets } = useMarkets();
  const [picked, setPicked] = useState<number>();
  // Until a market is picked: the first one still open, so a resolved market is not what the page opens on.
  const active = picked ?? Math.max(0, MARKETS.findIndex((m) => markets?.find((x) => x.id === m.id)?.state === 0));
  // The cells wait for the window's own intro the first time, and rise at once on a market change.
  const [switched, setSwitched] = useState(false);
  const market = markets?.find((x) => x.id === MARKETS[active].id);
  return (
    <div className="on-light rounded-frame bg-alabaster p-2.5 text-ink shadow-[0_50px_90px_-50px_rgb(11_18_32/0.7)] sm:p-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-2 pb-3 pt-1.5 sm:px-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- the brand icon, an SVG */}
        <img src="/brand/unless-icon-light.svg" alt="" className="size-7" />
        <div role="group" aria-label="Market" className="flex flex-wrap gap-1.5">
          {MARKETS.map((m, i) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={i === active}
              onClick={() => {
                setPicked(i);
                setSwitched(true);
              }}
              className={`pill pill-sm ${i === active ? "pill-dark" : "pill-line"}`}
            >
              {m.symbol}
            </button>
          ))}
        </div>
        <Link
          href={`${APP_URL}/markets/${MARKETS[active].id}`}
          className="group ml-auto hidden items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-ink-2 hover:text-ink sm:inline-flex"
        >
          Open the market <Arrow />
        </Link>
      </div>
      {market ? (
        <Bento key={market.id} market={market} delay={switched ? 0 : 1} />
      ) : (
        <div className="rounded-panel bg-paper p-8 sm:p-10">
          <h3 className="text-2xl font-medium">The live card appears here once the chain answers.</h3>
          <p className="mt-3 max-w-[60ch] text-sm leading-relaxed text-ink-2">
            Every price on this page is read from a contract. Nothing is shown until the markets can be read
            from the network this site is pointed at.
          </p>
        </div>
      )}
      {IS_SANDBOX && (
        <p className="px-3 pb-1 pt-3 text-xs text-ink-2">
          <strong className="font-semibold text-ink">Sandbox.</strong>{" "}
          {IS_LOCAL ? "A local fork of Base" : "Base Sepolia, a test network,"} with mock tokens and a mock BTC feed.
          Nothing here is a market price.
        </p>
      )}
    </div>
  );
}

function Bento({ market, delay }: { market: MarketView; delay: number }) {
  const at = (i: number) => ({ "--d": `${delay + i * 0.08}s` }) as CSSProperties;
  const meta = marketMeta(market.id)!;
  const now = useChainNow();
  const { data: impact } = useImpact(market);
  const question = useQuestion(market) || meta.question();
  const status = marketStatus(market, now);
  const client = usePublicClient() as PublicClient | undefined;
  const spend = 10n * 10n ** BigInt(USDC_DECIMALS);
  const { data: quote } = useQuery({
    queryKey: ["landing-quote", market.id],
    queryFn: () => quoteExactIn(client!, market.yes, market.usdcYes, spend),
    enabled: !!client && market.state === 0,
    refetchInterval: 20_000,
    retry: false,
  });
  const out = quote !== undefined ? amount(quote, STOCK_DECIMALS, 4) : "—";

  return (
    <div className="grid gap-2.5 md:grid-cols-3">
      <div style={at(0)} className="rise grid gap-8 rounded-panel bg-cobalt-tint p-5 sm:p-6 md:col-span-3 lg:grid-cols-[1.5fr_1fr]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="tag">
              <span className="font-display font-semibold">{meta.symbol}</span> {meta.company}
            </span>
            <span className="tag border-ink/30">
              {status.key === "open" && <span className="pulse" aria-hidden />}
              {status.label}
              {status.key === "open" && now !== undefined && (
                <span className="num text-ink-2">· freezes in {countdown(market.freezeTime - now)}</span>
              )}
            </span>
          </div>
          <p className="mt-5 max-w-[56ch] text-[15px] leading-relaxed">{question}</p>
          <div className="mt-6">{impact ? <ImpactScale impact={impact} /> : <div className="skeleton h-[92px]" />}</div>
        </div>
        <div className="flex flex-col items-start justify-between gap-6 lg:items-end lg:text-right">
          <span className="eyebrow text-ink-2">Causal impact</span>
          <div>
            <div className="num text-[clamp(3.5rem,8vw,6.5rem)] font-medium leading-[0.9] tracking-[-0.05em]">
              {signedUsd(impact?.impactUsd)}
            </div>
            <p className="eyebrow mt-3 text-ink-2">
              {signedPct(impact?.impactPct)} of reference · YES minus NO
            </p>
          </div>
        </div>
      </div>

      <div style={at(1)} className={`${cell} rise on-cobalt bg-cobalt text-white`}>
        <span className="tag self-start">If YES</span>
        <div className={big}>{usd(impact?.yes.price)}</div>
        <p className="eyebrow mt-3 text-white/80">15-min avg {usd(impact?.yes.avg)}</p>
        <p className="mt-auto pt-6 text-sm leading-relaxed">
          The YES pool&apos;s price for one {meta.symbol}: the stock if the event happens.
        </p>
      </div>
      <div style={at(2)} className={`${cell} rise on-dark bg-obsidian text-alabaster`}>
        <span className="tag self-start">If NO</span>
        <div className={big}>{usd(impact?.no.price)}</div>
        <p className="eyebrow mt-3 text-mist">15-min avg {usd(impact?.no.avg)}</p>
        <p className="mt-auto pt-6 text-sm leading-relaxed text-alabaster/90">
          The NO pool&apos;s price: the same stock if the event does not happen.
        </p>
      </div>
      <div style={at(3)} className={`${cell} rise bg-paper`}>
        <span className="tag self-start">Spend 10 USDC</span>
        <div className={big}>≈ {out}</div>
        <p className="eyebrow mt-3">
          <span className="normal-case">{meta.symbol}</span>-YES + 10 USDC-NO
        </p>
        <dl className="mt-auto grid grid-cols-2 gap-4 border-t border-line-soft pt-4 text-sm">
          <div>
            <dt className="text-ink-2">If YES, you redeem</dt>
            <dd className="num mt-1 font-medium">
              {out} {meta.symbol}
            </dd>
          </div>
          <div>
            <dt className="text-ink-2">If NO, you redeem</dt>
            <dd className="num mt-1 font-medium">10 USDC</dd>
          </div>
        </dl>
      </div>

      <div style={at(4)} className={`${cell} rise bg-paper`}>
        <span className="tag self-start">Resolves from</span>
        <p className="mt-5 font-display text-2xl font-medium leading-tight tracking-[-0.02em]">{meta.pathLabel}</p>
        <p className="mt-2 text-sm text-ink-2">{meta.source}</p>
        <p className="mt-auto pt-6 text-sm leading-relaxed text-ink-2">
          {meta.path === "price"
            ? "Anyone can make the call with a qualifying feed round."
            : "Reported by a team wallet, with two hours to cancel a wrong report."}
        </p>
      </div>
      <div style={at(5)} className={`${cell} rise bg-cobalt-pale md:col-span-2`}>
        <span className="tag self-start">One transaction</span>
        <p className="mt-5 max-w-[24ch] font-display text-[clamp(1.75rem,2.8vw,2.5rem)] font-medium leading-[1.05] tracking-[-0.03em]">
          Buy {meta.symbol} only if {afterIf(meta.shortQuestion)}
        </p>
        <div className="mt-auto flex flex-wrap gap-2.5 pt-6">
          <Link href={`${APP_URL}/markets/${meta.id}/trade`} className="pill pill-dark group">
            Trade {meta.symbol} <Arrow />
          </Link>
          <Link href={`${APP_URL}/markets/${meta.id}`} className="pill pill-line">
            Read the rules
          </Link>
        </div>
      </div>
    </div>
  );
}

/** Every number on the impact card, explained, with the first market's live values. */
export function Figures() {
  const market = useMarkets().data?.find((x) => x.id === MARKETS[0].id);
  const { data: impact } = useImpact(market);
  const symbol = MARKETS[0].symbol;
  const where = impact ? `${symbol} · block ${impact.block.toLocaleString("en-US")}` : `${symbol} · reading the chain`;
  const cards: { label: string; value: string; sub: string; body: string; tone: string }[] = [
    {
      label: "If YES",
      value: usd(impact?.yes.price),
      sub: where,
      body: "The price of one share in the YES pool: what the market pays for the stock if the event happens.",
      tone: "on-cobalt bg-cobalt text-white",
    },
    {
      label: "If NO",
      value: usd(impact?.no.price),
      sub: where,
      body: "The same stock in the NO pool: its price if the event does not happen.",
      tone: "on-dark bg-obsidian text-alabaster",
    },
    {
      label: "Causal impact",
      value: signedUsd(impact?.impactUsd),
      sub: `${signedPct(impact?.impactPct)} of reference`,
      body: "YES minus NO, on 15-minute averages, so a single trade cannot move it alone.",
      tone: "bg-cyan text-ink",
    },
    {
      label: "Reference",
      value: usd(impact?.ref),
      sub: "Chainlink feed",
      body: "The stock's price feed. Display only: it never decides an outcome, and it freezes on weekends and holidays.",
      tone: "bg-paper",
    },
    {
      label: "Pool fee",
      value: "0.15%",
      sub: "Every swap",
      body: "All of it goes to the liquidity providers who seed both pools.",
      tone: "bg-paper",
    },
    {
      label: "Trade cap",
      value: "2%",
      sub: "Of the input-side reserve",
      body: "The app caps one trade at 2% of the pool, because the pools are small.",
      tone: "bg-cobalt-pale",
    },
  ];
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {cards.map((c, i) => (
        <li
          key={c.label}
          data-reveal
          style={{ "--d": `${(i % 3) * 0.08}s` } as CSSProperties}
          className={`flex min-h-[19rem] flex-col rounded-tile p-6 sm:p-7 ${c.tone}`}>
          <span className="eyebrow opacity-80">{c.label}</span>
          <span className="num mt-6 text-[clamp(3rem,5vw,4.25rem)] font-medium leading-none tracking-[-0.045em]">
            {c.value}
          </span>
          <span className="eyebrow mt-3 opacity-70">{c.sub}</span>
          <p className="mt-auto max-w-[34ch] pt-8 text-[15px] leading-relaxed">{c.body}</p>
        </li>
      ))}
    </ul>
  );
}

function TableRow({ meta, market, now }: { meta: MarketMeta; market: MarketView | undefined; now: number | undefined }) {
  const { data: impact } = useImpact(market);
  const td = "border-t border-white/10 px-3 py-5 align-top";
  return (
    <tr className="transition-colors hover:bg-white/[0.04]">
      <td className={`${td} num text-cyan`}>#{meta.id}</td>
      <td className={td}>
        <Link href={`${APP_URL}/markets/${meta.id}`} className="-my-2.5 inline-block py-2.5 font-display text-lg font-semibold hover:underline">
          {meta.symbol}
        </Link>
        <div className="text-xs text-mist">{meta.company}</div>
      </td>
      <td className={`${td} max-w-[30ch] leading-relaxed`}>{meta.shortQuestion}</td>
      <td className={`${td} num text-right text-cobalt-light`}>{usd(impact?.yes.price)}</td>
      <td className={`${td} num text-right`}>{usd(impact?.no.price)}</td>
      <td className={`${td} num text-right text-cyan`}>{signedUsd(impact?.impactUsd)}</td>
      <td className={`${td} text-mist`}>{meta.pathLabel}</td>
      <td className={td}>{market ? marketStatus(market, now).label : "—"}</td>
    </tr>
  );
}

/** The three launch markets side by side, on an Obsidian panel. */
export function MarketTable() {
  const { data: markets } = useMarkets();
  const now = useChainNow();
  const th = "px-3 pb-4 font-medium";
  return (
    <div className="on-dark rounded-frame bg-obsidian p-4 text-alabaster sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-4 px-3">
        <span className="tag h-9 px-4 text-[15px]">Launch markets</span>
        <span className="eyebrow inline-flex items-center gap-2 text-mist">
          <span className="pulse" aria-hidden /> Read from the chain
        </span>
      </div>
      <div className="mt-8 overflow-x-auto">
        <table className="w-full min-w-[880px] text-left text-sm">
          <thead className="eyebrow text-mist">
            <tr>
              <th className={th}>#</th>
              <th className={th}>Market</th>
              <th className={th}>Event</th>
              <th className={`${th} text-right`}>If YES</th>
              <th className={`${th} text-right`}>If NO</th>
              <th className={`${th} text-right`}>Gap</th>
              <th className={th}>Outcome from</th>
              <th className={th}>Status</th>
            </tr>
          </thead>
          <tbody>
            {MARKETS.map((m) => (
              <TableRow key={m.id} meta={m} market={markets?.find((x) => x.id === m.id)} now={now} />
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 max-w-[72ch] px-3 text-xs leading-relaxed text-mist">
        Current YES and NO pool prices from Uniswap v4; the gap uses 15-minute averages. MSTRc resolves from a
        Chainlink feed. NVDAc and TSLAc are reported by a team wallet.
      </p>
    </div>
  );
}

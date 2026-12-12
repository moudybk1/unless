"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { IS_DEPLOYED, IS_LOCAL, NETWORK } from "@/lib/chain";
import { amount, countdown, usd, utc } from "@/lib/format";
import { useBalances, useChainNow, useMarkets } from "@/lib/hooks";
import { marketMeta, RULES } from "@/lib/markets";
import { STOCK_DECIMALS, USDC_DECIMALS } from "@/lib/math";
import type { Impact, MarketView } from "@/lib/reads";
import { Landscape } from "./art";
import { marketStatus, useQuestion } from "./ImpactCard";

export const page = "mx-auto w-full max-w-[1200px] px-5 sm:px-8";

/** A page title in the landing's manner: a mono capital label over large, tight display type. */
export function PageHead({ label, title, children }: { label: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr] lg:items-end lg:gap-16">
      <div>
        <p className="eyebrow text-ink-2">{label}</p>
        <h1 className="display mt-4 text-[clamp(2.75rem,6vw,5rem)]">{title}</h1>
      </div>
      {children && <div className="max-w-[46ch] text-[clamp(1rem,1.3vw,1.125rem)] leading-relaxed text-ink-2">{children}</div>}
    </div>
  );
}

// Built once: the banner never changes, so the countdown's ticks never redraw a thousand flowers.
export const BANNER = (
  <div className="absolute inset-0 -z-10">
    <Landscape crop="0 300 1440 900" align="xMidYMid" className="size-full" />
  </div>
);

// The same valley cropped to its sky: room for a left-aligned title, the hills only along the bottom.
export const SKY_BANNER = (
  <div className="absolute inset-0 -z-10">
    <Landscape crop="0 180 1440 1000" align="xMidYMin" className="size-full" />
  </div>
);

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className={`${page} py-16`}>
      <div className="card max-w-[44rem] p-6 sm:p-8">
        <h1 className="text-[1.75rem] leading-tight">{title}</h1>
        <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-ink-2">{children}</div>
      </div>
    </div>
  );
}

/** Loads the markets once for a page and renders the right state when they cannot be shown. */
export function WithMarkets({ children }: { children: (markets: MarketView[]) => React.ReactNode }) {
  const { data, isError, error, refetch, isFetching } = useMarkets();
  if (!IS_DEPLOYED)
    return IS_LOCAL ? (
      <Notice title="The sandbox is not running yet">
        <p>
          The Unless contracts have not been deployed to the local chain. From the project folder, run{" "}
          <code className="num text-ink">./sandbox.sh</code> and reload this page.
        </p>
      </Notice>
    ) : (
      <Notice title={`Not deployed on ${NETWORK === "sepolia" ? "Base Sepolia" : "Base"} yet`}>
        <p>
          The Unless contracts have not been deployed to {NETWORK === "sepolia" ? "Base Sepolia" : "Base mainnet"}.
          Markets appear here once the addresses are added to the app.
        </p>
      </Notice>
    );
  if (isError)
    return (
      <Notice title="The chain could not be read">
        <p>{IS_LOCAL ? "Check that the local chain is running (./sandbox.sh)." : "Check your connection and try again."}</p>
        <p className="num text-xs">{(error as Error)?.message?.split("\n")[0]}</p>
        <button className="btn btn-sm btn-primary" onClick={() => refetch()} disabled={isFetching}>
          Try again
        </button>
      </Notice>
    );
  if (!data)
    return (
      <div className={`${page} space-y-4 py-12`} aria-busy="true" aria-label="Reading markets from the chain">
        <div className="skeleton h-16 w-72" />
        <div className="skeleton h-72 !rounded-tile" />
      </div>
    );
  // The contracts can be live before any market is created; every page below reads from a market.
  if (data.length === 0)
    return (
      <Notice title="No markets yet">
        <p>The Unless contracts are live, and the first markets have not been created yet. They appear here once they are.</p>
      </Notice>
    );
  return <>{children(data)}</>;
}

/** Resolves the market named by the route. */
export function WithMarket({ children }: { children: (market: MarketView) => React.ReactNode }) {
  const { id } = useParams<{ id: string }>();
  return (
    <WithMarkets>
      {(markets) => {
        const market = markets.find((m) => String(m.id) === id);
        return market ? (
          children(market)
        ) : (
          <Notice title="No such market">
            <p>
              There is no market {id}. <Link className="text-cobalt underline" href="/markets">See all markets.</Link>
            </p>
          </Notice>
        );
      }}
    </WithMarkets>
  );
}

const TABS: [string, string][] = [
  ["", "Overview"],
  ["/trade", "Trade"],
  ["/split", "Split and merge"],
  ["/liquidity", "Liquidity"],
  ["/resolve", "Resolve"],
];

export function MarketHeader({ market }: { market: MarketView }) {
  const meta = marketMeta(market.id)!;
  const path = usePathname();
  const now = useChainNow();
  const question = useQuestion(market);
  const status = marketStatus(market, now);
  const base = `/markets/${market.id}`;
  // On phones the tabs scroll sideways and the last ones start out of view: centre the current one.
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = tabs.current;
    const tab = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !tab) return;
    const offset = tab.getBoundingClientRect().left - nav.getBoundingClientRect().left;
    nav.scrollLeft += offset - (nav.clientWidth - tab.offsetWidth) / 2;
  }, [path]);
  const statusText: Record<string, string> = {
    open: now !== undefined ? `Trading freezes in ${countdown(market.freezeTime - now)}` : "Open",
    frozen: `Trading froze ${utc(market.freezeTime)}. Waiting for the outcome.`,
    yes: "Resolved YES. YES tokens redeem 1:1.",
    no: "Resolved NO. NO tokens redeem 1:1.",
    void: "Void. Every token redeems for half of its collateral.",
  };
  const frosted = "border-ink/20 bg-paper/75 text-ink backdrop-blur";
  // One header for every tab, so switching tabs never moves the tabs or the title.
  return (
    <div className={`${page} pt-6`}>
      <header className="grain relative isolate overflow-hidden rounded-frame px-5 pb-5 pt-5 sm:px-8 sm:pb-6 sm:pt-6">
        {SKY_BANNER}
        <Link href="/markets" className="pill pill-sm bg-paper/80 text-ink backdrop-blur hover:bg-paper">
          <svg width="14" height="10" viewBox="0 0 14 10" fill="none" aria-hidden>
            <path d="M14 5H2M5.5 1 1.5 5l4 4" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          All markets
        </Link>
        <div className="mt-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-4 sm:mt-7">
          <div className="min-w-0 max-w-[46rem]">
            <h1 className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="display text-[2.75rem] sm:text-[3.5rem]">{meta.symbol}</span>
              <span className="font-sans text-[15px] font-medium tracking-normal text-ink-2">
                {meta.company} · Market {market.id}
              </span>
            </h1>
            <p className="mt-3 max-w-[60ch] text-base leading-snug sm:text-[17px]">{question}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <p className={`tag ${frosted}`}>
              {status.key === "open" && <span className="pulse" aria-hidden />}
              <span className={status.key === "open" ? "num" : ""}>{statusText[status.key]}</span>
            </p>
            <p className={`tag ${frosted}`}>{meta.path === "attested" ? "Reported by the team" : "Resolves from Chainlink"}</p>
          </div>
        </div>
        <nav
          ref={tabs}
          aria-label="Market"
          className="mt-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full bg-paper/90 p-1 [scrollbar-width:none] shadow-[0_14px_30px_-18px_rgb(11_18_32/0.45)] backdrop-blur sm:mt-7"
        >
          {TABS.map(([suffix, label]) => {
            const href = base + suffix;
            const active = path === href;
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                aria-label={label}
                className={`pill pill-sm shrink-0 ${active ? "pill-dark" : "text-ink hover:bg-ink/[0.06]"}`}
              >
                {label === "Split and merge" ? (
                  <span>
                    Split<span className="hidden sm:inline">&nbsp;and merge</span>
                  </span>
                ) : (
                  label
                )}
              </Link>
            );
          })}
        </nav>
      </header>
    </div>
  );
}

/**
 * A market's resolution rules, each led by the outcome it settles, then the void rule. The tags sit
 * in their own column when the list has room for it and above the text when it does not.
 */
export function RulesList({ kind }: { kind: MarketView["resolverKind"] }) {
  // Only the price path names an outcome per rule; without those the tag column would stand empty.
  const columns = RULES[kind].some((r) => /^(YES|NO): /.test(r));
  return (
    <ul className="@container divide-y divide-line-soft text-[15px] leading-relaxed">
      {[...RULES[kind], RULES.void].map((r) => {
        const [, tag, text] = r.match(/^(YES|NO): (.*)$/) ?? (r === RULES.void ? [r, "Void", r] : [r, "", r]);
        return (
          <li key={r} className={`grid gap-x-4 gap-y-1.5 py-3 ${columns ? "@md:grid-cols-[4.5rem_minmax(0,1fr)]" : ""}`}>
            {tag && (
              <span>
                <span
                  className={`badge h-6 px-2.5 text-xs ${
                    tag === "YES" ? "border-cobalt text-cobalt" : tag === "NO" ? "border-ink text-ink" : "text-ink-2"
                  }`}
                >
                  {tag}
                </span>
              </span>
            )}
            <span className={`max-w-[68ch] text-ink-2 ${columns ? "@md:col-start-2" : ""}`}>{text[0].toUpperCase() + text.slice(1)}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function Arrow({ className = "" }: { className?: string }) {
  return (
    <svg width="14" height="10" viewBox="0 0 14 10" fill="none" aria-hidden className={className}>
      <path d="M0 5h12M8.5 1l4 4-4 4" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * The market's one decision, as two outcome fields: Cobalt for YES, Obsidian for NO. Each opens the
 * trade form with that outcome chosen. Once trading has stopped they show the prices without a link.
 */
export function SideChoice({
  market,
  impact,
  open,
  compact,
}: {
  market: MarketView;
  impact?: Impact;
  open: boolean;
  /** Shorter cells without the ticker, for a market card in a row of three. */
  compact?: boolean;
}) {
  const sides = [
    { o: "yes", lead: "If it happens", price: impact?.yes.price, tone: "on-cobalt bg-cobalt text-white hover:bg-cobalt-ink" },
    { o: "no", lead: "If it does not", price: impact?.no.price, tone: "on-dark bg-obsidian text-alabaster hover:bg-obsidian-2" },
  ] as const;
  return (
    <div className="grid grid-cols-2 gap-2">
      {sides.map((x) => {
        const body = (
          <>
            <span className="text-sm opacity-80">{x.lead}</span>
            <span
              className={`num mt-auto font-medium leading-none tracking-[-0.04em] ${
                compact ? "pt-4 text-[1.75rem]" : "pt-6 text-[clamp(1.5rem,2.6vw,2.25rem)]"
              }`}
            >
              {usd(x.price)}
            </span>
            <span className="mt-4 flex items-center justify-between gap-2 text-[15px] font-medium">
              {open ? (
                <span>
                  Buy<span className={compact ? "hidden" : "hidden sm:inline"}> {market.symbol}</span> if{" "}
                  {x.o.toUpperCase()}
                </span>
              ) : (
                `${x.o.toUpperCase()} pool price`
              )}
              {open && <Arrow className="shrink-0 transition-transform duration-200 group-hover:translate-x-1" />}
            </span>
          </>
        );
        const cls = `group flex flex-col rounded-panel p-4 transition-colors duration-200 ${
          compact ? "min-h-[8.5rem]" : "min-h-[10rem] sm:p-5"
        } ${x.tone}`;
        return open ? (
          <Link key={x.o} href={`/markets/${market.id}/trade?outcome=${x.o}`} className={cls}>
            {body}
          </Link>
        ) : (
          <div key={x.o} className={cls.replace(/hover:\S+/g, "")}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** The connected wallet's holdings in one market. */
export function BalancesCard({ market }: { market: MarketView }) {
  const { data: b } = useBalances(market);
  const s = market.symbol;
  const rows: [string, bigint | undefined, number][] = [
    [s, b?.stock, STOCK_DECIMALS],
    ["USDC", b?.usdc, USDC_DECIMALS],
    [`${s}-YES`, b?.stockYes, STOCK_DECIMALS],
    [`${s}-NO`, b?.stockNo, STOCK_DECIMALS],
    ["USDC-YES", b?.usdcYes, USDC_DECIMALS],
    ["USDC-NO", b?.usdcNo, USDC_DECIMALS],
  ];
  return (
    <section className="card p-5 sm:p-6">
      <h2 className="eyebrow text-ink-2">Your balances</h2>
      {b ? (
        <dl className="mt-3 divide-y divide-line-soft text-sm">
          {rows.map(([label, value, decimals], i) => (
            <div key={label} className={`flex items-baseline justify-between gap-4 py-2 ${i === 2 ? "!border-t-line" : ""}`}>
              <dt className="font-display font-semibold">{label}</dt>
              <dd className="num">{amount(value, decimals, decimals === 8 ? 6 : 2)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-3 text-sm text-ink-2">Connect a wallet to see what you hold in this market.</p>
      )}
    </section>
  );
}

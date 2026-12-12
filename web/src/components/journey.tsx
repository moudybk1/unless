"use client";

import { useQueries } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useSyncExternalStore } from "react";
import type { PublicClient } from "viem";
import { useConnection, usePublicClient } from "wagmi";
import { IS_SANDBOX } from "@/lib/chain";
import { countdown } from "@/lib/format";
import { mintTestTokens, useAttested, useChainNow, useTx } from "@/lib/hooks";
import { fetchBalances, type MarketView } from "@/lib/reads";
import { Arrow } from "./app";
import { ConnectButton, TxStatus } from "./ui";

/** The open market that freezes first: where a newcomer should start. */
export function firstMarket(markets: MarketView[], now: number | undefined) {
  const open = markets.filter((m) => m.state === 0 && (now === undefined || now < m.freezeTime));
  return [...(open.length ? open : markets)].sort((a, b) => a.freezeTime - b.freezeTime)[0];
}

/**
 * Where this wallet is on the way to its first conditional buy, read from the wallet and the chain.
 * Balances share their cache with useBalances, so no market is read twice.
 */
export function useJourney(markets: MarketView[]) {
  const { address, isConnected } = useConnection();
  const attested = useAttested();
  const client = usePublicClient() as PublicClient | undefined;
  const now = useChainNow();
  const results = useQueries({
    queries: markets.map((m) => ({
      queryKey: ["balances", m.id, address],
      queryFn: () => fetchBalances(client!, m, address!),
      enabled: !!client && !!address,
      refetchInterval: 15_000,
    })),
  });
  const loaded = !!address && results.every((r) => r.data);
  const held = markets.filter((_, i) => {
    const b = results[i]?.data;
    return !!b && b.stockYes + b.stockNo + b.usdcYes + b.usdcNo > 0n;
  });
  const bought = held.length > 0;
  const funded = bought || (results[0]?.data?.usdc ?? 0n) > 0n;
  const steps = [
    { key: "connect", title: "Connect a wallet", done: isConnected },
    { key: "sign", title: "Sign the statement", done: isConnected && attested },
    { key: "fund", title: IS_SANDBOX ? "Get test tokens" : "Have USDC on Base", done: loaded && funded },
    { key: "buy", title: "Make a conditional buy", done: loaded && bought },
    { key: "redeem", title: "Redeem after the outcome", done: false },
  ] as const;
  const current = steps.findIndex((s) => !s.done);
  return { steps, current, loaded, held, now, address, featured: firstMarket(markets, now) };
}

type JourneyState = ReturnType<typeof useJourney>;

// The guide can be put away on the home page; the choice is kept in this browser.
const HIDE_KEY = "unless:guide-hidden:v1";
const hideListeners = new Set<() => void>();
function useGuideHidden(): [boolean, (v: boolean) => void] {
  const hidden = useSyncExternalStore(
    (cb) => {
      hideListeners.add(cb);
      return () => {
        hideListeners.delete(cb);
      };
    },
    () => localStorage.getItem(HIDE_KEY) === "1",
    () => false,
  );
  const set = (v: boolean) => {
    if (v) localStorage.setItem(HIDE_KEY, "1");
    else localStorage.removeItem(HIDE_KEY);
    hideListeners.forEach((l) => l());
  };
  return [hidden, set];
}

/** What the current step asks for, and the one control that does it. */
function useStepDetail(j: JourneyState) {
  const tx = useTx();
  const f = j.featured;
  const trade = (o: "yes" | "no") => `/markets/${f.id}/trade?outcome=${o}`;
  const key = j.steps[j.current]?.key;

  if (key === "connect")
    return {
      body: "Unless reads prices and your balances straight from Base. Connect the wallet you want to trade with.",
      action: (
        <div className="w-full sm:w-72">
          <ConnectButton tone="light" />
        </div>
      ),
    };
  if (key === "sign")
    return {
      body: "Your wallet asks you to sign one statement that you are not a US resident. It costs no gas and is kept only in this browser.",
      action: <p className="text-sm font-medium">Check your wallet for the request.</p>,
    };
  if (key === "fund" && !j.loaded)
    return { body: "Reading your balances from the chain…", action: <div className="skeleton h-11 w-44 !rounded-full" /> };
  if (key === "fund")
    return IS_SANDBOX
      ? {
          body: "This is a sandbox. Mint 10,000 mock USDC and 50 of each mock stock to your wallet. They are test tokens with no value.",
          action: (
            <div className="w-full sm:w-auto">
              <button
                className="btn btn-primary w-full sm:w-auto"
                disabled={tx.busy}
                onClick={() => j.address && mintTestTokens(tx.send, j.address)}
              >
                {tx.busy ? "Minting…" : "Get test tokens"}
              </button>
              <TxStatus state={tx.state} />
            </div>
          ),
        }
      : {
          body: "You need about $1 of USDC on Base and a little ETH for gas. Once it is in this wallet, this step ticks itself off.",
          action: null,
        };
  if (key === "buy")
    return {
      body: `Start with ${f.symbol}: its trading freezes first. Pick YES or NO, enter an amount, and see what you hold under each outcome before you confirm.`,
      action: (
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <Link href={trade("yes")} className="btn btn-yes grow sm:grow-0">
            Buy {f.symbol} if YES
          </Link>
          <Link href={trade("no")} className="btn btn-ink grow sm:grow-0">
            Buy if NO
          </Link>
        </div>
      ),
    };
  // The last step: waiting for an outcome, or redeeming one.
  const settled = j.held.find((m) => m.state !== 0);
  const next = [...j.held].sort((a, b) => a.freezeTime - b.freezeTime)[0];
  return settled
    ? {
        body: `The outcome of ${settled.symbol} is set. Redeem the winning side of your tokens for real collateral.`,
        action: (
          <Link href="/portfolio" className="btn btn-primary">
            Open portfolio
          </Link>
        ),
      }
    : {
        body: `You hold conditional tokens in ${j.held.map((m) => m.symbol).join(", ")}.${
          next && j.now !== undefined && j.now < next.freezeTime
            ? ` ${next.symbol} trading freezes in ${countdown(next.freezeTime - j.now)}.`
            : ""
        } Once an outcome is set, redeem the winning side in your portfolio.`,
        action: (
          <Link href="/portfolio" className="btn btn-outline">
            See your positions
          </Link>
        ),
      };
}

function Mark({ state }: { state: "done" | "current" | "todo" }) {
  if (state === "done")
    return (
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-cobalt text-white">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden>
          <path d="M2.5 6.3 5 8.7l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      </span>
    );
  return (
    <span
      className={`grid size-6 shrink-0 place-items-center rounded-full border-2 ${state === "current" ? "border-ink" : "border-ink/15"}`}
    >
      {state === "current" && <span className="size-2 rounded-full bg-ink" />}
    </span>
  );
}

/**
 * The first-run guide, kept honest by the chain: each step ticks off when the wallet really has done it.
 * `wide` is the home page's track; `stack` is a side panel. `before` hides the stack once the wallet
 * has reached that step, so the trade form is not crowded by a guide it no longer needs.
 */
export function Journey({
  markets,
  layout = "wide",
  before,
  className = "",
}: {
  markets: MarketView[];
  layout?: "wide" | "stack";
  before?: number;
  className?: string;
}) {
  const j = useJourney(markets);
  const detail = useStepDetail(j);
  const [hidden, setHidden] = useGuideHidden();
  const titleId = useId();
  const done = j.steps.filter((s) => s.done).length;
  const state = (i: number) => (j.steps[i].done ? "done" : i === j.current ? "current" : "todo");
  const heading = j.current >= 4 ? "Your first buy is in" : "Your first conditional buy";

  if (before !== undefined && j.current >= before) return null;

  if (layout === "stack")
    return (
      <section aria-labelledby={titleId} className={`card p-5 sm:p-6 ${className}`}>
        <h2 id={titleId} className="text-[1.375rem] leading-tight">
          {heading}
        </h2>
        <p className="mt-1 text-sm text-ink-2">
          {done} of {j.steps.length} steps done
        </p>
        <ol className="mt-5 space-y-4">
          {j.steps.map((s, i) => (
            <li key={s.key} className="flex gap-3" aria-current={i === j.current ? "step" : undefined}>
              <Mark state={state(i)} />
              <div className="min-w-0 flex-1 pt-0.5">
                <p className={`text-[15px] leading-tight ${i === j.current ? "font-medium" : s.done ? "" : "text-ink-2"}`}>
                  {s.title}
                </p>
                {i === j.current && (
                  <div className="mt-2">
                    <p className="text-sm leading-relaxed text-ink-2">{detail.body}</p>
                    {detail.action && <div className="mt-3">{detail.action}</div>}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </section>
    );

  if (hidden)
    return (
      <div className={className}>
        <button className="pill pill-sm bg-paper text-ink shadow-[0_14px_30px_-18px_rgb(11_18_32/0.45)]" onClick={() => setHidden(false)}>
          Show the getting-started guide
        </button>
      </div>
    );

  // One row for the title, the track and the hide button; one well for the step in hand.
  return (
    <section
      aria-labelledby={titleId}
      className={`card p-5 shadow-[0_50px_90px_-50px_rgb(11_18_32/0.6)] sm:p-6 ${className}`}
    >
      <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
        <div className="min-w-0 flex-1 lg:max-w-[15rem] lg:flex-none">
          <h2 id={titleId} className="text-[1.375rem] leading-tight">
            {heading}
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            {done} of {j.steps.length} steps done
          </p>
        </div>
        <button
          className="pill pill-sm pill-line order-2 text-ink-2 hover:text-ink lg:order-3"
          onClick={() => setHidden(true)}
        >
          Hide<span className="hidden sm:inline">&nbsp;guide</span>
        </button>
        <ol className="order-3 grid w-full grid-cols-5 gap-1.5 pt-1.5 sm:gap-2 lg:order-2 lg:w-auto lg:flex-1">
          {j.steps.map((s, i) => (
            <li key={s.key} aria-current={i === j.current ? "step" : undefined}>
              <div
                className={`h-1.5 rounded-full transition-colors duration-300 ${
                  s.done ? "bg-cobalt" : i === j.current ? "bg-ink" : "bg-ink/10"
                }`}
              />
              <p
                className={`mt-2.5 hidden text-[13px] leading-snug sm:block ${
                  i === j.current ? "font-medium text-ink" : s.done ? "text-ink" : "text-ink-2"
                }`}
              >
                {s.done && <span className="sr-only">Done: </span>}
                {s.title}
              </p>
            </li>
          ))}
        </ol>
      </div>

      <div className="note mt-5 flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="min-w-0 max-w-[68ch]">
          <h3 className="flex items-center gap-2 text-[1.0625rem] leading-tight">
            <span className="sr-only">Next step: </span>
            {j.steps[j.current]?.title}
            {j.current < 4 && <Arrow className="text-ink-2" />}
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-ink-2">{detail.body}</p>
        </div>
        {detail.action && <div className="shrink-0">{detail.action}</div>}
      </div>
    </section>
  );
}

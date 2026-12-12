"use client";

import Link from "next/link";
import { PageHead, WithMarkets, page } from "@/components/app";
import { IS_SANDBOX, NETWORK } from "@/lib/chain";
import { utc } from "@/lib/format";
import type { MarketView } from "@/lib/reads";

/** Document 03: the one-page guide for testers. One conditional buy in Market 1, then redeem. */
function Steps({ m }: { m: MarketView }) {
  const steps: { title: string; body: React.ReactNode }[] = [
    {
      title: "Have a wallet on Base",
      body: IS_SANDBOX ? (
        <>
          This is the {NETWORK === "sepolia" ? "Base Sepolia" : "local"} sandbox: open <strong>Test tools</strong> at the
          top of the app and press <strong>Get test tokens</strong> for mock USDC and stock.
          {NETWORK === "sepolia" && " Gas is paid in Base Sepolia ETH from any Base Sepolia faucet."}
        </>
      ) : (
        "You need about $1 of USDC on Base and a little ETH for gas. Unless is not available to US residents."
      ),
    },
    {
      title: "Connect and sign the statement",
      body: `Press Connect wallet and choose a wallet from the list${
        NETWORK === "local" ? " (Test wallet: Trader holds test funds)" : "; Base Account works in any browser, phones included"
      }. Then sign the one-time statement that you are not a US resident. It costs no gas.`,
    },
    {
      title: `Buy ${m.symbol} only if YES, or only if NO`,
      body: (
        <>
          Open{" "}
          <Link href={`/markets/${m.id}/trade`} className="font-medium text-cobalt underline">
            Market {m.id} → Trade
          </Link>
          , pick <strong>If YES</strong> or <strong>If NO</strong>, enter {IS_SANDBOX ? "10" : "0.10"} USDC and check what
          you hold under each outcome.
          {!IS_SANDBOX && " The pools are small, so the form caps one trade at 2% of the pool."} The first time, approve
          USDC, then press Buy. If the event does not happen, you can redeem your USDC. If it does, you bought at the YES
          market price.
        </>
      ),
    },
    {
      title: "Wait for the outcome",
      body: (
        <>
          Trading freezes <span className="num">{utc(m.freezeTime)}</span>. The Chainlink BTC/USD feed decides the
          outcome with no reporter: YES as soon as a feed round meets the threshold before the deadline (
          <span className="num">{utc(m.deadline)}</span>), otherwise NO one hour after it. The{" "}
          <Link href={`/markets/${m.id}/resolve`} className="font-medium text-cobalt underline">
            Resolve page
          </Link>{" "}
          shows the status.
        </>
      ),
    },
    {
      title: "Redeem",
      body: (
        <>
          Once the outcome is set, open{" "}
          <Link href="/portfolio" className="font-medium text-cobalt underline">
            Portfolio
          </Link>{" "}
          and press Redeem on each winning token: the stock and the USDC are redeemed in separate transactions.
        </>
      ),
    },
  ];
  return (
    <ol className="mt-10 grid gap-3 sm:mt-14 lg:grid-cols-2 lg:gap-4">
      {steps.map((s, i) => (
        <li key={s.title} className="card flex gap-4 p-5 sm:p-6">
          <span
            aria-hidden
            className="num grid size-9 shrink-0 place-items-center rounded-full border border-line text-sm text-ink-2"
          >
            {i + 1}
          </span>
          <div>
            <h2 className="text-xl leading-tight">{s.title}</h2>
            <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-2">{s.body}</p>
          </div>
        </li>
      ))}
      <li className="note p-5 text-sm leading-relaxed sm:p-6 lg:col-span-2">
        The contracts are unaudited and the pools are small, so prices move with each trade. Transactions from team
        wallets are labelled on the{" "}
        <Link href="/usage" className="font-medium text-cobalt underline">
          Usage page
        </Link>{" "}
        and are not counted as use. This is not financial advice.
      </li>
    </ol>
  );
}

export default function GuidePage() {
  return (
    <WithMarkets>
      {(markets) => (
        <div className={`${page} py-10 sm:py-12`}>
          <PageHead label="For testers" title="Your first conditional buy">
            Five steps: one buy in Market 1, then a redemption once the outcome is set.
          </PageHead>
          <Steps m={markets.find((m) => m.resolverKind === "price") ?? markets[0]} />
        </div>
      )}
    </WithMarkets>
  );
}

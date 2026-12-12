"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useConnection, usePublicClient } from "wagmi";
import { feedAbi } from "@/lib/abi";
import { deployment, IS_DEPLOYED, IS_LOCAL, IS_SANDBOX, NETWORK } from "@/lib/chain";
import { usd } from "@/lib/format";
import { mintTestTokens, useResolver, useMarkets, useTx } from "@/lib/hooks";
import { MARKETS } from "@/lib/markets";
import { APP_URL, SITE_URL } from "@/lib/site";
import { AddressLink, ConnectButton, Logo, TxStatus } from "./ui";

// Two small drawn marks for the phone's bottom bar: two prices for Markets, a wallet for Portfolio.
const NAV_ICONS: Record<string, ReactNode> = {
  "/markets": <path d="M3.25 14V8.5M8 14V2.5M12.75 14V6" strokeLinecap="round" />,
  "/portfolio": (
    <>
      <rect x="1.75" y="3.75" width="12.5" height="9.5" rx="2.25" />
      <path d="M10.25 8.5h1.5" strokeLinecap="round" />
    </>
  ),
};

/**
 * The app's bar: the landing page's pill bar, hanging from the top edge and staying in view. On phones
 * it keeps only the logo and the wallet, like the landing bar, and the two destinations move to a
 * floating pill bar at the bottom, within reach of a thumb.
 */
export function AppHeader() {
  const path = usePathname();
  const link = (href: string, label: string, icon = false) => {
    const active = path === href || path.startsWith(`${href}/`);
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={`pill pill-sm ${icon ? "!px-5" : ""} ${active ? "pill-dark" : "text-ink hover:bg-ink/[0.06]"}`}
      >
        {icon && (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
            {NAV_ICONS[href]}
          </svg>
        )}
        {label}
      </Link>
    );
  };
  return (
    <>
      <header className="sticky top-0 z-40 px-2.5">
        <div className="mx-auto flex h-[60px] max-w-[1200px] items-center gap-6 rounded-b-panel bg-paper pl-4 pr-2.5 shadow-[0_14px_30px_-18px_rgb(11_18_32/0.35)] sm:h-[66px] sm:px-5">
          <Logo tone="light" className="[&_img]:h-6 sm:[&_img]:h-7" />
          <nav aria-label="App" className="hidden items-center gap-1 sm:flex">
            {link("/markets", "Markets")}
            {link("/portfolio", "Portfolio")}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <span className="tag hidden border-ink/20 text-ink-2 md:inline-flex">
              <span className="pulse" aria-hidden />
              {{ local: "Local sandbox", sepolia: "Base Sepolia", base: "Base" }[NETWORK]}
            </span>
            <ConnectButton />
          </div>
        </div>
      </header>
      <nav
        aria-label="App"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 pb-[max(14px,env(safe-area-inset-bottom))] sm:hidden"
      >
        <div className="pointer-events-auto flex gap-1 rounded-full border border-ink/[0.06] bg-paper/90 p-1 shadow-[0_18px_40px_-12px_rgb(11_18_32/0.45)] backdrop-blur">
          {link("/markets", "Markets", true)}
          {link("/portfolio", "Portfolio", true)}
        </div>
      </nav>
    </>
  );
}

/** Sandbox only: says plainly that nothing here is a market price, and holds the test tools. */
export function SandboxBar() {
  const client = usePublicClient();
  const queryClient = useQueryClient();
  const { address } = useConnection();
  const { data: markets } = useMarkets();
  const priceMarket = markets?.find((m) => m.resolverKind === "price");
  const { data: resolver } = useResolver(priceMarket);
  const tx = useTx();
  const [btc, setBtc] = useState("");
  const [note, setNote] = useState("");
  if (!IS_SANDBOX) return null;

  const latestBtc =
    resolver?.kind === "price" ? Number(resolver.latest.answer) / 10 ** resolver.feedDecimals : null;
  const threshold =
    resolver?.kind === "price" ? Number(resolver.threshold) / 10 ** resolver.feedDecimals : null;

  async function warp(seconds: number, label: string) {
    if (!client) return;
    const req = client.request as (a: { method: string; params: unknown[] }) => Promise<unknown>;
    await req({ method: "evm_increaseTime", params: [`0x${seconds.toString(16)}`] });
    await req({ method: "evm_mine", params: [] });
    await queryClient.invalidateQueries();
    setNote(`Chain time moved forward ${label}.`);
  }

  const faucet = () => address && mintTestTokens(tx.send, address);

  return (
    <div className="mx-auto mt-4 w-full max-w-[1200px] px-5 text-ink sm:px-8">
      <details className="group rounded-panel bg-cobalt-tint px-4 sm:px-5">
        <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm [&::-webkit-details-marker]:hidden">
          <span className="tag border-ink/25">Sandbox</span>
          <span className="sm:hidden">Not real prices.</span>
          <span className="hidden sm:inline">
            {IS_LOCAL ? "A local fork of Base" : "Base Sepolia, a test network,"} with mock tokens and a mock BTC feed.
            Nothing here is a market price.
          </span>
          <span className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/30 px-3 text-[13px] font-medium">
            <span className="hidden sm:inline">Test tools</span>
            <span className="sm:hidden">Tools</span>
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="transition-transform group-open:rotate-180">
              <path d="M1 3.5 5 7l4-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </span>
        </summary>
        {!IS_DEPLOYED ? (
          <p className="pb-4 text-sm">
            {IS_LOCAL ? (
              <>
                The contracts are not deployed on the local chain yet. Run <code className="num">./sandbox.sh</code>{" "}
                from the project folder.
              </>
            ) : (
              "The contracts are not deployed on Base Sepolia yet."
            )}
          </p>
        ) : (
          <div className={`grid gap-3 pb-4 pt-1 ${IS_LOCAL ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
            <div className="rounded-2xl bg-paper p-4">
              <h2 className="eyebrow text-ink-2">Test tokens</h2>
              <p className="mt-1 text-sm text-ink-2">
                Mints 10,000 mock USDC and 50 of each mock stock to the connected wallet.
                {!IS_LOCAL && " Gas is paid in Base Sepolia ETH, which any Base Sepolia faucet gives for free."}
              </p>
              <button className="btn btn-sm btn-ink mt-3" disabled={!address || tx.busy} onClick={faucet}>
                {address ? "Get test tokens" : "Connect a wallet first"}
              </button>
            </div>
            <div className="rounded-2xl bg-paper p-4">
              <h2 className="eyebrow text-ink-2">Mock BTC/USD feed</h2>
              <p className="mt-1 text-sm text-ink-2">
                Latest round <span className="num">{usd(latestBtc, 0)}</span>, Market 1 threshold{" "}
                <span className="num">{usd(threshold, 0)}</span>.
              </p>
              <form
                className="mt-3 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = Number(btc);
                  if (!address || !Number.isFinite(v) || v <= 0) return;
                  tx.send(`Push BTC round at ${usd(v, 0)}`, {
                    address: deployment.btcFeed,
                    abi: feedAbi,
                    functionName: "pushAnswer",
                    args: [BigInt(Math.round(v * 1e8))],
                  });
                }}
              >
                <label className="sr-only" htmlFor="sandbox-btc">
                  New BTC price in USD
                </label>
                <input
                  id="sandbox-btc"
                  className="field !min-h-9 !rounded-full !px-3.5 !text-sm"
                  inputMode="decimal"
                  placeholder={threshold ? String(threshold) : "52500"}
                  value={btc}
                  onChange={(e) => setBtc(e.target.value)}
                />
                <button className="btn btn-sm btn-ink" disabled={!address || tx.busy}>
                  Push round
                </button>
              </form>
            </div>
            {IS_LOCAL && (
              <div className="rounded-2xl bg-paper p-4">
                <h2 className="eyebrow text-ink-2">Chain time</h2>
                <p className="mt-1 text-sm text-ink-2">Moves the local chain's clock to test freeze and resolution.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(
                    [
                      [3600, "1 hour"],
                      [86400, "1 day"],
                      [7 * 86400, "7 days"],
                      [30 * 86400, "30 days"],
                    ] as const
                  ).map(([s, label]) => (
                    <button key={s} className="btn btn-sm btn-ink" onClick={() => warp(s, label)}>
                      +{label}
                    </button>
                  ))}
                </div>
                {note && (
                  <p className="mt-2 text-sm text-ink-2" role="status">
                    {note}
                  </p>
                )}
              </div>
            )}
            <div className="md:col-span-full">
              <TxStatus state={tx.state} />
            </div>
          </div>
        )}
      </details>
    </div>
  );
}

/** `lead` is a card that sits half over the footer's top edge (the landing page's closing call). */
export function Footer({ lead }: { lead?: ReactNode }) {
  const columns: [string, [string, string][]][] = [
    [
      "Product",
      [
        [`${SITE_URL}/#markets`, "Launch markets"],
        [`${SITE_URL}/#how`, "How it works"],
        [`${SITE_URL}/#limits`, "Rules and limits"],
        [`${SITE_URL}/#faq`, "Questions"],
        [`${APP_URL}/guide`, "Tester guide"],
      ],
    ],
    ["Markets", MARKETS.map((m) => [`${APP_URL}/markets/${m.id}`, m.symbol])],
    [
      "App",
      [
        [`${APP_URL}/markets`, "All markets"],
        [`${APP_URL}/portfolio`, "Portfolio"],
        [`${APP_URL}/usage`, "Usage"],
        ["/api/impact", "Causal impact JSON"],
      ],
    ],
  ];
  const contracts: [string, string][] = [
    ["Vault", deployment.vault],
    ["Hook", deployment.hook],
    ["Router", deployment.router],
  ];
  const label = "eyebrow text-mist";
  const link =
    "inline-flex min-h-8 items-center text-sm text-alabaster/85 underline-offset-4 transition-colors hover:text-alabaster hover:underline pointer-coarse:min-h-11";
  return (
    <footer className="mx-2.5 mb-2.5 mt-24">
      {lead && <div className="relative z-10">{lead}</div>}
      <div
        className={`on-dark rounded-frame bg-obsidian px-5 pb-7 text-alabaster sm:px-10 ${lead ? "-mt-40 pt-56" : "pt-12"}`}
      >
        <div className="mx-auto max-w-[1200px]">
          <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <Logo tone="dark" className="[&_img]:h-7" />
              <p className="mt-4 text-sm text-mist">Conditional stock markets on Base.</p>
            </div>
            <div className="grid grid-cols-2 gap-x-10 gap-y-6 sm:grid-cols-[repeat(3,auto)_minmax(13rem,auto)]">
              {/* On phones Product fills the left column and Markets and App stack on the right. */}
              {columns.map(([title, links], i) => (
                <nav key={title} aria-label={title} className={i === 0 ? "row-span-2 sm:row-span-1" : undefined}>
                  <h2 className={label}>{title}</h2>
                  <ul className="mt-3">
                    {links.map(([href, text]) => (
                      <li key={href}>
                        <Link className={link} href={href}>
                          {text}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              ))}
              <div className="col-span-2 sm:col-span-1">
                <h2 className={label}>Contracts</h2>
                {IS_DEPLOYED ? (
                  <dl className="mt-3 text-sm">
                    {contracts.map(([name, addr]) => (
                      <div key={name} className="flex min-h-8 items-center justify-between gap-6">
                        <dt className="text-mist">{name}</dt>
                        <dd className="text-alabaster/85">
                          <AddressLink address={addr} />
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="mt-3 text-sm text-mist">Not deployed on this network yet.</p>
                )}
              </div>
            </div>
          </div>
          <p className="mt-12 border-t border-white/10 pt-6 text-xs leading-relaxed text-mist">
            Stock tokens are available only to people in eligible regions outside the US. This is not financial advice.
            The contracts are unaudited.
          </p>
        </div>
      </div>
    </footer>
  );
}

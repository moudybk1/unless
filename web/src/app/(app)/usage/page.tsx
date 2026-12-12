"use client";

import { useQuery } from "@tanstack/react-query";
import type { PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { PageHead, WithMarkets, page } from "@/components/app";
import { AddressLink, Facts } from "@/components/ui";
import { deployment } from "@/lib/chain";
import { amount } from "@/lib/format";
import { USDC_DECIMALS } from "@/lib/math";
import { fetchUsage } from "@/lib/reads";

const usdc = (v: bigint) => `${amount(v, USDC_DECIMALS, 2)} USDC`;

function UsageFigures() {
  const client = usePublicClient() as PublicClient | undefined;
  const { data: u, isError, refetch, isFetching } = useQuery({
    queryKey: ["usage"],
    queryFn: () => fetchUsage(client!),
    enabled: !!client,
    refetchInterval: 30_000,
  });

  if (isError)
    return (
      <div className="card mt-10 max-w-[36rem] p-6 sm:mt-14">
        <p className="text-sm text-ink-2">The contract events could not be read from the chain.</p>
        <button className="btn btn-sm btn-primary mt-4" onClick={() => refetch()} disabled={isFetching}>
          Try again
        </button>
      </div>
    );
  if (!u)
    return (
      <div className="mt-10 space-y-4 sm:mt-14" aria-busy="true" aria-label="Reading contract events">
        <div className="skeleton h-56 !rounded-tile" />
      </div>
    );

  return (
    <div className="mt-10 grid items-start gap-3 sm:mt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:gap-4">
      <div className="space-y-3 lg:space-y-4">
        <section className="card p-5 sm:p-6">
          <h2 className="eyebrow text-ink-2">Since deployment, team wallets excluded</h2>
          <Facts
            rows={[
              ["Wallets that traded", <span key="w" className="num">{u.wallets}</span>],
              ["Conditional buys", <span key="b" className="num">{u.buys}</span>],
              ["Conditional sells", <span key="s" className="num">{u.sells}</span>],
              ["Trade volume", <span key="v" className="num">{usdc(u.volume)}</span>],
              ["Redemptions", <span key="r" className="num">{u.redemptions}</span>],
              ["Transactions", <span key="t" className="num">{u.transactions}</span>],
            ]}
          />
        </section>

        <section className="card overflow-hidden">
          <h2 className="eyebrow p-5 pb-0 text-ink-2 sm:px-6 sm:pt-6">By market</h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-y border-line-soft text-left font-mono text-[11px] uppercase tracking-[0.12em] text-ink-2">
                  <th className="px-5 py-3 font-medium sm:px-6">Market</th>
                  <th className="px-3 py-3 text-right font-medium">Wallets</th>
                  <th className="px-3 py-3 text-right font-medium">Buys</th>
                  <th className="px-3 py-3 text-right font-medium">Sells</th>
                  <th className="px-5 py-3 text-right font-medium sm:px-6">Volume</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {u.markets.map((m) => (
                  <tr key={m.id}>
                    <td className="px-5 py-3 font-display font-semibold sm:px-6">
                      {deployment.markets.find((d) => d.id === m.id)?.symbol}
                    </td>
                    <td className="num px-3 py-3 text-right">{m.wallets}</td>
                    <td className="num px-3 py-3 text-right">{m.buys}</td>
                    <td className="num px-3 py-3 text-right">{m.sells}</td>
                    <td className="num px-5 py-3 text-right sm:px-6">{usdc(m.volume)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="card p-5 sm:p-6">
        <h2 className="eyebrow text-ink-2">Team wallets</h2>
        <p className="mt-3 text-sm leading-relaxed text-ink-2">
          Transactions from these wallets are team transactions. They are left out of every figure on this page.
        </p>
        <Facts
          rows={[
            ...deployment.team.map(
              (w, i) => [`Wallet ${i + 1}`, <AddressLink key={w} address={w} />] as [string, React.ReactNode],
            ),
            ["Team transactions", <span key="tt" className="num">{u.teamTransactions}</span>],
          ]}
        />
        <p className="mt-3 text-xs text-ink-2">
          Read at block <span className="num">{u.block.toLocaleString("en-US")}</span>.
        </p>
      </section>
    </div>
  );
}

export default function UsagePage() {
  return (
    <WithMarkets>
      {() => (
        <div className={`${page} py-10 sm:py-12`}>
          <PageHead label="On-chain usage" title="Usage">
            Every figure is counted from the router&apos;s and the vault&apos;s events since deployment. Nothing
            here is estimated or stored.
          </PageHead>
          <UsageFigures />
        </div>
      )}
    </WithMarkets>
  );
}

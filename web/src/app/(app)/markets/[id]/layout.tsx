"use client";

import { MarketHeader, WithMarket, page } from "@/components/app";

export default function MarketLayout({ children }: { children: React.ReactNode }) {
  return (
    <WithMarket>
      {(market) => (
        <>
          <MarketHeader market={market} />
          <div className={`${page} py-8 sm:py-10`}>{children}</div>
        </>
      )}
    </WithMarket>
  );
}

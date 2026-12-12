import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Landscape } from "@/components/art";
import { Footer } from "@/components/chrome";
import { Arrow, Figures, LiveWindow, MarketTable, NavMenu } from "@/components/landing";
import { Motion } from "@/components/motion";
import { Logo } from "@/components/ui";
import { MARKETS, RULES } from "@/lib/markets";
import { APP_URL } from "@/lib/site";

const wrap = "mx-auto w-full max-w-[1200px] px-5 sm:px-8";
const h2 = "display mt-5 text-[clamp(2.5rem,5.4vw,4.5rem)]";
const lead = "text-[clamp(1rem,1.3vw,1.125rem)] leading-relaxed text-ink-2";
/** Delay for an intro, rise or reveal animation, in seconds. */
const d = (s: number) => ({ "--d": `${s}s` }) as CSSProperties;

const SECTIONS = [
  ["#markets", "Markets"],
  ["#how", "How it works"],
  ["#limits", "Rules and limits"],
  ["#faq", "Questions"],
] as const;

const BUILT_ON =["Base", "Uniswap v4", "Chainlink", "USDC", "Coinbase stock tokens"];

const STATEMENT = "A stock price blends every future into one number. The event inside it has no price at all.";
const QUESTION = "What is NVDA worth if revenue beats $135 billion?";

/** One span per word, numbered from `from`, so the statement can sharpen word by word on scroll. */
function Words({ text, from = 0 }: { text: string; from?: number }) {
  return text.split(" ").map((w, i) => (
    <span key={i}>
      <span className="word" style={{ "--i": from + i } as CSSProperties}>
        {w}
      </span>{" "}
    </span>
  ));
}

function Spark() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="shrink-0 opacity-70">
      <path d="M7 0c.6 3.6 2.4 5.4 7 7-4.6 1.6-6.4 3.4-7 7-.6-3.6-2.4-5.4-7-7 4.6-1.6 6.4-3.4 7-7Z" fill="currentColor" />
    </svg>
  );
}

const STEPS: [string, string][] = [
  [
    "The vault splits collateral",
    "1 unit of collateral becomes 1 YES token and 1 NO token. This happens for the stock token and for USDC, so a market has four conditional tokens.",
  ],
  [
    "Two pools price two outcomes",
    "Stock-YES trades against USDC-YES and stock-NO against USDC-NO, in Uniswap v4 pools. The YES pool's price is the stock's price if the event happens.",
  ],
  [
    "One transaction does both",
    "The router splits and swaps together. You send USDC and receive stock-YES plus USDC-NO, or the mirror image.",
  ],
  [
    "The winning side redeems",
    "A resolver sets the outcome. Winning-side tokens redeem 1:1 for the real collateral. Tokens on the losing side are worth nothing.",
  ],
];

const CHECKS: [string, string][] = [
  [
    "Prices come from the chain.",
    "Pool prices are read from Uniswap v4. Reference prices come from Chainlink feeds and are used for display only.",
  ],
  [
    "Outcomes follow written rules.",
    "Market 1 resolves from feed rounds, and anyone can make the call. Markets 2 and 3 are reported by the team, with two hours to cancel a wrong report.",
  ],
  [
    "The owner cannot touch collateral.",
    "No contract is upgradeable. The owner creates markets and registers pools. It cannot withdraw, pause or change a resolver.",
  ],
  [
    "The limits are stated.",
    "The contracts are unaudited. Pools are small, so the card is an indication, not a quote. Liquidity providers hold both sides but still carry trading risk.",
  ],
];

const FAQ: [string, string][] = [
  [
    "Who can use Unless?",
    "People outside the US with a wallet on Base, a few USDC and a little ETH for gas. US visitors cannot open the trading pages, and the first wallet connection signs a statement that you are not in the US and not sanctioned.",
  ],
  [
    "What do I hold after a conditional buy?",
    "You send USDC. The router splits it and swaps, so you receive the stock's YES token plus USDC-NO. If the event does not happen, you can redeem your USDC. If it does, you bought at the YES market price.",
  ],
  [
    "Who decides the outcome?",
    "MSTRc resolves from Chainlink BTC/USD feed rounds, and anyone can make the call. NVDAc and TSLAc are reported by a team wallet, which has two hours to cancel a wrong report before anyone can finalize it.",
  ],
  ["What if nobody resolves a market?", RULES.void],
  [
    "Can the team touch my collateral?",
    "No contract is upgradeable. The owner creates markets and registers pools. It cannot withdraw, pause or change a resolver.",
  ],
  [
    "Are the contracts audited?",
    "No. The contracts are unaudited, and the pools are small, so the impact card is an indication, not a quote.",
  ],
  [
    "What does a liquidity provider earn?",
    "Every swap pays a 0.15% fee, all of it to liquidity providers. Liquidity providers hold both sides but still carry trading risk.",
  ],
  [
    "Why do reference prices stop at weekends?",
    "Stock price feeds freeze on weekends and holidays. They are shown for reference only and never decide an outcome.",
  ],
];

/** Small label, large heading on the left; a paragraph and a link on the right. */
function Head({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr] lg:gap-16">
      <div>
        <p className="eyebrow text-ink-2">{label}</p>
        <h2 className={h2}>{title}</h2>
      </div>
      <div className="lg:pt-9">{children}</div>
    </div>
  );
}

function Closing() {
  return (
    <div className="on-dark relative isolate overflow-hidden rounded-frame text-alabaster">
      <div className="grain absolute inset-0 -z-10">
        <Landscape tone="dusk" crop="0 430 1440 860" align="xMidYMid" className="size-full" />
      </div>
      <div data-reveal className="max-w-[46rem] px-6 py-16 sm:px-14 sm:py-24">
        <p className="eyebrow text-alabaster/80">Your first conditional buy</p>
        <h2 className="display mt-5 text-[clamp(3rem,7vw,5.75rem)]">Trade the if</h2>
        <p className="mt-6 max-w-[42ch] text-[clamp(1rem,1.3vw,1.125rem)] leading-relaxed text-alabaster/90">
          Connect a wallet on Base, pick one of the three markets and buy the stock in the outcome you expect.
          You need a few USDC and a little ETH for gas.
        </p>
        <Link href={`${APP_URL}/markets`} className="pill pill-light group mt-8">
          Launch app <Arrow />
        </Link>
        <p className="eyebrow mt-4 text-alabaster/75">Not available to US residents</p>
      </div>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <Motion />
      <header className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-2.5">
        {/* Phones: a full-width bar like the app's, logo left and actions right. From 640px: the tab cut
            from the hero card's top edge, after the reference. */}
        <div className="nav-drop pointer-events-auto relative flex h-[60px] w-full items-center gap-4 rounded-b-panel bg-alabaster pl-4 pr-2 shadow-[0_14px_30px_-18px_rgb(11_18_32/0.35)] sm:h-[66px] sm:max-w-max sm:gap-8 sm:px-5 sm:pt-2.5">
          {/* Concave corners where the bar meets the hero card. */}
          <span aria-hidden className="absolute -left-5 top-2.5 hidden size-5 transition-opacity [[data-scrolled]_&]:opacity-0 bg-[radial-gradient(circle_at_0_100%,transparent_19.5px,var(--color-alabaster)_20px)] sm:block" />
          <span aria-hidden className="absolute -right-5 top-2.5 hidden size-5 transition-opacity [[data-scrolled]_&]:opacity-0 bg-[radial-gradient(circle_at_100%_100%,transparent_19.5px,var(--color-alabaster)_20px)] sm:block" />
          <Logo tone="light" className="[&_img]:h-6 sm:[&_img]:h-7" />
          <nav aria-label="Sections" className="hidden items-center gap-7 text-sm font-medium text-ink lg:flex">
            {SECTIONS.map(([href, label]) => (
              <a key={href} className="hover:underline" href={href}>
                {label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 text-ink sm:gap-2">
            <Link href={`${APP_URL}/markets`} className="pill pill-sm pill-dark">
              Launch app
            </Link>
            <NavMenu sections={SECTIONS} />
          </div>
        </div>
      </header>

      <main className="overflow-x-clip text-ink">
        {/* Hero: a painted landscape card, with the product window inside it */}
        <section className="relative isolate mx-2.5 mt-2.5 overflow-hidden rounded-frame">
          <div data-parallax className="grain absolute -inset-6 -z-10">
            <Landscape className="size-full" />
          </div>
          <div className="mx-auto max-w-[1100px] px-5 pt-36 text-center sm:pt-44">
            <h1 style={d(0.35)} className="intro display text-[clamp(3rem,8.4vw,7.5rem)]">
              Buy the stock
              <br /> only if it happens
            </h1>
            <p style={d(0.45)} className="intro mx-auto mt-7 max-w-[44rem] text-[clamp(1rem,1.4vw,1.1875rem)] leading-relaxed">
              Conditional stock markets on Base. Unless prices MSTRc, NVDAc and TSLAc twice, once if an event
              happens and once if it does not. If the event does not happen, you can redeem your USDC. If it does,
              you bought at the YES market price.
            </p>
            <div style={d(0.55)} className="intro mt-8 flex flex-wrap justify-center gap-2.5">
              <Link href={`${APP_URL}/markets`} className="pill pill-dark group">
                Launch app <Arrow />
              </Link>
              <a href="#how" className="pill pill-line">
                How it works
              </a>
            </div>
            <p style={d(0.6)} className="intro eyebrow mt-4 text-ink-2">
              Not available to US residents · contracts unaudited
            </p>
          </div>
          <div style={d(0.7)} className="intro-rise mx-auto mt-20 max-w-[1200px] px-2.5 sm:mt-28 sm:px-8">
            <LiveWindow />
          </div>
          <div className="pb-10 pt-16 text-alabaster sm:pb-14 sm:pt-20">
            <p className="eyebrow text-center text-alabaster/85">Built on</p>
            <div className="marquee mt-5 overflow-hidden">
              <div className="flex w-max">
                {[0, 1].map((copy) => (
                  <ul key={copy} aria-hidden={copy === 1 || undefined} className="flex shrink-0 items-center">
                    {[...BUILT_ON, ...BUILT_ON].map((name, i) => (
                      <li key={i} className="flex items-center" aria-hidden={i >= BUILT_ON.length || undefined}>
                        <span className="whitespace-nowrap px-8 font-display text-[clamp(1.75rem,3.2vw,2.75rem)] font-medium tracking-[-0.02em] sm:px-12">
                          {name}
                        </span>
                        <Spark />
                      </li>
                    ))}
                  </ul>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* The problem, as one centred statement */}
        <section className={`${wrap} py-28 text-center sm:py-40`}>
          <div
            data-progress="0.9 0.55"
            style={{ "--n": STATEMENT.split(" ").length + QUESTION.split(" ").length } as CSSProperties}
          >
            <p className="display mx-auto max-w-[24ch] text-[clamp(1.875rem,3.6vw,3.25rem)] !leading-[1.08] !tracking-[-0.025em]">
              <Words text={STATEMENT} />
            </p>
            <h2 className="display mx-auto mt-16 max-w-[17ch] text-[clamp(2.25rem,4.6vw,4.25rem)] !leading-[1]">
              <Words text={QUESTION} from={STATEMENT.split(" ").length} />
            </h2>
          </div>
          <p className={`mx-auto mt-7 max-w-[54ch] ${lead}`}>
            A trader who believes NVDA is worth more in that case cannot buy NVDA only in that case, and nobody
            can read from the market how much the event matters. Unless prices the stock twice, once for each
            outcome, and shows the gap between them.
          </p>
          <div data-reveal className="mx-auto mt-9 inline-flex flex-wrap items-center justify-center gap-1.5 rounded-tile bg-paper p-2">
            {MARKETS.map((m) => (
              <Link key={m.id} href={`${APP_URL}/markets/${m.id}`} className="pill pill-line border-ink/20">
                <span className="font-display font-semibold">{m.symbol}</span>
                <span className="text-ink-2">{m.company}</span>
              </Link>
            ))}
            <a href="#markets" className="pill pill-dark group">
              Compare all three <Arrow />
            </a>
          </div>
        </section>

        {/* Markets */}
        <section id="markets" className={`${wrap} scroll-mt-24 pb-24 sm:pb-32`}>
          <Head label="The launch markets" title="Three markets. One question each.">
            <p className={`max-w-[46ch] ${lead}`}>
              The MSTRc market resolves first, straight from a Chainlink feed. The NVDAc and TSLAc markets run into
              2027 and are reported by the team.
            </p>
            <Link href={`${APP_URL}/markets`} className="pill pill-line group mt-6">
              All markets <Arrow />
            </Link>
          </Head>
          <div data-reveal className="mt-12">
            <MarketTable />
          </div>
        </section>

        {/* Figures */}
        <section className={`${wrap} py-24 sm:py-32`}>
          <Head label="The figures" title="Every number, explained">
            <p className={`max-w-[46ch] ${lead}`}>
              The impact card reads two Uniswap v4 pools and one Chainlink feed. Here they are for{" "}
              {MARKETS[0].symbol}, read live from the chain.
            </p>
            <Link href={`${APP_URL}/markets/${MARKETS[0].id}`} className="pill pill-line group mt-6">
              Open the {MARKETS[0].symbol} market <Arrow />
            </Link>
          </Head>
          <div className="mt-12">
            <Figures />
          </div>
        </section>

        {/* How it works: a sticky heading beside a numbered line */}
        <section id="how" className={`${wrap} grid scroll-mt-24 gap-14 py-24 sm:py-32 lg:grid-cols-2 lg:gap-24`}>
          <div className="lg:sticky lg:top-32 lg:self-start">
            <p className="eyebrow text-ink-2">How it works</p>
            <h2 className={h2}>Split it. Trade one side. Redeem what won.</h2>
            <p className={`mt-6 max-w-[40ch] ${lead}`}>
              Four contracts on Base do the work: a vault, a Uniswap v4 hook, a router and a resolver for each
              market.
            </p>
            <Link href={`${APP_URL}/markets`} className="pill pill-dark group mt-8">
              Launch app <Arrow />
            </Link>
            <p className="eyebrow mt-4 text-ink-2">A wallet on Base · a few USDC · a little ETH</p>
          </div>
          <ol data-progress="0.6 0.6" className="relative">
            <span aria-hidden className="absolute inset-y-5 left-5 w-px bg-ink/15" />
            <span aria-hidden className="progress-fill absolute inset-y-5 left-5 w-px origin-top bg-ink" />
            {STEPS.map(([title, body], i) => (
              <li key={title} data-reveal className="relative grid grid-cols-[2.5rem_1fr] gap-6 pb-20 last:pb-0 sm:pb-28">
                <span className="num grid size-10 place-items-center rounded-full border border-ink bg-alabaster text-xs">
                  0{i + 1}
                </span>
                <div className="pt-1">
                  <h3 className="text-[clamp(1.375rem,2.2vw,1.875rem)] font-medium leading-tight tracking-[-0.02em]">
                    {title}
                  </h3>
                  <p className={`mt-3 max-w-[44ch] ${lead}`}>{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Rules and limits */}
        <section id="limits" className={`${wrap} scroll-mt-24 py-24 sm:py-32`}>
          <p className="eyebrow text-ink-2">Rules and limits</p>
          <h2 className={`${h2} max-w-[16ch]`}>Rules you can read. Numbers you can check.</h2>
          <p className={`mt-6 max-w-[48ch] ${lead}`}>
            Unless is a hackathon build and says so. This is what holds, and what does not.
          </p>
          <ul className="mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {CHECKS.map(([title, body], i) => (
              <li
                key={title}
                data-reveal
                style={d(i * 0.08)}
                className={`flex min-h-[21rem] flex-col rounded-tile p-6 ${i === 3 ? "bg-cobalt-tint" : "bg-paper"}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="num text-xs text-ink-2">0{i + 1}</span>
                  {i === 3 && <span className="tag text-cobalt">Read first</span>}
                </div>
                <h3 className="mt-8 text-[1.625rem] font-medium leading-[1.1] tracking-[-0.02em]">{title}</h3>
                <p className="mt-auto border-t border-ink/15 pt-5 text-[15px] leading-relaxed text-ink-2">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Questions */}
        <section id="faq" className={`${wrap} grid scroll-mt-24 gap-12 py-24 sm:py-32 lg:grid-cols-[1fr_1.3fr] lg:gap-20`}>
          <div className="lg:sticky lg:top-32 lg:self-start">
            <p className="eyebrow text-ink-2">Questions</p>
            <h2 className={h2}>What people ask before they trade</h2>
            <div className="mt-8 flex flex-wrap gap-2.5">
              <Link href={`${APP_URL}/markets`} className="pill pill-dark group">
                Launch app <Arrow />
              </Link>
              <Link href={`${APP_URL}/portfolio`} className="pill pill-line">
                Portfolio
              </Link>
            </div>
          </div>
          <div data-reveal className="faq border-t border-ink/15">
            {FAQ.map(([q, a], i) => (
              <details key={q} open={i === 0} className="border-b border-ink/15">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 py-5 text-[clamp(1.0625rem,1.5vw,1.25rem)] font-medium">
                  {q}
                  <span
                    aria-hidden
                    className="faq-mark grid size-7 shrink-0 place-items-center rounded-full border border-ink transition-transform duration-300 ease-out-expo"
                  >
                    <svg width="10" height="10" viewBox="0 0 10 10">
                      <path d="M5 0v10M0 5h10" stroke="currentColor" strokeWidth="1.3" />
                    </svg>
                  </span>
                </summary>
                <p className={`max-w-[60ch] pb-6 !text-[15px] ${lead}`}>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <Footer lead={<Closing />} />
    </>
  );
}

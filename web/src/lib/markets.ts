// Static market copy from document 01, "Launch markets". Prices, dates and state come from the chain.
import { deployment } from "./chain";

export type MarketMeta = {
  id: number;
  symbol: "MSTRc" | "NVDAc" | "TSLAc";
  company: string;
  /** `threshold` is the price-path threshold read from the resolver, already formatted. */
  question: (threshold?: string) => string;
  shortQuestion: string;
  path: "price" | "attested";
  pathLabel: string;
  source: string;
  notes: string[];
};

const COPY: Omit<MarketMeta, "id">[] = [
  {
    symbol: "MSTRc",
    company: "Strategy",
    question: (t) =>
      `Does the Chainlink BTC/USD feed record a price at or above ${t ?? "the threshold"} before the deadline?`,
    shortQuestion: "BTC/USD touches the threshold before the deadline",
    path: "price",
    pathLabel: "Chainlink price, automatic",
    source: "Feed rounds onchain",
    notes: [
      "The threshold is the feed price when the market is created × 1.04, rounded to the nearest $250.",
    ],
  },
  {
    symbol: "NVDAc",
    company: "NVIDIA",
    question: () =>
      "Is NVIDIA's revenue for Q4 of fiscal 2027, as stated in its earnings press release, at least $135 billion?",
    shortQuestion: "Q4 FY2027 revenue is at least $135 billion",
    path: "attested",
    pathLabel: "Attestation",
    source: "NVIDIA's press release",
    notes: [
      "NVIDIA's guidance for that quarter is $130 billion.",
      "The report date has not been announced and is expected in late February 2027, so the freeze is set earlier.",
    ],
  },
  {
    symbol: "TSLAc",
    company: "Tesla",
    question: () =>
      "Does Tesla officially announce that unsupervised Robotaxi service for public riders is running in a third US state, other than Texas and Florida?",
    shortQuestion: "Unsupervised Robotaxi runs in a third US state",
    path: "attested",
    pathLabel: "Attestation",
    source: "Tesla's official announcement",
    notes: [
      "As of November 2026 the unsupervised service was already running in Texas and Florida.",
    ],
  },
];

/**
 * Every market in the deployment, with its copy. A stock can have more than one: on mainnet the
 * rehearsal markets come first on the same vault.
 */
const DEPLOYED: MarketMeta[] = deployment.markets.flatMap((d) => {
  const copy = COPY.find((c) => c.symbol === d.symbol);
  return copy ? [{ ...copy, id: d.id }] : [];
});

export const marketMeta = (id: number) => DEPLOYED.find((m) => m.id === id);

/**
 * One market per stock, for the home page and the footer: the newest one in the deployment, so a
 * link never names a market that does not exist. Before anything is deployed, the launch copy.
 */
export const MARKETS: MarketMeta[] = DEPLOYED.length
  ? COPY.flatMap((c) => DEPLOYED.findLast((m) => m.symbol === c.symbol) ?? [])
  : COPY.map((c, i) => ({ ...c, id: i + 1 }));

export const STATE_LABEL = ["Open", "Resolved YES", "Resolved NO", "Void"] as const;

export const RULES = {
  price: [
    "YES: anyone calls resolveYes(roundId) with a feed round whose timestamp falls between market open and the deadline and whose price meets the threshold.",
    "NO: anyone calls resolveNo() from one hour after the deadline, if YES has not been resolved.",
    "Only a price recorded in a feed round counts. A brief spike between two rounds does not.",
  ],
  attested: [
    "A team wallet with a single key reports the outcome with propose(outcome, sourceUrl). YES may be proposed as soon as the source is published. NO may be proposed only after the deadline.",
    "For the next two hours the reporter can call cancel() to withdraw a wrong report.",
    "After two hours anyone calls finalize().",
  ],
  void: "Anyone can void the market if it is still open seven days after its deadline. Every token then redeems for half of its collateral.",
} as const;

export const ATTESTATION_STATEMENT =
  "I confirm that I am not a resident of the United States and that I am not located in, or a resident of, a sanctioned country. I understand that the Unless contracts are unaudited and that this is not financial advice.";

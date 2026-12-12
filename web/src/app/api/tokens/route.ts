// Token data panel (document 02): nav_price, multiplier and the update time for the three stock
// tokens, from Coinbase's public Tokenized Stocks API, through this one server route.
// nav_price is a reference value, never an execution price.
import baseJson from "@/lib/deployments/base.json";
import { pickTokenData, type TokenData, type TokenRow } from "@/lib/tokens";

const API = "https://api.coinbase.com/v1/tokenized-stocks";
const TTL = 5 * 60_000;
let cache: { at: number; data: Record<string, TokenData> } | undefined;

async function load(): Promise<Record<string, TokenData>> {
  // Typed here because the list can be empty (contracts live, no market yet), which TypeScript reads as never[].
  const markets: { stock: string; symbol: string }[] = baseJson.markets;
  const want = new Map(markets.map((m) => [m.stock.toLowerCase(), m.symbol]));
  const data: Record<string, TokenData> = {};
  let pageToken: string | undefined;
  // Reads at most 4 pages of 500 tokens; raise it if Coinbase lists more than 2,000.
  for (let page = 0; page < 4 && Object.keys(data).length < want.size; page++) {
    const url = new URL(API);
    url.searchParams.set("page_size", "500");
    if (pageToken) url.searchParams.set("page_token", pageToken);
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Coinbase's token API answered ${res.status}.`);
    const body = (await res.json()) as { tokens?: TokenRow[]; next_page_token?: string };
    Object.assign(data, pickTokenData(body.tokens ?? [], want));
    pageToken = body.next_page_token;
    if (!pageToken) break;
  }
  return data;
}

export async function GET() {
  try {
    if (!cache || Date.now() - cache.at > TTL) cache = { at: Date.now(), data: await load() };
    return Response.json(cache.data);
  } catch {
    return Response.json({ error: "Coinbase's token API could not be reached." }, { status: 502 });
  }
}

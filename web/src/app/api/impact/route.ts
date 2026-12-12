// JSON endpoint for causal impact (document 02, COULD): the same four card numbers
// per market, computed on the server from the same reads the app uses.
import { createPublicClient, http, type PublicClient } from "viem";
import { chain, IS_DEPLOYED, NETWORK, rpcUrl } from "@/lib/chain";
import { marketMeta, STATE_LABEL } from "@/lib/markets";
import { fetchImpact, fetchMarkets } from "@/lib/reads";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!IS_DEPLOYED)
    return Response.json({ error: `Unless is not deployed on ${NETWORK} yet.` }, { status: 503 });
  try {
    const client = createPublicClient({ chain, transport: http(rpcUrl) }) as PublicClient;
    const markets = await fetchMarkets(client);
    const data = await Promise.all(
      markets.map(async (m) => {
        const i = await fetchImpact(client, m);
        return {
          id: m.id,
          symbol: m.symbol,
          question: marketMeta(m.id)?.shortQuestion,
          state: STATE_LABEL[m.state],
          freezeTime: m.freezeTime,
          deadline: m.deadline,
          yesPrice: i.yes.price,
          noPrice: i.no.price,
          yesAverage15m: i.yes.avg,
          noAverage15m: i.no.avg,
          causalImpactUsd: i.impactUsd,
          causalImpactPct: i.impactPct,
          referencePrice: i.ref,
          block: Number(i.block),
        };
      }),
    );
    return Response.json({ network: NETWORK, chainId: chain.id, markets: data });
  } catch (e) {
    return Response.json(
      { error: "The chain could not be read.", detail: (e as Error).message.split("\n")[0] },
      { status: 502 },
    );
  }
}

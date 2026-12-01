import { proxyGatewaySse } from "@/app/lib/agent-gateway";

export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return proxyGatewaySse(request, `/sessions/${encodeURIComponent(id)}/turns`);
}

import { proxyGatewayJson } from "@/app/lib/agent-gateway";

export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return proxyGatewayJson(request, `/sessions/${encodeURIComponent(id)}/abort`, { method: "POST" });
}

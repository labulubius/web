import { proxyGatewayJson } from "@/app/lib/agent-gateway";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return proxyGatewayJson(request, `/sessions/${encodeURIComponent(id)}`);
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const body = await request.text();
  return proxyGatewayJson(request, `/sessions/${encodeURIComponent(id)}`, { method: "PATCH", body });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return proxyGatewayJson(request, `/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
}

import { proxyGatewayJson } from "@/app/lib/agent-gateway";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const agent = searchParams.get("agent") || "claude";
  return proxyGatewayJson(request, `/mcp?agent=${encodeURIComponent(agent)}`);
}

export async function POST(request: Request) {
  const body = await request.text();
  return proxyGatewayJson(request, "/mcp", { method: "POST", body });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const agent = searchParams.get("agent") || "claude";
  const name = searchParams.get("name") || "";
  return proxyGatewayJson(
    request,
    `/mcp?agent=${encodeURIComponent(agent)}&name=${encodeURIComponent(name)}`
  , { method: "DELETE" });
}

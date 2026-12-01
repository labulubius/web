import { proxyGatewayJson } from "@/app/lib/agent-gateway";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return proxyGatewayJson(request, "/sessions");
}

export async function POST(request: Request) {
  const body = await request.text();
  return proxyGatewayJson(request, "/sessions", { method: "POST", body });
}

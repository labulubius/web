import { proxyGatewayJson } from "@/app/lib/agent-gateway";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return proxyGatewayJson(request, "/health");
}

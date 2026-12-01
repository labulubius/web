import { proxyGatewayJson } from "@/app/lib/agent-gateway";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.text();
  return proxyGatewayJson(request, "/ws-ticket", { method: "POST", body: body || "{}" });
}

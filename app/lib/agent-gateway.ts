import "server-only";

import { NextResponse } from "next/server";
import { requireSiteAdmin } from "./admin-auth";

function gatewayConfig() {
  const url = (process.env.AGENT_GATEWAY_URL || "http://127.0.0.1:30150").replace(/\/+$/, "");
  const secret = process.env.AGENT_GATEWAY_SECRET || "";
  if (!secret) {
    throw new Error("AGENT_GATEWAY_SECRET is not configured.");
  }
  return { url, secret };
}

export async function gatewayFetch(path: string, init: RequestInit = {}) {
  const { url, secret } = gatewayConfig();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${secret}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  return fetch(`${url}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
}

export async function requireAdminOrError(request: Request): Promise<NextResponse | null> {
  try {
    const admin = await requireSiteAdmin(request);
    if (!admin) {
      return NextResponse.json({ error: "Administrator sign-in required." }, { status: 401 });
    }
    return null;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication unavailable." },
      { status: 503 }
    );
  }
}

export async function proxyGatewayJson(
  request: Request,
  gatewayPath: string,
  init: RequestInit = {}
): Promise<NextResponse> {
  const denied = await requireAdminOrError(request);
  if (denied) return denied;

  try {
    const upstream = await gatewayFetch(gatewayPath, init);
    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        "Content-Type": upstream.headers.get("Content-Type") || "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Mac mini agent gateway is offline or unreachable." },
      { status: 503 }
    );
  }
}

export async function proxyGatewaySse(
  request: Request,
  gatewayPath: string
): Promise<Response> {
  const denied = await requireAdminOrError(request);
  if (denied) return denied;

  const body = await request.text();
  try {
    const upstream = await gatewayFetch(gatewayPath, {
      method: "POST",
      body,
      signal: request.signal,
    });
    if (!upstream.ok || !upstream.body) {
      const text = await upstream.text();
      return new NextResponse(text || JSON.stringify({ error: "Upstream error" }), {
        status: upstream.status || 502,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Mac mini agent gateway is offline or unreachable." },
      { status: 503 }
    );
  }
}

import { NextResponse } from "next/server";
import { proxyGatewayJson } from "@/app/lib/agent-gateway";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const action = searchParams.get("action") || "roots";
  const cwd = searchParams.get("cwd") || "";
  const rel = searchParams.get("rel") || "";
  const q = searchParams.get("q") || "";
  const file = searchParams.get("file") || "";

  if (action === "roots") {
    return proxyGatewayJson(request, "/workspace/roots");
  }
  if (action === "tree") {
    return proxyGatewayJson(
      request,
      `/workspace/tree?cwd=${encodeURIComponent(cwd)}&rel=${encodeURIComponent(rel)}`
    );
  }
  if (action === "search") {
    return proxyGatewayJson(
      request,
      `/workspace/search?cwd=${encodeURIComponent(cwd)}&q=${encodeURIComponent(q)}`
    );
  }
  if (action === "file") {
    return proxyGatewayJson(
      request,
      `/workspace/file?cwd=${encodeURIComponent(cwd)}&rel=${encodeURIComponent(rel)}`
    );
  }
  if (action === "git") {
    return proxyGatewayJson(
      request,
      `/workspace/git?cwd=${encodeURIComponent(cwd)}&file=${encodeURIComponent(file)}`
    );
  }
  return NextResponse.json({ error: "Invalid workspace action" }, { status: 400 });
}

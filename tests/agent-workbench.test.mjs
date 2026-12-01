import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");

test("all /api/agents route handlers enforce admin authentication via agent-gateway", () => {
  const routes = [
    "app/api/agents/health/route.ts",
    "app/api/agents/ws-ticket/route.ts",
    "app/api/agents/sessions/route.ts",
    "app/api/agents/sessions/[id]/route.ts",
    "app/api/agents/sessions/[id]/turns/route.ts",
    "app/api/agents/sessions/[id]/btw/route.ts",
    "app/api/agents/sessions/[id]/abort/route.ts",
    "app/api/agents/mcp/route.ts",
    "app/api/agents/workspace/route.ts",
  ];
  for (const rel of routes) {
    const content = fs.readFileSync(path.join(root, rel), "utf8");
    assert.match(content, /proxyGateway(Json|Sse)/, `${rel} must proxy through authenticated agent-gateway`);
  }
  const gw = fs.readFileSync(path.join(root, "app/lib/agent-gateway.ts"), "utf8");
  assert.match(gw, /requireSiteAdmin/, "agent-gateway must enforce requireSiteAdmin");
});

test("/agents page wraps workbench inside SiteShell and OwnerGate", () => {
  const page = fs.readFileSync(path.join(root, "app/agents/page.tsx"), "utf8");
  assert.match(page, /SiteShell/);
  assert.match(page, /OwnerGate/);
  assert.match(page, /AgentWorkbench/);
});

test("DesktopPane requests a vnc-scoped one-time ticket and never persists VNC passwords", () => {
  const desktop = fs.readFileSync(path.join(root, "app/agents/desktop-pane.tsx"), "utf8");
  assert.match(desktop, /\/api\/agents\/ws-ticket/);
  assert.match(desktop, /purpose:\s*"vnc"/);
  assert.doesNotMatch(desktop, /localStorage/);
});

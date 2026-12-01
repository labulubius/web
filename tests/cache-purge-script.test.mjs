import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");

test("purge-cf-cache.sh purges /, /about, and /nav with Accept: text/html and checks MISS -> HIT", () => {
  const script = fs.readFileSync(path.join(root, "scripts/purge-cf-cache.sh"), "utf8");
  assert.match(script, /"headers":\{"Accept":"text\/html"\}/);
  assert.match(script, /\$\{main_origin\}\//);
  assert.match(script, /\$\{main_origin\}\/about/);
  assert.match(script, /\$\{main_origin\}\/nav/);
  assert.doesNotMatch(script, /purge_everything/);
  assert.match(script, /MISS/);
  assert.match(script, /HIT/);
});

test("deploy.sh verifies Cloudflare edge HTML freshness after restart", () => {
  const deploy = fs.readFileSync(path.join(root, "deploy.sh"), "utf8");
  assert.match(deploy, /verify-edge-freshness\.sh/);
});

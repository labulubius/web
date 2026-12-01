import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const scriptPath = path.resolve(import.meta.dirname, "../scripts/health-check.sh");

const mockCurl = `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(process.env.MOCK_CURL_LOG, JSON.stringify(args) + "\\n");
if (args.includes("https://cloudflare-dns.com/dns-query")) {
  const name = args.find((arg) => arg.startsWith("name="))?.slice(5);
  const type = args.find((arg) => arg.startsWith("type="))?.slice(5);
  const overrides = JSON.parse(process.env.MOCK_DNS_RESPONSES || "{}");
  const response = overrides[\`\${name}:\${type}\`] ?? overrides[type] ?? { Status: 3 };
  process.stdout.write(typeof response === "string" ? response : JSON.stringify(response));
} else if (args.includes("--write-out")) {
  process.stdout.write(process.env.MOCK_RETIRED_HTTP_STATUS || "404");
} else if (args.some((arg) => arg.endsWith("/api/health"))) {
  process.stdout.write('{"status":"ok"}');
}
`;

async function withMockCurl(env, run) {
  const dir = await mkdtemp(path.join(tmpdir(), "labulubius-health-"));
  const log = path.join(dir, "curl.jsonl");
  try {
    const curl = path.join(dir, "curl");
    await writeFile(curl, mockCurl);
    await chmod(curl, 0o755);
    await writeFile(log, "");
    const execute = () => execFileAsync("bash", [scriptPath], {
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        MOCK_CURL_LOG: log,
        MAIN_ORIGIN: "https://main.example",
        RETIRED_DRIVE_HOSTNAME: "retired.example",
        RETIRED_AGENT_HOSTNAME: "retired-agent.example",
        RETIRED_PIWEB_HOSTNAME: "retired-piweb.example",
        RETIRED_CLOUDCLI_HOSTNAME: "retired-cloudcli.example",
        ...env,
      },
    });
    const readLog = async () => (await readFile(log, "utf8")).trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
    await run(execute, readLog);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test("health requires DNS NXDOMAIN for every retired host record type and 404 for retired routes", async () => {
  await withMockCurl({}, async (execute, readLog) => {
    const { stdout } = await execute();
    assert.match(stdout, /retired DNS retired\.example \(NXDOMAIN\)/);
    assert.match(stdout, /retired DNS retired-agent\.example \(NXDOMAIN\)/);
    assert.match(stdout, /retired DNS retired-piweb\.example \(NXDOMAIN\)/);
    assert.match(stdout, /retired DNS retired-cloudcli\.example \(NXDOMAIN\)/);
    const requests = await readLog();
    const dns = requests.filter((args) => args.includes("https://cloudflare-dns.com/dns-query"));
    assert.equal(dns.length, 12);
    const probed = requests.filter((args) => args.includes("--write-out")).map((args) => args[args.length - 1]);
    for (const pathname of ["/drive", "/api/drive", "/drive/file/retired", "/feeds", "/api/news", "/pi", "/pi/session", "/pi-web", "/cloudcli"]) {
      assert.ok(probed.includes(`https://main.example${pathname}`), pathname);
    }
  });
});

test("health rejects resolvable, empty-success, failing or malformed DNS replies", async (t) => {
  const badReplies = [
    ["A still resolves", { A: { Status: 0, Answer: [{ type: 1, data: "192.0.2.1" }] } }],
    ["AAAA still resolves", { AAAA: { Status: 0, Answer: [{ type: 28, data: "2001:db8::1" }] } }],
    ["CNAME still exists", { CNAME: { Status: 0, Answer: [{ type: 5, data: "tunnel.example." }] } }],
    ["NODATA is not NXDOMAIN", { A: { Status: 0 } }],
    ["SERVFAIL is not NXDOMAIN", { A: { Status: 2 } }],
    ["answers contradict NXDOMAIN", { A: { Status: 3, Answer: [{ type: 1, data: "192.0.2.1" }] } }],
    ["missing DNS status", { A: {} }],
    ["malformed JSON", { A: "not-json" }],
  ];
  for (const [label, replies] of badReplies) {
    await t.test(label, async () => {
      await withMockCurl({ MOCK_DNS_RESPONSES: JSON.stringify(replies) }, async (execute) => {
        await assert.rejects(execute, /Expected retired DNS NXDOMAIN/);
      });
    });
  }
});

test("health rejects any retired route returning non-404", async () => {
  await withMockCurl({ MOCK_RETIRED_HTTP_STATUS: "200" }, async (execute) => {
    await assert.rejects(execute, /Expected retired path to return 404/);
  });
});

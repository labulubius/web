import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function loadTs(relativePath) {
  const source = readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    fileName: relativePath,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const loaded = { exports: {} };
  new Function("require", "module", "exports", compiled.outputText)(
    (id) => { throw new Error(`Unexpected import: ${id}`); },
    loaded,
    loaded.exports,
  );
  return loaded.exports;
}

const { identifyImage, decodeDataImage, iconCandidates } = loadTs("app/api/nav/icon/helpers.ts");

test("identifyImage recognizes PNG, JPEG, GIF, WEBP, AVIF, ICO/CUR, and SVG variants", () => {
  assert.deepEqual(identifyImage(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0])), { contentType: "image/png", extension: "png" });
  assert.deepEqual(identifyImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), { contentType: "image/jpeg", extension: "jpg" });
  assert.deepEqual(identifyImage(new TextEncoder().encode("GIF89a...")), { contentType: "image/gif", extension: "gif" });
  assert.deepEqual(identifyImage(new TextEncoder().encode("RIFF1234WEBP")), { contentType: "image/webp", extension: "webp" });
  assert.deepEqual(identifyImage(new TextEncoder().encode("\x00\x00\x00\x1cftypavif")), { contentType: "image/avif", extension: "avif" });
  assert.deepEqual(identifyImage(new Uint8Array([0, 0, 1, 0, 1, 0])), { contentType: "image/x-icon", extension: "ico" });
  assert.deepEqual(identifyImage(new Uint8Array([0, 0, 2, 0, 1, 0])), { contentType: "image/x-icon", extension: "ico" });
  assert.deepEqual(identifyImage(new TextEncoder().encode("\uFEFF<!-- comment -->\n<svg viewBox='0 0 16 16'></svg>")), { contentType: "image/svg+xml", extension: "svg" });
  assert.deepEqual(identifyImage(new TextEncoder().encode("<!DOCTYPE svg><svg></svg>")), { contentType: "image/svg+xml", extension: "svg" });
  assert.equal(identifyImage(new TextEncoder().encode("<html><body>Not an image</body></html>")), null);
});

test("decodeDataImage decodes base64 PNG and URL-encoded SVG data URIs safely", () => {
  const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);
  const pngResult = decodeDataImage(`data:image/png;base64,${pngBytes.toString("base64")}`);
  assert.equal(pngResult?.contentType, "image/png");
  assert.equal(pngResult?.extension, "png");
  assert.equal(pngResult?.bytes.byteLength, pngBytes.byteLength);

  const svgResult = decodeDataImage("data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E%3C%2Fsvg%3E");
  assert.equal(svgResult?.contentType, "image/svg+xml");
  assert.equal(svgResult?.extension, "svg");

  assert.equal(decodeDataImage("data:text/html;base64,PGh0bWw+"), null);
});

test("iconCandidates prioritizes apple-touch-icon and standard icons over mask-icon and preserves data URIs", () => {
  const html = `
    <head>
      <link rel="mask-icon" href="/pinned.svg" color="#000">
      <link rel="icon" sizes="32x32" href="/favicon-32.png">
      <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
      <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E">
    </head>
  `;
  const candidates = iconCandidates(html, "https://example.com/docs/page");
  assert.equal(candidates[0], "https://example.com/apple-touch-icon.png");
  assert.equal(candidates[1], "data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E");
  assert.equal(candidates[2], "https://example.com/favicon-32.png");
  assert.equal(candidates[3], "https://example.com/pinned.svg");
});

test("icon route includes compression handling, browser user agent, and multi-provider fallbacks", () => {
  const route = readFileSync(new URL("../app/api/nav/icon/route.ts", import.meta.url), "utf8");
  const network = readFileSync(new URL("../app/lib/public-network.ts", import.meta.url), "utf8");

  assert.match(route, /createGunzip/);
  assert.match(route, /createBrotliDecompress/);
  assert.match(route, /Chrome\//);
  assert.doesNotMatch(route, /IMAGE_ACCEPT.*image\/avif/);
  assert.match(route, /www\.google\.com\/s2\/favicons/);
  assert.match(network, /isIP\(address\) === 4/);
});

test("navigator does not surface an error banner when background icon import fails", () => {
  const directory = readFileSync(new URL("../app/nav/nav-directory.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(directory, /Website saved, but its icon could not be stored/);
});

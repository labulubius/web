import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const shell = readFileSync(new URL("../app/site-shell.tsx", import.meta.url), "utf8");
const auth = readFileSync(new URL("../app/site-auth.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const require = createRequire(new URL("../app/site-auth.tsx", import.meta.url));

// Render the real AccountControl with an in-memory auth context, without calling
// Supabase or adding test-only exports to the production component.
const compiled = ts.transpileModule(`${auth}\nexport { SiteAuthContext };`, {
  fileName: "site-auth.tsx",
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
});
const loaded = { exports: {} };
const localRequire = (name) => {
  if (name === "./accessible-dialog") return { AccessibleDialog: () => null };
  if (name === "./lib/session-idle") return { clearActivity() {}, isIdleExpired: () => false, markActive() {}, readLastActive: () => null };
  if (name === "./lib/supabase") return { getSupabaseBrowserClient: () => { throw new Error("Unexpected network client"); } };
  return require(name);
};
new Function("require", "module", "exports", compiled.outputText)(localRequire, loaded, loaded.exports);
const { AccountControl, SiteAuthContext } = loaded.exports;

function account(value) {
  return renderToStaticMarkup(createElement(SiteAuthContext.Provider, {
    value: { supabase: {}, user: null, isAdmin: false, loading: false, authError: "", retryAuth() {}, ...value },
  }, createElement(AccountControl)));
}

test("toolbar shell icons share an 18px size without changing navigation", () => {
  const sizes = [...shell.matchAll(/size=\{(\d+)\}/g)].map((match) => Number(match[1]));
  assert.equal(sizes.length, 4);
  assert.ok(sizes.every((size) => size === 18));
  for (const route of ["/", "/nav", "/about"]) assert.ok(shell.includes(`href: "${route}"`));
  assert.match(shell, /aria-current=\{active === href \? "page" : undefined\}/);
});


for (const [name, value, label, iconCount, disabled] of [
  ["signed out", {}, "Sign in", 1, false],
  ["initial loading", { loading: true }, "Checking account", 1, true],
  ["owner", { user: {}, isAdmin: true }, "Sign out", 2, false],
  ["read-only user", { user: {}, isAdmin: false }, "Sign out", 2, false],
  ["owner rechecking", { user: {}, isAdmin: true, loading: true }, "Checking account", 2, true],
  ["auth error", { authError: "Account service is temporarily unavailable." }, "Sign in", 1, false],
]) {
  test(`account toolbar: ${name} retains a name, tooltip and uniform icons`, () => {
    const html = account(value);
    assert.match(html, new RegExp(`aria-label="${label}"`));
    assert.match(html, /title="[^"]+"/);
    const icons = [...html.matchAll(/<svg\b[^>]*>/g)].map(([tag]) => tag);
    assert.equal(icons.length, iconCount);
    for (const tag of icons) {
      assert.match(tag, /width="18"/);
      assert.match(tag, /height="18"/);
      assert.match(tag, /stroke-width="2"/);
    }
    assert.equal(/disabled=""/.test(html), disabled);
    if (value.user) assert.match(html, value.isAdmin ? /Owner|Checking…/ : /Read only/);
  });
}

test("toolbar dimensions preserve the frame and center mobile controls", () => {
  const desktop = styles.split("@media (max-width: 760px)")[0];
  const mobile = styles.split("@media (max-width: 760px)")[1].split("@media (prefers-reduced-motion")[0];
  assert.match(desktop, /\.tool-bar \{[^}]*min-height: 48px/);
  assert.match(desktop, /\.tool-bar svg \{ flex: none; \}/);
  assert.match(desktop, /\.sidebar-toggle \{[^}]*align-self: center[^}]*justify-content: center[^}]*min-height: 47px/);
  for (const selector of ["account-control", "theme-control"]) {
    assert.match(desktop, new RegExp(`\\.${selector} \\{[^}]*gap: 6px; height: 32px;`));
  }
  assert.match(mobile, /\.tool-bar \{ height: 43px; min-height: 43px; \}/);
  assert.match(mobile, /\.tool-bar nav a \{[^}]*height: 34px; justify-content: center; min-width: 43px/);
  assert.match(mobile, /\.mobile-sidebar-toggle \{[^}]*height: 34px; min-height: 34px; min-width: 43px; width: 43px/);
  assert.match(mobile, /\.account-control, \.theme-control \{[^}]*height: 34px; justify-content: center; padding: 0; width: 34px/);
  assert.match(mobile, /\.account-control > svg:last-child:not\(:first-child\) \{ display: none; \}/);
});

test("mobile sidebar backdrop stacks above task header and composer overlays", () => {
  const mobile = styles.split("@media (max-width: 760px)")[1].split("@media (prefers-reduced-motion")[0];
  const tasksCss = readFileSync(new URL("../app/tasks/tasks.css", import.meta.url), "utf8");
  const backdropZ = Number(mobile.match(/\.plasma-desktop \.mobile-sidebar-backdrop \{[^}]*z-index: (\d+)/)?.[1]);
  const sidebarZ = Number(mobile.match(/\.plasma-desktop :is\(\.places-sidebar, \.directory-sidebar\) \{[^}]*z-index: (\d+)/)?.[1]);
  const dialogZ = Number(styles.match(/\.dialog-backdrop \{[^}]*z-index: (\d+)/)?.[1]);
  const taskHeaderZ = Number(tasksCss.match(/\.task-header \{[^}]*z-index: (\d+)/)?.[1]);
  const composerDetailsZ = Number(tasksCss.match(/\.task-composer-details \{[^}]*z-index: (\d+)/)?.[1]);

  assert.ok(backdropZ > taskHeaderZ, `expected backdrop z-index (${backdropZ}) > task-header (${taskHeaderZ})`);
  assert.ok(backdropZ > composerDetailsZ, `expected backdrop z-index (${backdropZ}) > task-composer-details (${composerDetailsZ})`);
  assert.ok(sidebarZ > backdropZ, `expected mobile sidebar z-index (${sidebarZ}) > backdrop (${backdropZ})`);
  assert.ok(dialogZ > sidebarZ, `expected dialog-backdrop z-index (${dialogZ}) > mobile sidebar (${sidebarZ})`);
});

test("sidebar layouts lock height and scroll sidebars independently from main content", () => {
  const desktop = styles.split("@media (max-width: 760px)")[0];
  const mobile = styles.split("@media (max-width: 760px)")[1].split("@media (prefers-reduced-motion")[0];
  const navCss = readFileSync(new URL("../app/nav/nav.css", import.meta.url), "utf8");
  const tasksCss = readFileSync(new URL("../app/tasks/tasks.css", import.meta.url), "utf8");

  assert.match(desktop, /\.about-layout \{[^}]*height: 100%; min-height: 0; overflow: hidden;/);
  assert.match(desktop, /\.about-content \{[^}]*height: 100%; min-height: 0; min-width: 0; overflow-x: hidden; overflow-y: auto;/);
  assert.match(desktop, /\.places-sidebar \{[^}]*height: 100%; min-height: 0; min-width: 0; overflow-x: hidden; overflow-y: auto;/);
  assert.match(navCss, /\.directory-view \{[^}]*height: 100%; min-height: 0; overflow: hidden;/);
  assert.match(navCss, /\.directory-sidebar \{[^}]*height: 100%; min-height: 0; min-width: 0; overflow-x: hidden; overflow-y: auto;/);
  assert.match(navCss, /\.directory-content \{[^}]*height: 100%; min-height: 0; min-width: 0; overflow-x: hidden; overflow-y: auto;/);
  assert.match(tasksCss, /\.task-layout \{[^}]*height: 100%; min-height: 0; overflow: hidden;/);
  assert.match(mobile, /\.plasma-desktop :is\(\.places-sidebar, \.directory-sidebar\) \{[^}]*height: auto;/);
});

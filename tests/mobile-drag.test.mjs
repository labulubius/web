import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");

test("Tasks uses MouseSensor + TouchSensor (no PointerSensor touch conflict) and locks touch-action while dragging", () => {
  const manager = fs.readFileSync(path.join(root, "app/tasks/task-manager.tsx"), "utf8");
  const css = fs.readFileSync(path.join(root, "app/tasks/tasks.css"), "utf8");
  assert.match(manager, /useSensor\(MouseSensor/);
  assert.match(manager, /useSensor\(TouchSensor/);
  assert.doesNotMatch(manager, /useSensor\(PointerSensor/);
  assert.match(manager, /data-dragging-task/);
  assert.match(css, /-webkit-touch-callout:\s*none/);
  assert.match(css, /data-dragging-task="true"[\s\S]*touch-action:\s*none/);
});

test("Nav suppresses mobile link long-press callout and locks touch-action while dragging sites or groups", () => {
  const dir = fs.readFileSync(path.join(root, "app/nav/nav-directory.tsx"), "utf8");
  const items = fs.readFileSync(path.join(root, "app/nav/nav-items.tsx"), "utf8");
  const css = fs.readFileSync(path.join(root, "app/nav/nav.css"), "utf8");
  assert.match(dir, /useSensor\(MouseSensor/);
  assert.match(dir, /useSensor\(TouchSensor,\s*\{\s*activationConstraint:\s*\{\s*delay:\s*180/);
  assert.match(dir, /data-dragging-site/);
  assert.match(items, /onContextMenu=/);
  assert.match(items, /onTouchStart=/);
  assert.match(css, /-webkit-touch-callout:\s*none/);
  assert.match(css, /data-dragging-site="true"[\s\S]*touch-action:\s*none/);
});

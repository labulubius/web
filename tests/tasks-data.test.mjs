import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, writeFile, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
function compile(file, imports, environment) {
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  const exports = {};
  new Function("require", "exports", "process", code)((id) => Object.hasOwn(imports, id) ? imports[id] : require(id), exports, environment);
  return exports;
}
const projectOrder = compile("app/tasks/project-order.ts", {}, process);
const taskTypes = compile("app/tasks/task-types.ts", {}, process);
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "tasks-regression-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const server = compile("app/lib/tasks-server.ts", { "server-only": {}, "../tasks/project-order": projectOrder, "../tasks/task-types": taskTypes }, {
    env: { TASKS_DATA_DIR: root }, cwd: () => process.cwd(),
  });
  return { ...server, root };
}
const range = { startDate: "2026-10-10", endDate: "2026-10-15" };

test("uncategorized task descriptions and dates survive create, update and reload", async (t) => {
  const api = await fixture(t);
  let data = await api.createTask({ title: "Report", description: " First line\nSecond line ", ...range });
  const id = data.tasks[0].id;
  assert.equal(data.version, 6);
  assert.equal(data.tasks[0].projectId, null);
  assert.equal(data.tasks[0].description, "First line\nSecond line");
  assert.deepEqual(await api.loadTaskData(), data);
  data = await api.updateTask(id, { title: "Updated report" });
  assert.equal(data.tasks[0].description, "First line\nSecond line");
  assert.equal(data.tasks[0].endDate, range.endDate);
  data = await api.updateTask(id, { description: "", startDate: null, endDate: null });
  assert.equal(data.tasks[0].description, "");
  assert.equal(data.tasks[0].startDate, null);
  data = await api.updateTask(id, { description: "New description", ...range });
  assert.equal(data.tasks[0].description, "New description");
  assert.equal(data.tasks[0].startDate, range.startDate);
  assert.deepEqual(await api.loadTaskData(), data);
  data = await api.createTask({ title: "No optional fields" });
  assert.equal(data.tasks.at(-1).title, "No optional fields");
  assert.equal(data.tasks.at(-1).description, "");
  assert.equal(data.tasks.at(-1).startDate, null);
});

test("start and due dates persist independently through create and update", async (t) => {
  const api = await fixture(t);
  let data = await api.createTask({ title: "Deadline", endDate: "2026-11-04" });
  const id = data.tasks[0].id;
  assert.equal(data.tasks[0].startDate, null);
  assert.equal(data.tasks[0].endDate, "2026-11-04");
  assert.deepEqual(await api.loadTaskData(), data);

  data = await api.updateTask(id, { startDate: "2026-11-01" });
  assert.equal(data.tasks[0].startDate, "2026-11-01");
  assert.equal(data.tasks[0].endDate, "2026-11-04");
  data = await api.updateTask(id, { endDate: null });
  assert.equal(data.tasks[0].startDate, "2026-11-01");
  assert.equal(data.tasks[0].endDate, null);
  assert.deepEqual(await api.loadTaskData(), data);

  data = await api.updateTask(id, { startDate: null, endDate: "2026-11-06" });
  assert.equal(data.tasks[0].startDate, null);
  assert.equal(data.tasks[0].endDate, "2026-11-06");
  data = await api.createTask({ title: "Started", startDate: "2026-11-02" });
  assert.equal(data.tasks.at(-1).title, "Started");
  assert.equal(data.tasks.at(-1).startDate, "2026-11-02");
  assert.equal(data.tasks.at(-1).endDate, null);
  assert.deepEqual(await api.loadTaskData(), data);
});

test("moving out of or deleting a project preserves task descriptions and dates", async (t) => {
  const api = await fixture(t);
  let data = await api.createProject({ name: "Course" });
  const projectId = data.projects.find(({ name }) => name === "Course").id;
  data = await api.createTask({ title: "Report", description: "Keep me", projectId, ...range });
  const id = data.tasks[0].id;
  data = await api.updateTask(id, { projectId: null });
  assert.equal(data.tasks[0].projectId, null);
  assert.equal(data.tasks[0].startDate, range.startDate);
  await api.updateTask(id, { projectId });
  data = await api.deleteProject(projectId);
  assert.deepEqual(data.projects.map(({ id }) => id), [taskTypes.TASK_ARCHIVE_PROJECT_ID]);
  assert.equal(data.tasks[0].projectId, null);
  assert.equal(data.tasks[0].description, "Keep me");
  assert.equal(data.tasks[0].startDate, range.startDate);
  assert.equal(data.tasks[0].endDate, range.endDate);
  assert.deepEqual(await api.loadTaskData(), data);
});

test("invalid descriptions and date ordering never overwrite existing data", async (t) => {
  const api = await fixture(t);
  const data = await api.createTask({ title: "Original", description: "x".repeat(300), ...range });
  const id = data.tasks[0].id;
  const invalid = [
    { description: "x".repeat(301) }, { description: null }, { description: 12 },
    { startDate: "2026-02-30" }, { endDate: "2026-10-09" }, { startDate: "2026-10-16" },
  ];
  for (const patch of invalid) {
    await assert.rejects(api.updateTask(id, patch), /Invalid/);
    await assert.rejects(api.createTask({ title: "Invalid", ...range, ...patch }), /Invalid/);
    assert.deepEqual(await api.loadTaskData(), data);
  }
});

for (const version of [1, 2, 3, 4, 5]) {
  test(`version ${version} tasks migrate to descriptions without losing dates`, async (t) => {
    const api = await fixture(t);
    const task = {
      id: "11111111-1111-4111-8111-111111111111", title: "Old task", projectId: null,
      createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z",
      ...(version === 1 ? { date: range.startDate, notes: "", completedAt: null, startMinute: null, durationMinutes: 30 } : range),
      ...(version === 2 ? { notes: "" } : {}),
      ...(version >= 4 ? { description: "" } : {}),
    };
    await writeFile(path.join(api.root, "tasks.json"), JSON.stringify({ version, tasks: [task], projects: [] }));
    const data = await api.loadTaskData();
    assert.equal(data.version, 6);
    assert.equal(data.tasks[0].description, "");
    assert.equal(data.tasks[0].startDate, range.startDate);
    assert.equal(data.tasks[0].endDate, version === 1 ? range.startDate : range.endDate);
    assert.deepEqual(JSON.parse(await readFile(path.join(api.root, "tasks.json"), "utf8")), data);
    assert.deepEqual(await api.loadTaskData(), data);
  });
}

test("invalid stored description is rejected rather than silently discarded", async (t) => {
  const api = await fixture(t);
  const data = await api.createTask({ title: "Task" });
  data.tasks[0].description = "x".repeat(301);
  await writeFile(path.join(api.root, "tasks.json"), JSON.stringify(data));
  await assert.rejects(api.loadTaskData(), /Stored task data is invalid/);
});

test("Archive supports ordinary project rename, deletion and recreation", async (t) => {
  const api = await fixture(t);
  let data = await api.loadTaskData();
  assert.deepEqual(data.projects.map(({ id, name }) => ({ id, name })), [{ id: taskTypes.TASK_ARCHIVE_PROJECT_ID, name: "Archive" }]);
  data = await api.createProject({ name: "Course" });
  assert.deepEqual(data.projects.map(({ name }) => name), ["Archive", "Course"]);
  data = await api.createTask({ title: "Later", projectId: taskTypes.TASK_ARCHIVE_PROJECT_ID, ...range });
  assert.equal(taskTypes.isArchivedTask(data.tasks[0]), true);
  data = await api.updateProject(taskTypes.TASK_ARCHIVE_PROJECT_ID, { name: "Storage" });
  assert.equal(data.projects[0].name, "Storage");
  assert.equal(data.tasks[0].projectId, taskTypes.TASK_ARCHIVE_PROJECT_ID);
  data = await api.deleteProject(taskTypes.TASK_ARCHIVE_PROJECT_ID);
  assert.deepEqual(data.projects.map(({ name }) => name), ["Course"]);
  assert.equal(data.tasks[0].projectId, null);
  assert.deepEqual(await api.loadTaskData(), data, "version 6 must not recreate a deleted Archive");
  data = await api.createProject({ name: "Archive" });
  assert.equal(data.projects.at(-1).id, taskTypes.TASK_ARCHIVE_PROJECT_ID);
});

test("an existing Archive project migrates to the stable system ID", async (t) => {
  const api = await fixture(t);
  const previousId = "11111111-1111-4111-8111-111111111111";
  const taskId = "22222222-2222-4222-8222-222222222222";
  const timestamp = "2026-10-01T00:00:00.000Z";
  await writeFile(path.join(api.root, "tasks.json"), JSON.stringify({
    version: 4,
    projects: [{ id: previousId, name: "archive", createdAt: timestamp, updatedAt: timestamp }],
    tasks: [{ id: taskId, title: "Later", description: "", projectId: previousId, ...range, createdAt: timestamp, updatedAt: timestamp }],
  }));
  const data = await api.loadTaskData();
  assert.deepEqual(data.projects.map(({ id, name }) => ({ id, name })), [{ id: taskTypes.TASK_ARCHIVE_PROJECT_ID, name: "Archive" }]);
  assert.equal(data.tasks[0].projectId, taskTypes.TASK_ARCHIVE_PROJECT_ID);
  assert.deepEqual(JSON.parse(await readFile(path.join(api.root, "tasks.json"), "utf8")), data);
});


test("Important state persists and Archive tasks can stay Important", async (t) => {
  const api = await fixture(t);
  let data = await api.createTask({ title: "Archived favorite", projectId: taskTypes.TASK_ARCHIVE_PROJECT_ID, isImportant: true });
  const id = data.tasks[0].id;
  assert.equal(data.tasks[0].isImportant, true);
  assert.equal(data.tasks[0].importantSortOrder, 0);
  assert.equal(taskTypes.isArchivedTask(data.tasks[0]), true);
  data = await api.updateTask(id, { isImportant: false });
  assert.equal(data.tasks[0].isImportant, false);
  assert.equal(data.tasks[0].importantSortOrder, null);
  data = await api.updateTask(id, { isImportant: true });
  assert.equal(data.tasks[0].importantSortOrder, 0);
  assert.deepEqual(await api.loadTaskData(), data);
});

test("base and Important orders persist independently", async (t) => {
  const api = await fixture(t);
  let data = await api.createTask({ title: "First", isImportant: true });
  data = await api.createTask({ title: "Second", isImportant: true });
  data = await api.createTask({ title: "Third" });
  assert.deepEqual(data.tasks.map((task) => task.title), ["First", "Second", "Third"]);
  const byTitle = new Map(data.tasks.map((task) => [task.title, task.id]));
  const baseIds = [byTitle.get("First"), byTitle.get("Third"), byTitle.get("Second")];
  data = await api.reorderStoredTasks({ mode: "base", taskIds: baseIds });
  assert.deepEqual(data.tasks.map((task) => task.title), ["First", "Third", "Second"]);
  data = await api.reorderStoredTasks({ mode: "important", taskIds: [byTitle.get("Second"), byTitle.get("First")] });
  assert.deepEqual(data.tasks.map((task) => task.title), ["First", "Third", "Second"]);
  assert.deepEqual(data.tasks.filter((task) => task.isImportant).sort((a, b) => a.importantSortOrder - b.importantSortOrder).map((task) => task.title), ["Second", "First"]);
  assert.deepEqual(await api.loadTaskData(), data);
});

test("invalid task orders and Important fields do not overwrite data", async (t) => {
  const api = await fixture(t);
  const data = await api.createTask({ title: "Task", isImportant: true });
  const id = data.tasks[0].id;
  for (const input of [
    { mode: "base", taskIds: [] },
    { mode: "base", taskIds: [id, id] },
    { mode: "base", taskIds: ["unknown"] },
    { mode: "important", taskIds: [] },
  ]) await assert.rejects(api.reorderStoredTasks(input), /Invalid task order/);
  await assert.rejects(api.updateTask(id, { isImportant: "yes" }), /Invalid task/);
  await assert.rejects(api.updateTask(id, { importantSortOrder: 9 }), /Invalid task/);
  assert.deepEqual(await api.loadTaskData(), data);
});

test("two server instances sharing one data directory do not lose concurrent writes", async (t) => {
  const first = await fixture(t);
  const second = compile("app/lib/tasks-server.ts", { "server-only": {}, "../tasks/project-order": projectOrder, "../tasks/task-types": taskTypes }, {
    env: { TASKS_DATA_DIR: first.root }, cwd: () => process.cwd(), pid: process.pid,
  });
  const titles = Array.from({ length: 24 }, (_, index) => `Task ${index}`);
  await Promise.all(titles.map((title, index) => (index % 2 ? second : first).createTask({ title })));
  const stored = await first.loadTaskData();
  assert.deepEqual(stored.tasks.map((task) => task.title).sort(), [...titles].sort());
  assert.deepEqual((await readdir(first.root)).filter((name) => name.startsWith(".tasks")), [], "no lock or temporary file is left behind");
});

test("a stale lock left by a crashed process is recovered", async (t) => {
  const api = await fixture(t);
  const lock = path.join(api.root, ".tasks.lock");
  await writeFile(lock, "999999:crashed");
  const old = new Date(Date.now() - 60_000);
  await utimes(lock, old, old);
  const data = await api.createTask({ title: "After crash" });
  assert.equal(data.tasks.length, 1);
  assert.deepEqual((await readdir(api.root)).filter((name) => name.startsWith(".tasks")), []);
});

test("multiple projects persist on a task and deleting one keeps the remaining projects", async (t) => {
  const api = await fixture(t);
  let data = await api.createProject({ name: "Course" });
  data = await api.createProject({ name: "Work" });
  const courseId = data.projects.find(({ name }) => name === "Course").id;
  const workId = data.projects.find(({ name }) => name === "Work").id;

  data = await api.createTask({ title: "Shared report", projectIds: [courseId, workId, courseId] });
  const id = data.tasks[0].id;
  assert.deepEqual(data.tasks[0].projectIds, [courseId, workId]);
  assert.equal(data.tasks[0].projectId, courseId);
  assert.deepEqual(await api.loadTaskData(), data);

  data = await api.updateTask(id, { projectIds: [workId, taskTypes.TASK_ARCHIVE_PROJECT_ID] });
  assert.deepEqual(data.tasks[0].projectIds, [workId, taskTypes.TASK_ARCHIVE_PROJECT_ID]);
  assert.equal(data.tasks[0].projectId, workId);
  assert.equal(taskTypes.isArchivedTask(data.tasks[0]), true);

  data = await api.deleteProject(workId);
  assert.deepEqual(data.tasks[0].projectIds, [taskTypes.TASK_ARCHIVE_PROJECT_ID]);
  assert.equal(data.tasks[0].projectId, taskTypes.TASK_ARCHIVE_PROJECT_ID);
  assert.deepEqual(await api.loadTaskData(), data);

  await assert.rejects(api.updateTask(id, { projectIds: ["not-a-uuid"] }), /Invalid project/);
});

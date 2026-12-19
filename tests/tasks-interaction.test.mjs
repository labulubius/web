import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync("app/tasks/task-manager.tsx", "utf8");
const parsed = ts.createSourceFile("tasks.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const component = parsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === "TaskWorkspace");
const deletion = component.body.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === "deleteTask");
const list = parsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === "TaskList");
const row = parsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === "SortableTaskRow");
const dateLabel = parsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === "taskDateLabel");
const compile = (node) => ts.transpileModule(node.getText(parsed), { compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: "h" } }).outputText;
const taskTypesSource = readFileSync("app/tasks/task-types.ts", "utf8");
const taskTypesExports = {};
new Function("exports", ts.transpileModule(taskTypesSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText)(taskTypesExports);
const { taskProjectIds } = taskTypesExports;
const archiveProjectId = "00000000-0000-4000-8000-000000000001";
const task = { id: "task-1", title: "A long task title", projectId: null, projectIds: [], isImportant: false, importantSortOrder: null };

for (const confirmed of [false, true]) {
  test(`deleting a task requires confirmation: ${confirmed}`, async () => {
    const requests = []; const dialogs = []; const prompts = [];
    const handler = new Function("window", "mutate", "closeTaskDialog", `${compile(deletion)}; return deleteTask;`)(
      { confirm: (message) => { prompts.push(message); return confirmed; } },
      async (...args) => { requests.push(args); return true; }, () => dialogs.push(null),
    );
    await handler(task);
    assert.equal(prompts.length, 1);
    assert.ok(prompts[0].includes(task.title));
    assert.match(prompts[0], /cannot be undone/);
    assert.deepEqual(requests, confirmed ? [["/api/tasks/task-1", { method: "DELETE" }]] : []);
    assert.deepEqual(dialogs, confirmed ? [null] : []);
  });
}

test("failed deletion does not close the current dialog", async () => {
  const dialogs = [];
  const handler = new Function("window", "mutate", "closeTaskDialog", `${compile(deletion)}; return deleteTask;`)(
    { confirm: () => true }, async () => false, () => dialogs.push(null),
  );
  await handler(task);
  assert.deepEqual(dialogs, []);
});

const h = (tag, props, ...children) => ({ tag, props: props ?? {}, children: children.flat(Infinity).filter(Boolean) });
function nodes(tree) { return tree && typeof tree === "object" ? [tree, ...tree.children.flatMap(nodes)] : []; }

test("task card body is inert and edit/delete stay separate without complete circle or Important star", () => {
  const calls = [];
  const dragStart = () => {};
  const renderRow = new Function("h", "useSortable", "useEffect", "useRef", "useState", "CSS", "Pencil", "Trash2", "shortDate", compile(dateLabel) + ";" + compile(row) + "; return SortableTaskRow;")(
    h, () => ({ attributes: { role: "button", tabIndex: 0 }, listeners: { onPointerDown: dragStart, onKeyDown: dragStart }, setNodeRef() {}, setActivatorNodeRef() {}, transform: null, transition: undefined, isDragging: false }),
    () => {}, (current) => ({ current }), (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
    { Translate: { toString: () => undefined } }, "pencil", "trash", (date) => date,
  );
  const tree = renderRow({ task, disabled: false, expanded: false, onToggleExpand() {}, onOpen: () => calls.push(["edit", { task }]), onDelete: () => calls.push(["delete", task]) });
  const all = nodes(tree);
  const body = all.find((n) => n.props.className === "task-list-main");
  assert.equal(body.tag, "div");
  assert.equal(body.props.onClick, undefined);
  const taskRow = all.find((n) => n.tag === "li");
  assert.equal(taskRow.props.onClick, undefined);
  assert.equal(taskRow.props.onPointerDown, dragStart, "the whole card starts pointer dragging");
  assert.equal(body.props.onKeyDown, undefined, "keyboard events bubble to the card listener");
  assert.equal(body.props.role, "button");
  assert.equal(body.props.tabIndex, 0);
  assert.equal(body.props["aria-label"], `Reorder ${task.title}`);
  assert.ok(!all.some((n) => n.props.className === "task-drag-handle" || n.props.className === "task-check"));
  assert.doesNotMatch(source, /GripVertical|task-drag-handle|task-important|task-check/);
  let stopped = 0;
  const stopEvent = { stopPropagation() { stopped++; } };
  all.find((n) => n.props.className === "task-list-actions").props.onClick(stopEvent);
  all.find((n) => n.props.className === "task-list-actions").props.onMouseDown(stopEvent);
  all.find((n) => n.props.className === "task-list-actions").props.onPointerDown(stopEvent);
  assert.equal(stopped, 3, "task actions stop click, mouse, and pointer propagation");
  for (const action of ["Delete", "Edit"]) all.find((n) => n.props["aria-label"]?.startsWith(`${action} ${task.title}`)).props.onClick();
  assert.deepEqual(calls, [["delete", task], ["edit", { task }]]);
  const actionLabels = all.filter((n) => ["Edit task", "Delete task"].includes(n.props.title)).map((n) => n.props.title);
  assert.deepEqual(actionLabels, ["Edit task", "Delete task"]);
  assert.equal(all.find((n) => n.props.title === "Delete task").props.disabled, false, "delete stays clickable while idle");
  const busy = nodes(renderRow({ task, disabled: true, expanded: false, onToggleExpand() {}, onOpen() {}, onDelete() {} }));
  assert.equal(busy.find((n) => n.props.title === "Delete task").props.disabled, true, "delete is locked while a save is in flight");
  const renderList = new Function("h", "useState", "SortableContext", "SortableTaskRow", "rectSortingStrategy", `${compile(list)}; return TaskList;`)(
    h, (initial) => [typeof initial === "function" ? initial() : initial, () => {}], "sortable-context", "sortable-row", "rect",
  );
  assert.equal(renderList({ tasks: [] }), null, "empty task list renders nothing");
  const multiList = nodes(renderList({
    tasks: [{ ...task, projectId: "p1", projectIds: ["p1", "p2"] }],
    disabled: false,
    listRef: { current: null },
    onOpen() {},
    onDelete() {},
  }));
  assert.equal("projectName" in multiList.find((n) => n.tag === "sortable-row").props, false);
});

const dialogSource = readFileSync("app/tasks/task-dialogs.tsx", "utf8");
const dialogParsed = ts.createSourceFile("dialogs.tsx", dialogSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const multiNode = dialogParsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === "ProjectMultiSelect");
const dialogNode = dialogParsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === "TaskDialog");
const compileDialog = (node) => ts.transpileModule(node.getText(dialogParsed).replace("export function", "function"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: "h" },
}).outputText;

class MockFormData {
  constructor(values) { this.values = values; }
  get(key) {
    const val = this.values[key];
    return Array.isArray(val) ? (val[0] ?? null) : (val ?? null);
  }
  getAll(key) {
    const val = this.values[key];
    if (Array.isArray(val)) return val;
    return val ? [val] : [];
  }
}

const renderDialog = new Function("h", "useMemo", "useEffect", "useRef", "useState", "AccessibleDialog", "ChevronDown", "X", "FormData", "taskProjectIds", `${compileDialog(multiNode)}; ${compileDialog(dialogNode)}; return TaskDialog;`)(
  h, (fn) => fn(), () => {}, (current) => ({ current }), (initial) => [typeof initial === "function" ? initial() : initial, () => {}], "dialog", "chevron", "close", MockFormData, taskProjectIds,
);

const renderMultiSelect = (openState) => new Function("h", "useEffect", "useRef", "useState", "ChevronDown", `${compileDialog(multiNode)}; return ProjectMultiSelect;`)(
  h, () => {}, (current) => ({ current }), () => [openState, () => {}], "chevron",
);

for (const editing of [false, true]) {
  test(`${editing ? "edit" : "new"} uses description, multi-project, and single-day vs range dates`, async () => {
    const calls = [];
    const value = editing ? { task: { ...task, description: "Existing description", startDate: "2026-10-10", endDate: "2026-10-15" } } : {};
    const tree = renderDialog({ value, projects: [], busy: false, onClose() {}, onSave: async (draft) => calls.push(draft) });
    const all = nodes(tree);
    const description = all.find((n) => n.tag === "textarea");
    assert.equal(description.props.name, "description");
    assert.equal(description.props.rows, 5);
    assert.equal(description.props.maxLength, 300);
    assert.equal(description.props.defaultValue, editing ? "Existing description" : "");
    assert.equal(all.filter((n) => n.props.type === "date").length, editing ? 2 : 1);
    const form = all.find((n) => n.tag === "form");
    form.props.onSubmit({
      preventDefault() {},
      currentTarget: editing
        ? { title: "New title", description: "New description", projectIds: ["p1", "p2"], startDate: "2026-10-10", endDate: "2026-10-15" }
        : { title: "New title", description: "New description", projectIds: ["p1", "p2"], date: "2026-10-10" },
    });
    await Promise.resolve();
    assert.deepEqual(calls, [{
      title: "New title",
      description: "New description",
      projectId: "p1",
      projectIds: ["p1", "p2"],
      startDate: "2026-10-10",
      endDate: editing ? "2026-10-15" : "2026-10-10",
    }]);
  });
}

test("task dialog defaults to single date and expands to range when task spans multiple days", async () => {
  const singleTree = renderDialog({ value: { task: { ...task, startDate: "2026-11-04", endDate: "2026-11-04" } }, projects: [], busy: false, onClose() {}, onSave() {} });
  const singleNodes = nodes(singleTree);
  assert.equal(singleNodes.filter((n) => n.props.type === "date").length, 1);
  assert.equal(singleNodes.find((n) => n.props.name === "date").props.value, "2026-11-04");
  assert.ok(singleNodes.some((n) => n.props.className === "task-date-toggle" && n.children.includes("+ Date range")));

  for (const [startDate, endDate] of [["", "2026-11-04"], ["2026-11-03", ""]]) {
    const calls = [];
    const rangeTree = renderDialog({ value: { task: { ...task, startDate: "2026-10-10", endDate: "2026-10-15" } }, projects: [], busy: false, onClose() {}, onSave: async (draft) => calls.push(draft) });
    const form = nodes(rangeTree).find((node) => node.tag === "form");
    form.props.onSubmit({ preventDefault() {}, currentTarget: { title: "Task", description: "", projectIds: [], startDate, endDate } });
    await Promise.resolve();
    assert.deepEqual(calls, [{ title: "Task", description: "", projectId: null, projectIds: [], startDate: startDate || null, endDate: endDate || null }]);
  }
});

test("task dialog keeps saving and errors accessible", () => {
  const tree = renderDialog({ value: {}, projects: [], busy: true, error: "Cannot save", onClose() {}, onSave() {} });
  assert.equal(tree.props.busy, true);
  assert.ok(nodes(tree).filter((n) => n.tag === "button").every((n) => n.props.disabled));
  assert.ok(nodes(tree).some((n) => n.props.role === "alert" && n.children.includes("Cannot save")));
});

test("task dialog reports unsubmitted field changes in single-day and range modes", () => {
  const drafts = [];
  const tree = renderDialog({ value: {}, projects: [], busy: false, onClose() {}, onSave() {}, onDraftChange: (draft) => drafts.push(draft) });
  const form = nodes(tree).find((node) => node.tag === "form");
  const fields = { title: "Draft title", description: "Draft description", projectIds: ["project-1"], date: "2026-11-04" };
  form.props.onInput({ currentTarget: fields });
  form.props.onChange({ currentTarget: fields });
  assert.deepEqual(drafts, [
    { title: "Draft title", description: "Draft description", projectId: "project-1", projectIds: ["project-1"], startDate: "2026-11-04", endDate: "2026-11-04" },
    { title: "Draft title", description: "Draft description", projectId: "project-1", projectIds: ["project-1"], startDate: "2026-11-04", endDate: "2026-11-04" },
  ]);
});

test("task dialog drafts stay in TaskWorkspace state while the dialog remounts", () => {
  assert.doesNotMatch(source, /TASK_DIALOG_DRAFT_KEY_PREFIX|sessionStorage|site-task-dialog-draft/);
  assert.match(source, /setTaskDialog\(\(current\) => \{/);
  assert.match(source, /return \{ \.\.\.current, draft \}/);
  assert.match(source, /onDraftChange=\{rememberTaskDraft\}/);
});

test("a remounted task dialog prefers its in-memory draft over saved task values", () => {
  const draft = { title: "Unsaved title", description: "Unsaved description", projectId: null, projectIds: [], startDate: "2026-11-03", endDate: "2026-11-04" };
  const tree = renderDialog({ value: { task, draft }, projects: [], busy: false, onClose() {}, onSave() {} });
  const all = nodes(tree);
  assert.equal(all.find((node) => node.props.name === "title").props.defaultValue, draft.title);
  assert.equal(all.find((node) => node.props.name === "description").props.defaultValue, draft.description);
  assert.equal(all.find((node) => node.props.name === "startDate").props.value, draft.startDate);
  assert.equal(all.find((node) => node.props.name === "endDate").props.value, draft.endDate);
});

test("a remounted task dialog keeps a cleared single date empty", () => {
  const saved = { ...task, startDate: "2026-10-10", endDate: "2026-10-15" };
  const draft = { title: "Task", description: "", projectId: null, projectIds: [], startDate: null, endDate: null };
  const tree = renderDialog({ value: { task: saved, draft }, projects: [], busy: false, onClose() {}, onSave() {} });
  const all = nodes(tree);
  assert.equal(all.find((node) => node.props.name === "date").props.value, "");
});

const calendarSource = readFileSync("app/tasks/task-calendar.ts", "utf8");
const calendarExports = {};
new Function("exports", ts.transpileModule(calendarSource, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText)(calendarExports);

test("shortDate formats dates numerically as M.D", () => {
  assert.equal(calendarExports.shortDate("2026-12-12"), "12.12");
  assert.equal(calendarExports.shortDate("2026-04-05"), "4.5");
  assert.equal(calendarExports.shortDate("2026-10-01"), "10.1");
  assert.throws(() => calendarExports.shortDate("2026-02-30"), /Invalid local date/);
});

const composerSource = readFileSync("app/tasks/task-composer.tsx", "utf8");
const composerParsed = ts.createSourceFile("task-composer.tsx", composerSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const composerNode = composerParsed.statements.find((n) => ts.isFunctionDeclaration(n) && n.name?.text === "TaskComposer");
const compileComposer = ts.transpileModule(composerNode.getText(composerParsed).replace("export function", "function"), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: "h" },
}).outputText;

function mountComposer(props) {
  const states = [];
  const refs = [];
  const listeners = new Map();
  let cleanup = null;
  let focused = 0;
  class FakeNode {}
  const insideTarget = new FakeNode();
  const outsideTarget = new FakeNode();
  const fakeDocument = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
  };
  function render() {
    if (cleanup) { cleanup(); cleanup = null; }
    let idx = 0;
    let refIdx = 0;
    const useState = (initial) => {
      const i = idx++;
      if (states.length <= i) states.push(typeof initial === "function" ? initial() : initial);
      return [states[i], (next) => { states[i] = typeof next === "function" ? next(states[i]) : next; }];
    };
    const useRef = () => {
      const i = refIdx++;
      if (refs.length <= i) {
        refs.push({
          current: i === 0
            ? { contains: (target) => target === insideTarget }
            : { focus() { focused++; } },
        });
      }
      return refs[i];
    };
    const useEffect = (effect) => {
      const ret = effect();
      if (typeof ret === "function") cleanup = ret;
    };
    const fn = new Function("h", "useEffect", "useRef", "useState", "ChevronDown", "Plus", "ProjectMultiSelect", "document", "Node", `${compileComposer}; return TaskComposer;`)(
      h, useEffect, useRef, useState, "chevron", "plus", "project-multi-select", fakeDocument, FakeNode,
    );
    return fn(props);
  }
  function dispatchMouseDown(inside) {
    const fn = listeners.get("mousedown");
    if (fn) fn({ target: inside ? insideTarget : outsideTarget });
  }
  return { render, getFocused: () => focused, dispatchMouseDown };
}

for (const selectedProject of [{ id: "project-1", name: "Course" }, null]) {
  for (const success of [true, false]) {
    test(`inline task composer submits collapsed quick-add (${selectedProject ? "project" : "none"}, success: ${success})`, async () => {
      const created = [];
      const projects = selectedProject ? [selectedProject] : [];
      const mounted = mountComposer({
        heading: selectedProject?.name ?? "Tasks",
        taskCount: 0,
        projects,
        selectedProject,
        onCreate: async (draft) => { created.push(draft); return success; },
      });
      let tree = mounted.render();
      const input = nodes(tree).find((n) => n.tag === "input" && n.props.name === "title");
      assert.ok(!nodes(tree).some((n) => n.props.id === "task-composer-details"));
      input.props.onChange({ target: { value: "  Report  " } });
      tree = mounted.render();
      await nodes(tree).find((n) => n.tag === "form").props.onSubmit({ preventDefault() {} });
      const activeProjectId = selectedProject?.id ?? null;
      assert.deepEqual(created, [{
        title: "Report",
        description: "",
        projectId: activeProjectId,
        projectIds: activeProjectId ? [activeProjectId] : [],
        startDate: null,
        endDate: null,
      }]);
      const afterInput = nodes(mounted.render()).find((n) => n.tag === "input" && n.props.name === "title");
      assert.equal(afterInput.props.value, success ? "" : "  Report  ");
    });
  }
}

test("inline task composer expands on blank submit and supports full details, dates, and Escape collapse", async () => {
  const created = [];
  const projects = [{ id: "p1", name: "Work" }, { id: "p2", name: "Personal" }];
  const mounted = mountComposer({
    heading: "Work",
    taskCount: 2,
    projects,
    selectedProject: projects[0],
    onCreate: async (draft) => { created.push(draft); return true; },
  });

  // Blank submit expands the bar and focuses title without creating a task.
  let tree = mounted.render();
  await nodes(tree).find((n) => n.tag === "form").props.onSubmit({ preventDefault() {} });
  assert.deepEqual(created, []);
  assert.equal(mounted.getFocused(), 1);
  tree = mounted.render();
  assert.ok(nodes(tree).some((n) => n.props.id === "task-composer-details"));

  // Fill title, description, single date, and second project.
  nodes(tree).find((n) => n.tag === "input" && n.props.name === "title").props.onChange({ target: { value: "Ship release" } });
  nodes(tree).find((n) => n.tag === "textarea" && n.props.name === "description").props.onChange({ target: { value: "Verify deploy" } });
  nodes(tree).find((n) => n.tag === "input" && n.props.name === "date").props.onChange({ target: { value: "2026-12-12" } });
  nodes(tree).find((n) => n.tag === "project-multi-select").props.onToggle("p2");

  // Escape collapses without losing draft, toggling re-opens with draft intact.
  tree = mounted.render();
  nodes(tree).find((n) => n.tag === "form").props.onKeyDown({ key: "Escape", preventDefault() {} });
  tree = mounted.render();
  assert.ok(!nodes(tree).some((n) => n.props.id === "task-composer-details"));
  nodes(tree).find((n) => n.props.className?.includes("task-quick-expand")).props.onClick();
  tree = mounted.render();
  assert.ok(nodes(tree).some((n) => n.props.id === "task-composer-details"));

  // Inside clicks keep popover open; outside clicks collapse it without losing draft.
  mounted.dispatchMouseDown(true);
  tree = mounted.render();
  assert.ok(nodes(tree).some((n) => n.props.id === "task-composer-details"));
  mounted.dispatchMouseDown(false);
  tree = mounted.render();
  assert.ok(!nodes(tree).some((n) => n.props.id === "task-composer-details"));
  nodes(tree).find((n) => n.props.className?.includes("task-quick-expand")).props.onClick();
  tree = mounted.render();
  assert.ok(nodes(tree).some((n) => n.props.id === "task-composer-details"));

  // Floating overlay CSS keeps expanded panel out of normal layout flow.
  const tasksCss = readFileSync("app/tasks/tasks.css", "utf8");
  assert.match(tasksCss, /\.task-composer-details\s*\{[^}]*position:\s*absolute/);
  assert.match(tasksCss, /\.task-composer-details\s*\{[^}]*box-shadow:/);

  // Submit expanded form and verify payload + reset/collapse.
  await nodes(tree).find((n) => n.tag === "form").props.onSubmit({ preventDefault() {} });
  assert.deepEqual(created, [{
    title: "Ship release",
    description: "Verify deploy",
    projectId: "p1",
    projectIds: ["p1", "p2"],
    startDate: "2026-12-12",
    endDate: "2026-12-12",
  }]);
  tree = mounted.render();
  assert.ok(!nodes(tree).some((n) => n.props.id === "task-composer-details"));
  assert.equal(nodes(tree).find((n) => n.tag === "input" && n.props.name === "title").props.value, "");
});

test("task rows show start and due dates independently and omit redundant unscheduled metadata", () => {
  const renderRow = new Function("h", "useSortable", "useEffect", "useRef", "useState", "CSS", "Pencil", "Trash2", "shortDate", compile(dateLabel) + ";" + compile(row) + "; return SortableTaskRow;")(
    h, () => ({ attributes: {}, listeners: {}, setNodeRef() {}, setActivatorNodeRef() {}, transform: null, transition: undefined, isDragging: false }),
    () => {}, (current) => ({ current }), (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
    { Translate: { toString: () => undefined } }, "pencil", "trash", (date) => date,
  );
  for (const [startDate, endDate, expected] of [
    ["2026-10-10", "2026-10-10", "2026-10-10"],
    ["2026-10-10", "2026-10-15", "2026-10-10 – 2026-10-15"],
    ["2026-10-10", null, "Starts 2026-10-10"],
    [null, "2026-10-15", "Due 2026-10-15"],
  ]) {
    const tree = renderRow({
      task: { ...task, startDate, endDate },
      disabled: false, expanded: false, onToggleExpand() {}, onOpen() {}, onDelete() {},
    });
    assert.ok(nodes(tree).some((node) => node.tag === "span" && node.props.className === "task-list-meta" && node.children.includes(expected)), expected);
  }
  const cleanTree = renderRow({
    task: { ...task, startDate: null, endDate: null },
    disabled: false, expanded: false, onToggleExpand() {}, onOpen() {}, onDelete() {},
  });
  assert.ok(!nodes(cleanTree).some((node) => node.props.className === "task-list-meta"));
});

test("task rows preview descriptions inline and toggle multi-line descriptions cleanly", () => {
  const renderRow = new Function("h", "useSortable", "useEffect", "useRef", "useState", "CSS", "Pencil", "Trash2", "shortDate", compile(dateLabel) + ";" + compile(row) + "; return SortableTaskRow;")(
    h, () => ({ attributes: {}, listeners: {}, setNodeRef() {}, setActivatorNodeRef() {}, transform: null, transition: undefined, isDragging: false }),
    () => {}, (current) => ({ current }), (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
    { Translate: { toString: () => undefined } }, "pencil", "trash", (date) => date,
  );
  const noDesc = nodes(renderRow({
    task: { ...task, description: "   " },
    disabled: false, expanded: false, onToggleExpand() {}, onOpen() {}, onDelete() {},
  }));
  assert.ok(!noDesc.some((node) => node.tag === "p"));
  assert.ok(!noDesc.some((node) => node.props.className?.includes("task-expand")));

  const shortDesc = nodes(renderRow({
    task: { ...task, description: "Short note" },
    disabled: false, expanded: false, onToggleExpand() {}, onOpen() {}, onDelete() {},
  }));
  const shortP = shortDesc.find((node) => node.tag === "p");
  assert.equal(shortP.props.className, "task-description");
  assert.deepEqual(shortP.children, ["Short note"]);
  assert.ok(!shortDesc.some((node) => node.props.className?.includes("task-expand")));

  let toggled = 0;
  const multiCollapsed = nodes(renderRow({
    task: { ...task, description: "Line 1\nLine 2" },
    disabled: false, expanded: false, onToggleExpand: () => toggled++, onOpen() {}, onDelete() {},
  }));
  const collapsedLi = multiCollapsed.find((node) => node.tag === "li");
  assert.match(collapsedLi.props.className, /\bexpandable\b/);
  assert.ok(!multiCollapsed.some((node) => node.props.className?.includes("task-expand")));
  const collapsedMain = multiCollapsed.find((node) => node.props.className === "task-list-main");
  assert.equal(collapsedMain.props["aria-expanded"], false);
  collapsedLi.props.onClick();
  assert.equal(toggled, 1);

  const multiExpanded = nodes(renderRow({
    task: { ...task, description: "Line 1\nLine 2" },
    disabled: false, expanded: true, onToggleExpand: () => toggled++, onOpen() {}, onDelete() {},
  }));
  const expandedLi = multiExpanded.find((node) => node.tag === "li");
  assert.match(expandedLi.props.className, /\bexpanded\b/);
  expandedLi.props.onClick();
  assert.equal(toggled, 2, "clicking card title/blank area collapses an expanded card");
  const expandedP = multiExpanded.find((node) => node.tag === "p");
  assert.match(expandedP.props.className, /\bexpanded\b/);
  let stopped = 0;
  expandedP.props.onClick({ stopPropagation() { stopped++; } });
  expandedP.props.onMouseDown({ stopPropagation() { stopped++; } });
  expandedP.props.onPointerDown({ stopPropagation() { stopped++; } });
  expandedP.props.onTouchStart({ stopPropagation() { stopped++; } });
  assert.equal(stopped, 4, "expanded description stops click, mouse, pointer, and touch so text stays selectable without collapsing");
  const expandedMain = multiExpanded.find((node) => node.props.className === "task-list-main");
  assert.equal(expandedMain.props["aria-expanded"], true);
  assert.ok(!multiExpanded.some((node) => node.props.className?.includes("task-expand")));
});

test("Archive remains an ordinary project without Important or All tasks filters", () => {
  assert.doesNotMatch(source, /<span>Archive<\/span>|ArchiveIcon|NAVIGATION_VIEWS|toggleImportant/);
  assert.match(source, /items=\{data\.projects\.map/);
  assert.match(source, /data\.projects\.map\(\(project\) => <SortableProjectRow/);
  assert.match(source, /value\.view === "archive" \? TASK_ARCHIVE_PROJECT_ID/);
});

test("ProjectMultiSelect renders checkbox dropdown options including Archive and multi-selection", () => {
  const projects = [
    { id: "project-1", name: "Course" },
    { id: archiveProjectId, name: "Archive" },
  ];
  const toggled = [];
  const tree = renderMultiSelect(true)({
    projects,
    selectedIds: [archiveProjectId, "project-1"],
    disabled: false,
    onToggle: (id) => toggled.push(id),
  });
  const all = nodes(tree);
  const hiddenInputs = all.filter((node) => node.tag === "input" && node.props.type === "hidden" && node.props.name === "projectIds");
  assert.deepEqual(hiddenInputs.map((node) => node.props.value), [archiveProjectId, "project-1"]);
  const checkboxes = all.filter((node) => node.tag === "input" && node.props.type === "checkbox");
  assert.equal(checkboxes.length, 2);
  assert.equal(checkboxes.every((node) => node.props.checked), true);
  let stopped = false;
  checkboxes[0].props.onChange({ stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.deepEqual(toggled, ["project-1"]);
});

test("task list sorting persists base order with rollback on failure", () => {
  assert.match(source, /mode: "base"/);
  assert.match(source, /if \(!ok\) setData\(before\)/);
  assert.match(source, /sortableKeyboardCoordinates/);
});

test("task card dragging stays inside the visible grid", () => {
  const restrict = parsed.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "restrictTaskListDrag");
  const modifier = new Function(`${compile(restrict)}; return restrictTaskListDrag;`)();
  const transform = { x: 240, y: 500, scaleX: 1, scaleY: 1 };
  const list = { getBoundingClientRect: () => ({ left: 50, right: 650, top: 100, bottom: 300 }) };
  const rect = { left: 100, right: 380, top: 120, bottom: 175 };
  assert.deepEqual(modifier(list, { active: { id: "list:task-1" }, draggingNodeRect: rect, transform }), { ...transform, x: 240, y: 125 });
  assert.deepEqual(modifier(list, { active: { id: "list:task-1" }, draggingNodeRect: rect, transform: { ...transform, x: 400, y: -100 } }), { ...transform, x: 270, y: -20 });
  assert.deepEqual(modifier(list, { active: { id: "list:task-1" }, draggingNodeRect: rect, transform: { ...transform, x: -100, y: 0 } }), { ...transform, x: -50, y: 0 });
  assert.equal(modifier(list, { active: { id: "project-1" }, draggingNodeRect: rect, transform }), transform, "project dragging is unchanged");
  assert.match(source, /modifiers=\{\[taskListModifier\]\}/);
  assert.match(source, /<ul ref=\{listRef\} className="task-list">/);
});

test("retired browser locations restore to the first project", () => {
  const read = parsed.statements.find((node) => ts.isFunctionDeclaration(node) && node.name?.text === "readLocation");
  const storage = { value: null, getItem() { return JSON.stringify(this.value); } };
  const restore = new Function("window", "TASK_ARCHIVE_PROJECT_ID", "LOCATION_KEY", `${compile(read)}; return readLocation;`)({ localStorage: storage }, archiveProjectId, "site-tasks-location-v1");
  const projects = [{ id: archiveProjectId, name: "Archive" }, { id: "project-1", name: "Course" }];
  for (const view of ["all", "inbox", "uncategorized", "important", "gantt"]) {
    storage.value = { version: 1, view, projectId: null };
    assert.deepEqual(restore(projects), { version: 2, view: "project", projectId: archiveProjectId });
  }
  storage.value = { version: 1, view: "archive", projectId: null };
  assert.deepEqual(restore(projects), { version: 2, view: "project", projectId: archiveProjectId });
  storage.value = { version: 2, view: "project", projectId: "project-1" };
  assert.deepEqual(restore(projects), { version: 2, view: "project", projectId: "project-1" });
  storage.value = { version: 2, view: "project", projectId: "missing" };
  assert.deepEqual(restore(projects), { version: 2, view: "project", projectId: archiveProjectId });
});

test("home aligns with Navigator projects without legacy view tabs", () => {
  assert.match(source, /<h2>Projects<\/h2>/);
  assert.doesNotMatch(source, /label: "All tasks"|label: "Gantt"|label: "Uncategorized"|label: "Important"|<GanttView|task-range-form/);
});

test("same-account auth rechecks keep the loaded task workspace mounted", () => {
  assert.match(source, /const \[dataAccountId, setDataAccountId\] = useState<string \| null>\(null\)/);
  assert.match(source, /setDataAccountId\(requestedAccountId\)/);
  // The shared OwnerGate keeps the workspace mounted through same-account rechecks.
  assert.match(source, /<OwnerGate icon=\{<Home size=\{28\} \/>\} title="Home" label="LABULUBIUS WORKSPACE"><TaskWorkspace \/><\/OwnerGate>/);
  assert.doesNotMatch(source, /HomeAccess|readyForAccount|authError|retryAuth/);
  assert.match(source, /if \(!data \|\| dataAccountId !== accountId\) return <section/);
  assert.match(source, /setDataAccountId\(null\)/);
  assert.match(source, /setTaskDialog\(null\)/);
});

test("sortable tasks and nav items use CSS.Translate to avoid scaling/distorting text while dragging", () => {
  const navItems = readFileSync("app/nav/nav-items.tsx", "utf8");
  assert.match(source, /CSS\.Translate\.toString\(transform\)/);
  assert.doesNotMatch(source, /CSS\.Transform\.toString/);
  assert.match(navItems, /CSS\.Translate\.toString\(transform\)/);
  assert.doesNotMatch(navItems, /CSS\.Transform\.toString/);
});

test("task list suppresses post-drag description clicks and keeps project and task DndContexts separate", () => {
  assert.match(source, /blockTaskClick\.current = true/);
  assert.match(source, /event\.target\.closest\("\.task-list li\.expandable"\)/);
  assert.doesNotMatch(source, /return <DndContext/);
});

test("task workspace queues mutations in background without freezing the list or quick-add controls", () => {
  assert.match(source, /mutationQueue\.current/);
  assert.match(source, /applyOptimisticDelete\(url, options\)/);
  assert.match(source, /reconcileQueuedRequest\(url, options\)/);
  assert.doesNotMatch(source, /<TaskList[^>]*disabled=\{saving\}/);
  assert.doesNotMatch(source, /<SortableProjectRow[^>]*disabled=\{saving\}/);
  assert.doesNotMatch(source, /className="task-header-action primary"[^>]*disabled=\{saving\}/);
});

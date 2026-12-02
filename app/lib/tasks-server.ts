import "server-only";

import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { reorderTaskProjects, reorderTasks } from "../tasks/project-order";
import { TASK_ARCHIVE_PROJECT_ID, TASK_ARCHIVE_PROJECT_NAME, taskProjectIds, type PersonalTask, type TaskData, type TaskProject } from "../tasks/task-types";

const DATA_FILE = "tasks.json";
const LOCK_FILE = ".tasks.lock";
const LOCK_STALE_MS = 30_000;
const LOCK_TIMEOUT_MS = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const locks = new Map<string, Promise<void>>();

type ReadResult = { data: TaskData; migrated: boolean };

function archiveProject(now = new Date().toISOString()): TaskProject {
  return { id: TASK_ARCHIVE_PROJECT_ID, name: TASK_ARCHIVE_PROJECT_NAME, createdAt: now, updatedAt: now };
}

function ensureArchiveProject(data: TaskData) {
  const current = data.projects.find((project) => project.id === TASK_ARCHIVE_PROJECT_ID);
  if (current) {
    if (current.name === TASK_ARCHIVE_PROJECT_NAME) return false;
    current.name = TASK_ARCHIVE_PROJECT_NAME;
    current.updatedAt = new Date().toISOString();
    return true;
  }
  const named = data.projects.find((project) => project.name.toLocaleLowerCase() === TASK_ARCHIVE_PROJECT_NAME.toLocaleLowerCase());
  if (named) {
    const previousId = named.id;
    named.id = TASK_ARCHIVE_PROJECT_ID;
    named.name = TASK_ARCHIVE_PROJECT_NAME;
    named.updatedAt = new Date().toISOString();
    data.tasks = data.tasks.map((task) => {
      const ids = taskProjectIds(task);
      if (!ids.includes(previousId)) return task;
      const nextIds = [...new Set(ids.map((item) => item === previousId ? TASK_ARCHIVE_PROJECT_ID : item))];
      return { ...task, projectId: nextIds[0] ?? null, projectIds: nextIds };
    });
    return true;
  }
  data.projects.push(archiveProject());
  return true;
}

function object(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validIso(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function parseProject(value: unknown): TaskProject {
  if (!object(value) || !UUID.test(String(value.id)) || typeof value.name !== "string" || !value.name || value.name.length > 80 ||
      !validIso(value.createdAt) || !validIso(value.updatedAt)) throw new Error("Stored task data is invalid.");
  return value as TaskProject;
}

function commonTask(value: unknown, legacy: boolean) {
  if (!object(value) || !UUID.test(String(value.id)) || typeof value.title !== "string" || !value.title || value.title.length > 200 ||
      !(value.projectId === null || (typeof value.projectId === "string" && UUID.test(value.projectId))) ||
      !validIso(value.createdAt) || !validIso(value.updatedAt) ||
      (legacy && (typeof value.notes !== "string" || value.notes.length > 5000))) throw new Error("Stored task data is invalid.");
  return value;
}

function storedRange(task: Record<string, unknown>) {
  const startDate = task.startDate;
  const endDate = task.endDate;
  if (!((startDate === null || validDate(startDate)) && (endDate === null || validDate(endDate)) &&
      !(typeof startDate === "string" && typeof endDate === "string" && startDate > endDate))) {
    throw new Error("Stored task data is invalid.");
  }
  return { startDate: startDate as string | null, endDate: endDate as string | null };
}

function parseTask(value: unknown, legacyDescription = false, legacyImportant = false): PersonalTask {
  const task = commonTask(value, false);
  const range = storedRange(task);
  if (!legacyDescription && (typeof task.description !== "string" || task.description.length > 300)) throw new Error("Stored task data is invalid.");
  const isImportant = legacyImportant ? false : task.isImportant;
  const importantSortOrder = legacyImportant ? null : task.importantSortOrder;
  if (typeof isImportant !== "boolean" ||
      !(importantSortOrder === null || (Number.isInteger(importantSortOrder) && Number(importantSortOrder) >= 0)) ||
      (isImportant && importantSortOrder === null) || (!isImportant && importantSortOrder !== null)) {
    throw new Error("Stored task data is invalid.");
  }
  if (task.projectIds !== undefined && (!Array.isArray(task.projectIds) || task.projectIds.some((id) => typeof id !== "string" || !UUID.test(id)))) {
    throw new Error("Stored task data is invalid.");
  }
  const normalizedProjectIds = task.projectIds !== undefined
    ? [...new Set(task.projectIds as string[])]
    : task.projectId ? [task.projectId as string] : [];
  return {
    id: String(task.id), title: String(task.title), projectId: normalizedProjectIds[0] ?? null, projectIds: normalizedProjectIds, ...range,
    description: legacyDescription ? "" : task.description as string,
    isImportant, importantSortOrder: importantSortOrder as number | null,
    createdAt: String(task.createdAt), updatedAt: String(task.updatedAt),
  };
}

function migrateVersionTwoTask(value: unknown): PersonalTask {
  const task = commonTask(value, true);
  const range = storedRange(task);
  const project = task.projectId as string | null;
  return {
    id: String(task.id), title: String(task.title), description: "", projectId: project, projectIds: project ? [project] : [],
    startDate: range.startDate, endDate: range.endDate,
    isImportant: false, importantSortOrder: null,
    createdAt: String(task.createdAt), updatedAt: String(task.updatedAt),
  };
}

function migrateLegacyTask(value: unknown): PersonalTask | null {
  const task = commonTask(value, true);
  if (!(task.completedAt === null || validIso(task.completedAt)) || !(task.date === null || validDate(task.date)) ||
      !(task.startMinute === null || (Number.isInteger(task.startMinute) && Number(task.startMinute) >= 0 && Number(task.startMinute) <= 1410 && Number(task.startMinute) % 30 === 0)) ||
      !Number.isInteger(task.durationMinutes) || Number(task.durationMinutes) < 30 || Number(task.durationMinutes) > 1440 || Number(task.durationMinutes) % 30 !== 0) {
    throw new Error("Stored task data is invalid.");
  }
  if (task.completedAt !== null) return null;
  const project = task.projectId as string | null;
  const date = task.date as string | null;
  return {
    id: String(task.id), title: String(task.title), description: "", projectId: project, projectIds: project ? [project] : [],
    startDate: date, endDate: date,
    isImportant: false, importantSortOrder: null,
    createdAt: String(task.createdAt), updatedAt: String(task.updatedAt),
  };
}

// Stored version: 5 data predates Important metadata and migrates to version 6.
function parseData(value: unknown): ReadResult {
  if (!object(value) || !Array.isArray(value.tasks) || !Array.isArray(value.projects) || ![1, 2, 3, 4, 5, 6].includes(Number(value.version))) {
    throw new Error("Stored task data is invalid.");
  }
  const projects = value.projects.map(parseProject);
  const tasks = value.version === 1
    ? value.tasks.map(migrateLegacyTask).filter((task): task is PersonalTask => task !== null)
    : value.version === 2 ? value.tasks.map(migrateVersionTwoTask) : value.tasks.map((task) => parseTask(task, value.version === 3, Number(value.version) < 6));
  const projectIds = new Set(projects.map((project) => project.id));
  const importantOrders = tasks.filter((task) => task.isImportant).map((task) => task.importantSortOrder!);
  if (projectIds.size !== projects.length || new Set(tasks.map((task) => task.id)).size !== tasks.length ||
      new Set(importantOrders).size !== importantOrders.length || tasks.some((task) => taskProjectIds(task).some((id) => !projectIds.has(id)))) {
    throw new Error("Stored task data is invalid.");
  }
  const data: TaskData = { version: 6, tasks, projects };
  const archiveAdded = Number(value.version) >= 5 ? false : ensureArchiveProject(data);
  return { data, migrated: value.version !== 6 || archiveAdded };
}

export async function tasksRoot() {
  const configured = process.env.TASKS_DATA_DIR;
  const root = configured || path.join(homedir(), ".local", "share", "labulubius", "tasks");
  if (!path.isAbsolute(root) || root === "/" || root === process.cwd() || root.startsWith(`${process.cwd()}${path.sep}`)) {
    throw new Error("TASKS_DATA_DIR must be an absolute directory outside the website.");
  }
  await mkdir(root, { recursive: true, mode: 0o700 });
  const stat = await lstat(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Invalid task storage directory.");
  return root;
}

export class TaskStorageBusy extends Error {}

// Advisory lock file so a second server process (or a maintenance script) cannot
// interleave a read-modify-write with this one. A lock older than LOCK_STALE_MS is
// treated as left behind by a crashed process; every operation takes milliseconds.
async function acquireFileLock(root: string) {
  const lockPath = path.join(root, LOCK_FILE);
  const owner = `${process.pid}:${randomUUID()}`;
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  for (let attempt = 0; ; attempt += 1) {
    try {
      const handle = await open(lockPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
      try { await handle.writeFile(owner); }
      catch (error) { await handle.close().catch(() => {}); await unlink(lockPath).catch(() => {}); throw error; }
      await handle.close();
      return async () => {
        const current = await readFile(lockPath, "utf8").catch(() => null);
        if (current === owner) await unlink(lockPath).catch(() => {});
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    const stat = await lstat(lockPath).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs > LOCK_STALE_MS) { await unlink(lockPath).catch(() => {}); continue; }
    if (Date.now() >= deadline) throw new TaskStorageBusy("Task storage is busy. Please try again.");
    await new Promise((resolve) => setTimeout(resolve, Math.min(10 * 2 ** attempt, 200)));
  }
}

async function locked<T>(root: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(root) ?? Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => { release = resolve; });
  locks.set(root, next);
  await previous;
  try {
    const releaseFile = await acquireFileLock(root);
    try { return await task(); }
    finally { await releaseFile(); }
  }
  finally { release(); if (locks.get(root) === next) locks.delete(root); }
}

async function readData(root: string): Promise<ReadResult> {
  let handle;
  try { handle = await open(path.join(root, DATA_FILE), constants.O_RDONLY | constants.O_NOFOLLOW); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { data: { version: 6, tasks: [], projects: [archiveProject()] }, migrated: false };
    throw error;
  }
  try { return parseData(JSON.parse(await handle.readFile("utf8"))); }
  finally { await handle.close(); }
}

async function writeData(root: string, data: TaskData) {
  const temporary = path.join(root, `.tasks-${randomUUID()}.tmp`);
  let handle;
  let committed = false;
  try {
    handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    await handle.writeFile(JSON.stringify(data, null, 2));
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(temporary, path.join(root, DATA_FILE));
    committed = true;
  } finally {
    if (handle) await handle.close().catch(() => {});
    if (!committed) await unlink(temporary).catch(() => {});
  }
}

export async function loadTaskData() {
  const root = await tasksRoot();
  return locked(root, async () => {
    const result = await readData(root);
    if (result.migrated) await writeData(root, result.data);
    return result.data;
  });
}

function text(value: unknown, label: string, maximum: number, allowEmpty = false) {
  if (typeof value !== "string") throw new Error(`Invalid ${label}.`);
  const result = value.trim();
  if ((!allowEmpty && !result) || result.length > maximum) throw new Error(`Invalid ${label}.`);
  return result;
}

function projectId(value: unknown, projects: TaskProject[]) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !UUID.test(value) || !projects.some((project) => project.id === value)) throw new Error("Invalid project.");
  return value;
}

function projectIdsInput(value: unknown, projects: TaskProject[]) {
  if (!Array.isArray(value)) throw new Error("Invalid project.");
  const valid = new Set(projects.map((project) => project.id));
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string" || !UUID.test(item) || !valid.has(item)) throw new Error("Invalid project.");
    if (!seen.has(item)) {
      seen.add(item);
      ids.push(item);
    }
  }
  return ids;
}

function resolveProjectIds(input: Record<string, unknown>, projects: TaskProject[], fallback: string[]) {
  if ("projectIds" in input && input.projectIds !== undefined) {
    return projectIdsInput(input.projectIds, projects);
  }
  if ("projectId" in input) {
    const single = projectId(input.projectId, projects);
    return single ? [single] : [];
  }
  return fallback;
}

function optionalDate(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  if (!validDate(value)) throw new Error("Invalid task date.");
  return value;
}

function taskRange(startValue: unknown, endValue: unknown) {
  const startDate = optionalDate(startValue);
  const endDate = optionalDate(endValue);
  if (startDate && endDate && startDate > endDate) throw new Error("Invalid task dates: due date cannot be before start date.");
  return { startDate, endDate };
}

export async function createTask(input: unknown) {
  if (!object(input)) throw new Error("Invalid task.");
  if ("notes" in input) throw new Error("Invalid task.");
  const root = await tasksRoot();
  return locked(root, async () => {
    const { data } = await readData(root);
    const selectedProjects = resolveProjectIds(input, data.projects, []);
    const selectedProject = selectedProjects[0] ?? null;
    const range = taskRange(input.startDate, input.endDate);
    const now = new Date().toISOString();
    const isImportant = "isImportant" in input ? input.isImportant : false;
    if (typeof isImportant !== "boolean" || "importantSortOrder" in input) throw new Error("Invalid task.");
    const importantSortOrder = isImportant
      ? Math.max(-1, ...data.tasks.filter((task) => task.isImportant).map((task) => task.importantSortOrder ?? -1)) + 1
      : null;
    const task: PersonalTask = {
      id: randomUUID(), title: text(input.title, "task title", 200), projectId: selectedProject, projectIds: selectedProjects,
      description: "description" in input ? text(input.description, "task description", 300, true) : "",
      startDate: range.startDate, endDate: range.endDate, isImportant, importantSortOrder,
      createdAt: now, updatedAt: now,
    };
    data.tasks.push(task);
    await writeData(root, data);
    return data;
  });
}

export async function updateTask(id: string, input: unknown) {
  if (!UUID.test(id) || !object(input) || "completed" in input || "notes" in input) throw new Error("Invalid task.");
  const root = await tasksRoot();
  return locked(root, async () => {
    const { data } = await readData(root);
    const index = data.tasks.findIndex((task) => task.id === id);
    if (index < 0) throw new Error("Task not found.");
    const current = data.tasks[index];
    const selectedProjects = resolveProjectIds(input, data.projects, taskProjectIds(current));
    const selectedProject = selectedProjects[0] ?? null;
    const range = "startDate" in input || "endDate" in input
      ? taskRange("startDate" in input ? input.startDate : current.startDate, "endDate" in input ? input.endDate : current.endDate)
      : { startDate: current.startDate, endDate: current.endDate };
    if ("importantSortOrder" in input || ("isImportant" in input && typeof input.isImportant !== "boolean")) throw new Error("Invalid task.");
    const isImportant = "isImportant" in input ? input.isImportant as boolean : current.isImportant;
    const importantSortOrder = isImportant
      ? current.isImportant ? current.importantSortOrder : Math.max(-1, ...data.tasks.filter((task) => task.isImportant).map((task) => task.importantSortOrder ?? -1)) + 1
      : null;
    data.tasks[index] = {
      ...current,
      title: "title" in input ? text(input.title, "task title", 200) : current.title,
      description: "description" in input ? text(input.description, "task description", 300, true) : current.description,
      projectId: selectedProject,
      projectIds: selectedProjects,
      startDate: range.startDate,
      endDate: range.endDate,
      isImportant,
      importantSortOrder,
      updatedAt: new Date().toISOString(),
    };
    await writeData(root, data);
    return data;
  });
}

export async function deleteTask(id: string) {
  if (!UUID.test(id)) throw new Error("Invalid task.");
  const root = await tasksRoot();
  return locked(root, async () => {
    const { data } = await readData(root);
    const index = data.tasks.findIndex((task) => task.id === id);
    if (index < 0) throw new Error("Task not found.");
    data.tasks.splice(index, 1);
    await writeData(root, data);
    return data;
  });
}

export async function reorderStoredTasks(input: unknown) {
  if (!object(input) || !["base", "important"].includes(String(input.mode))) throw new Error("Invalid task order.");
  const root = await tasksRoot();
  return locked(root, async () => {
    const { data } = await readData(root);
    if (input.mode === "base") {
      data.tasks = reorderTasks(data.tasks, input.taskIds);
    } else {
      const important = reorderTasks(data.tasks.filter((task) => task.isImportant), input.taskIds);
      const orderById = new Map(important.map((task, index) => [task.id, index]));
      data.tasks = data.tasks.map((task) => task.isImportant ? { ...task, importantSortOrder: orderById.get(task.id)! } : task);
    }
    await writeData(root, data);
    return data;
  });
}

export async function createProject(input: unknown) {
  if (!object(input)) throw new Error("Invalid project.");
  const root = await tasksRoot();
  return locked(root, async () => {
    const { data } = await readData(root);
    const name = text(input.name, "project name", 80);
    if (data.projects.some((project) => project.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("Project name already exists.");
    const now = new Date().toISOString();
    const id = name.toLocaleLowerCase() === TASK_ARCHIVE_PROJECT_NAME.toLocaleLowerCase() && !data.projects.some((project) => project.id === TASK_ARCHIVE_PROJECT_ID)
      ? TASK_ARCHIVE_PROJECT_ID : randomUUID();
    data.projects.push({ id, name, createdAt: now, updatedAt: now });
    await writeData(root, data);
    return data;
  });
}

export async function reorderProjects(input: unknown) {
  if (!object(input)) throw new Error("Invalid project order.");
  const root = await tasksRoot();
  return locked(root, async () => {
    const { data } = await readData(root);
    data.projects = reorderTaskProjects(data.projects, input.projectIds);
    await writeData(root, data);
    return data;
  });
}

export async function updateProject(id: string, input: unknown) {
  if (!UUID.test(id) || !object(input)) throw new Error("Invalid project.");
  const root = await tasksRoot();
  return locked(root, async () => {
    const { data } = await readData(root);
    const project = data.projects.find((item) => item.id === id);
    if (!project) throw new Error("Project not found.");
    const name = text(input.name, "project name", 80);
    if (data.projects.some((item) => item.id !== id && item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new Error("Project name already exists.");
    project.name = name; project.updatedAt = new Date().toISOString();
    await writeData(root, data);
    return data;
  });
}

export async function deleteProject(id: string) {
  if (!UUID.test(id)) throw new Error("Invalid project.");
  const root = await tasksRoot();
  return locked(root, async () => {
    const { data } = await readData(root);
    const index = data.projects.findIndex((project) => project.id === id);
    if (index < 0) throw new Error("Project not found.");
    data.projects.splice(index, 1);
    const now = new Date().toISOString();
    data.tasks = data.tasks.map((task) => {
      const ids = taskProjectIds(task);
      if (!ids.includes(id)) return task;
      const nextIds = ids.filter((item) => item !== id);
      return { ...task, projectId: nextIds[0] ?? null, projectIds: nextIds, updatedAt: now };
    });
    await writeData(root, data);
    return data;
  });
}

export async function taskRequestBody(request: Request) {
  if (Number(request.headers.get("content-length") || 0) > 16_384) throw new Error("Invalid request size.");
  const body = await request.text();
  if (body.length > 16_384) throw new Error("Invalid request size.");
  try { return JSON.parse(body) as unknown; }
  catch { throw new Error("Invalid request."); }
}

export function tasksError(error: unknown) {
  const message = error instanceof Error ? error.message : "Task operation failed.";
  const code = (error as NodeJS.ErrnoException).code;
  const missing = message === "Task not found." || message === "Project not found." || code === "ENOENT";
  const conflict = message === "Project name already exists.";
  const known = message.startsWith("Invalid") || message.startsWith("TASKS_DATA_DIR");
  if (error instanceof TaskStorageBusy) return Response.json({ error: message }, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "1", "X-Content-Type-Options": "nosniff" } });
  if (!missing && !conflict && !known) console.error("Task operation failed:", { code, name: error instanceof Error ? error.name : "UnknownError", message });
  return Response.json({ error: missing ? message : conflict ? message : known ? message : "Task operation failed." }, { status: missing ? 404 : conflict ? 409 : known ? 400 : 500, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

export const taskPrivateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

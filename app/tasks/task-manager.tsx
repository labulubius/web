"use client";

import { closestCenter, DndContext, DragEndEvent, KeyboardSensor, type Modifier, MouseSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CheckCircle2, ChevronDown, Circle, Folder, Home, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { FormEvent, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { OwnerGate } from "../owner-access";
import { useSiteAuth } from "../site-auth";
import { shortDate } from "./task-calendar";
import { ProjectDialog, TaskDialog, type TaskDialogValue } from "./task-dialogs";
import { consumePendingTaskId } from "./task-navigation";
import { TASK_ARCHIVE_PROJECT_ID, taskProjectIds, type PersonalTask, type TaskData, type TaskDraft, type TaskProject } from "./task-types";

const LOCATION_KEY = "site-tasks-location-v1";
type StoredLocation = { version: 2; view: "project"; projectId: string | null };
type TaskPatch = Partial<TaskDraft>;

function restrictTaskListDrag(list: HTMLUListElement | null, { active, draggingNodeRect, transform }: Parameters<Modifier>[0]) {
  if (!String(active?.id).startsWith("list:") || !draggingNodeRect || !list) return transform;
  const bounds = list.getBoundingClientRect();
  return {
    ...transform,
    x: 0,
    y: Math.min(
      Math.max(transform.y, bounds.top - draggingNodeRect.top),
      bounds.bottom - draggingNodeRect.bottom,
    ),
  };
}

function taskDateLabel(task: PersonalTask) {
  const start = task.startDate ? "Starts " + shortDate(task.startDate) : "";
  const due = task.endDate ? "Due " + shortDate(task.endDate) : "";
  return [start, due].filter(Boolean).join(" · ");
}

function SortableTaskRow({ task, projectName, disabled, expanded, onToggleExpand, onOpen, onComplete, onDelete }: {
  task: PersonalTask;
  projectName: string;
  disabled: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onOpen: () => void;
  onComplete: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: `list:${task.id}`, disabled });
  const description = (task.description ?? "").trim();
  const hasNewline = description.includes("\n");
  const descriptionRef = useRef<HTMLParagraphElement | null>(null);
  const [measuredOverflow, setMeasuredOverflow] = useState(false);

  useEffect(() => {
    if (!description || hasNewline || expanded) return;
    const element = descriptionRef.current;
    if (!element) return;
    const measure = () => {
      setMeasuredOverflow(element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1);
    };
    const raf = window.requestAnimationFrame(measure);
    if (typeof ResizeObserver === "undefined") {
      return () => window.cancelAnimationFrame(raf);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [description, hasNewline, expanded]);

  const isExpanded = Boolean(description) && expanded;
  const canExpand = Boolean(description) && (isExpanded || hasNewline || measuredOverflow);
  const meta = [projectName, taskDateLabel(task)].filter(Boolean).join(" · ");
  const stopDragStart = (event: { stopPropagation: () => void }) => event.stopPropagation();

  return <li ref={setNodeRef} className={`reorderable${disabled ? " disabled" : ""}${isDragging ? " dragging" : ""}${isExpanded ? " expanded" : ""}`} style={{ transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 2 : undefined }} onContextMenu={(event) => { if (!disabled) event.preventDefault(); }} {...listeners}>
    <button className="task-check" type="button" aria-label={`Complete ${task.title}`} title="Complete and remove task" disabled={disabled} onMouseDown={stopDragStart} onPointerDown={stopDragStart} onTouchStart={stopDragStart} onKeyDown={stopDragStart} onClick={onComplete}><Circle size={15} /></button>
    <div ref={setActivatorNodeRef} className="task-list-main" aria-label={`Reorder ${task.title}`} {...attributes}>
      <strong>{task.title}</strong>
      {description && (
        <p
          ref={descriptionRef}
          className={`task-description${isExpanded ? " expanded" : ""}${!isExpanded && canExpand ? " expandable" : ""}`}
          onClick={!isExpanded && canExpand ? onToggleExpand : undefined}
          onMouseDown={isExpanded ? stopDragStart : undefined}
          onPointerDown={isExpanded ? stopDragStart : undefined}
          onTouchStart={isExpanded ? stopDragStart : undefined}
        >{description}</p>
      )}
      {meta && <span className="task-list-meta">{meta}</span>}
    </div>
    <span className="task-list-actions" onMouseDown={stopDragStart} onPointerDown={stopDragStart} onTouchStart={stopDragStart} onKeyDown={stopDragStart}>
      {canExpand && (
        <button
          type="button"
          className={`task-expand${isExpanded ? " expanded" : ""}`}
          onClick={onToggleExpand}
          aria-expanded={isExpanded}
          aria-label={isExpanded ? `Collapse description for ${task.title}` : `Expand description for ${task.title}`}
          title={isExpanded ? "Collapse description" : "Expand description"}
        ><ChevronDown size={14} /></button>
      )}
      <button type="button" disabled={disabled} onClick={onOpen} aria-label={`Edit ${task.title}`} title="Edit task"><Pencil size={14} /></button>
      <button type="button" disabled={disabled} onClick={onDelete} aria-label={`Delete ${task.title}`} title="Delete task"><Trash2 size={14} /></button>
    </span>
  </li>;
}

function TaskList({ tasks, empty, projects, selectedProjectId, disabled, listRef, onOpen, onComplete, onDelete }: {
  tasks: PersonalTask[];
  empty: string;
  projects: TaskProject[];
  selectedProjectId: string | null;
  disabled: boolean;
  listRef: RefObject<HTMLUListElement | null>;
  onOpen: (value: TaskDialogValue) => void;
  onComplete: (task: PersonalTask) => void;
  onDelete: (task: PersonalTask) => void;
}) {
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const projectNames = new Map(projects.map((project) => [project.id, project.name]));
  const toggleExpanded = (taskId: string) => {
    setExpandedIds((current) => current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId]);
  };
  if (!tasks.length) return <div className="task-empty"><CheckCircle2 size={30} /><strong>Nothing here</strong><span>{empty}</span></div>;
  return <SortableContext items={tasks.map((task) => `list:${task.id}`)} strategy={verticalListSortingStrategy}>
    <ul ref={listRef} className="task-list">{tasks.map((task) => {
      const ids = taskProjectIds(task);
      const onlySelectedProject = Boolean(selectedProjectId) && ids.length === 1 && ids[0] === selectedProjectId;
      const names = onlySelectedProject
        ? []
        : ids.map((id) => projectNames.get(id)).filter((name): name is string => Boolean(name));
      const projectName = onlySelectedProject ? "" : (names.length > 0 ? names.join(" · ") : "Uncategorized");
      return <SortableTaskRow
        key={task.id}
        task={task}
        projectName={projectName}
        disabled={disabled}
        expanded={expandedIds.includes(task.id)}
        onToggleExpand={() => toggleExpanded(task.id)}
        onOpen={() => onOpen({ task })}
        onComplete={() => onComplete(task)}
        onDelete={() => onDelete(task)}
      />;
    })}</ul>
  </SortableContext>;
}

function SortableProjectRow({ project, active, disabled, onSelect, onEdit, onDelete }: {
  project: TaskProject;
  active: boolean;
  disabled: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: project.id, disabled });
  return <div className={`${active ? "selected" : ""} reorderable${isDragging ? " dragging" : ""}`} ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition, zIndex: isDragging ? 2 : undefined }}>
    <button type="button" onClick={onSelect} aria-current={active ? "page" : undefined} onContextMenu={(event) => { if (!disabled) event.preventDefault(); }} {...attributes} {...listeners}><Folder size={15} /><span title={project.name}>{project.name}</span></button>
    <span className="tasks-project-actions" onMouseDown={(event) => event.stopPropagation()} onPointerDown={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()}>
      <button type="button" onClick={onEdit} aria-label={`Edit ${project.name}`} title="Edit project"><Pencil size={12} /></button>
      <button type="button" onClick={onDelete} aria-label={`Delete ${project.name}`} title="Delete project"><Trash2 size={12} /></button>
    </span>
  </div>;
}

function readLocation(projects: TaskProject[]): StoredLocation | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(LOCATION_KEY) ?? "null") as
      { version?: number; view?: string; projectId?: string | null } | null;
    if (!value || ![1, 2].includes(value.version ?? -1)) return null;
    const projectId = value.view === "archive" ? TASK_ARCHIVE_PROJECT_ID : value.projectId ?? null;
    if ((value.view === "project" || value.view === "archive") && projectId && projects.some((project) => project.id === projectId)) {
      return { version: 2, view: "project", projectId };
    }
    if (["all", "inbox", "uncategorized", "project", "archive", "important", "gantt"].includes(value.view ?? "")) {
      return { version: 2, view: "project", projectId: projects[0]?.id ?? null };
    }
    return null;
  } catch {
    return null;
  }
}

export function TaskManager() {
  return <OwnerGate icon={<Home size={28} />} title="Home" label="LABULUBIUS WORKSPACE"><TaskWorkspace /></OwnerGate>;
}

function TaskWorkspace() {
  const { supabase, user, isAdmin } = useSiteAuth();
  const accountId = user?.id ?? null;
  const [data, setData] = useState<TaskData | null>(null);
  const [dataAccountId, setDataAccountId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [locationReady, setLocationReady] = useState(false);
  const [taskDialog, setTaskDialog] = useState<TaskDialogValue | null>(null);
  const [projectDialog, setProjectDialog] = useState<TaskProject | "new" | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const accountIdRef = useRef(accountId);
  const requestGeneration = useRef(0);
  const mutationQueue = useRef<Promise<void>>(Promise.resolve());
  const mutationSeq = useRef(0);
  const committedDataRef = useRef<TaskData | null>(null);
  const locationRestored = useRef(false);
  const taskListRef = useRef<HTMLUListElement | null>(null);
  const blockTaskClick = useRef(false);
  const taskListModifier = useCallback<Modifier>((args) => restrictTaskListDrag(taskListRef.current, args), []);
  const [draggingTask, setDraggingTask] = useState(false);
  const [draggingProject, setDraggingProject] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const authenticatedRequest = useCallback(async <T,>(url: string, options: RequestInit = {}) => {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session) throw new Error("Session expired. Please sign in again.");
    const response = await fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${sessionData.session.access_token}` }, cache: "no-store" });
    const body = await response.json().catch(() => null) as ({ error?: string } & T) | null;
    if (!response.ok) throw new Error(`${body?.error ?? "Task request failed."} (HTTP ${response.status})`);
    if (!body) throw new Error("Task response was incomplete.");
    return body;
  }, [supabase]);

  const api = useCallback(async (url: string, options: RequestInit = {}) => {
    const body = await authenticatedRequest<{ data?: TaskData }>(url, options);
    if (!body.data) throw new Error("Task response was incomplete.");
    return body.data;
  }, [authenticatedRequest]);

  const load = useCallback(async () => {
    if (!isAdmin || !accountId) return;
    const requestedAccountId = accountId;
    const generation = ++requestGeneration.current;
    setLoadingData(true); setError("");
    try {
      const next = await api("/api/tasks");
      if (generation === requestGeneration.current && accountIdRef.current === requestedAccountId) {
        committedDataRef.current = next;
        setData(next);
        setDataAccountId(requestedAccountId);
        if (!locationRestored.current) {
          locationRestored.current = true;
          const saved = readLocation(next.projects);
          setProjectId(saved ? saved.projectId : (next.projects[0]?.id ?? null));
          setLocationReady(true);
        }
      }
    }
    catch (failure) { if (generation === requestGeneration.current && accountIdRef.current === requestedAccountId) setError(failure instanceof Error ? failure.message : "Could not load tasks."); }
    finally { if (generation === requestGeneration.current && accountIdRef.current === requestedAccountId) setLoadingData(false); }
  }, [accountId, api, isAdmin]);

  useLayoutEffect(() => {
    accountIdRef.current = accountId;
    requestGeneration.current++;
    const reset = window.setTimeout(() => {
      if (accountIdRef.current !== accountId) return;
      committedDataRef.current = null;
      mutationSeq.current++;
      setData(null);
      setDataAccountId(null);
      setLoadingData(true);
      setTaskDialog(null);
      setProjectDialog(null);
      setLocationReady(false);
      locationRestored.current = false;
    }, 0);
    return () => window.clearTimeout(reset);
  }, [accountId]);

  useEffect(() => {
    const generation = requestGeneration;
    const timer = window.setTimeout(() => void load(), 0);
    return () => { window.clearTimeout(timer); generation.current++; };
  }, [load]);

  useEffect(() => {
    if (!locationReady) return;
    try { window.localStorage.setItem(LOCATION_KEY, JSON.stringify({ version: 2, view: "project", projectId } satisfies StoredLocation)); }
    catch { /* Task navigation still works when browser storage is unavailable. */ }
  }, [locationReady, projectId]);

  const openTaskById = useCallback((taskId: string) => {
    if (!data) return false;
    const target = data.tasks.find((item) => item.id === taskId);
    if (!target) return false;
    const validProjectId = taskProjectIds(target).find((id) => data.projects.some((project) => project.id === id)) ?? null;
    if (validProjectId) setProjectId(validProjectId);
    setTaskDialog({ task: target });
    return true;
  }, [data]);

  useEffect(() => {
    if (!data) return;
    const pendingId = consumePendingTaskId();
    if (pendingId) {
      const t = window.setTimeout(() => { openTaskById(pendingId); }, 0);
      return () => window.clearTimeout(t);
    }
  }, [data, openTaskById]);

  useEffect(() => {
    const onOpenTask = (event: Event) => {
      const detail = (event as CustomEvent<{ taskId?: string }>).detail;
      if (!detail?.taskId) return;
      if (openTaskById(detail.taskId)) {
        consumePendingTaskId();
      }
    };
    window.addEventListener("labulubius:open-task", onOpenTask);
    return () => window.removeEventListener("labulubius:open-task", onOpenTask);
  }, [openTaskById]);

  function reconcileQueuedRequest(url: string, options: RequestInit): RequestInit {
    const committed = committedDataRef.current;
    if (!committed || options.method !== "PATCH" || typeof options.body !== "string") return options;
    try {
      const parsed = JSON.parse(options.body) as { mode?: string; taskIds?: string[]; projectIds?: string[] };
      if (url === "/api/tasks" && Array.isArray(parsed.taskIds)) {
        const liveIds = new Set(committed.tasks.map((item) => item.id));
        const seen = new Set<string>();
        const nextIds = parsed.taskIds.filter((id) => {
          if (!liveIds.has(id) || seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        for (const item of committed.tasks) {
          if (!seen.has(item.id)) nextIds.push(item.id);
        }
        return { ...options, body: JSON.stringify({ ...parsed, taskIds: nextIds }) };
      }
      if (url === "/api/tasks/projects" && Array.isArray(parsed.projectIds)) {
        const liveIds = new Set(committed.projects.map((item) => item.id));
        const seen = new Set<string>();
        const nextIds = parsed.projectIds.filter((id) => {
          if (!liveIds.has(id) || seen.has(id)) return false;
          seen.add(id);
          return true;
        });
        for (const item of committed.projects) {
          if (!seen.has(item.id)) nextIds.push(item.id);
        }
        return { ...options, body: JSON.stringify({ ...parsed, projectIds: nextIds }) };
      }
    } catch {
      return options;
    }
    return options;
  }

  function applyOptimisticDelete(url: string, options: RequestInit) {
    if (options.method !== "DELETE") return;
    const taskMatch = /^\/api\/tasks\/([^/]+)$/.exec(url);
    if (taskMatch && taskMatch[1] !== "projects") {
      const targetId = taskMatch[1];
      setData((current) => current ? { ...current, tasks: current.tasks.filter((item) => item.id !== targetId) } : current);
      return;
    }
    const projectMatch = /^\/api\/tasks\/projects\/([^/]+)$/.exec(url);
    if (projectMatch) {
      const targetId = projectMatch[1];
      setData((current) => {
        if (!current) return current;
        const projects = current.projects.filter((item) => item.id !== targetId);
        const tasks = current.tasks.map((task) => {
          const nextIds = taskProjectIds(task).filter((id) => id !== targetId);
          return { ...task, projectId: nextIds[0] ?? null, projectIds: nextIds };
        });
        return { ...current, projects, tasks };
      });
    }
  }

  async function mutate(url: string, options: RequestInit) {
    const seq = ++mutationSeq.current;
    setError("");
    applyOptimisticDelete(url, options);
    let ok = false;
    const run = mutationQueue.current.then(async () => {
      try {
        const next = await api(url, reconcileQueuedRequest(url, options));
        committedDataRef.current = next;
        if (seq === mutationSeq.current) setData(next);
        ok = true;
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "Could not save changes.");
        if (seq === mutationSeq.current && committedDataRef.current) {
          setData(committedDataRef.current);
        }
      }
    });
    mutationQueue.current = run.catch(() => {});
    await run;
    const isReorder = options.method === "PATCH" && (url === "/api/tasks" || url === "/api/tasks/projects");
    return ok || (isReorder && seq !== mutationSeq.current);
  }

  async function createTask(draft: TaskDraft) {
    return mutate("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) });
  }

  async function patchTask(task: PersonalTask, patch: TaskPatch) {
    const before = committedDataRef.current ?? data;
    setData((current) => current ? { ...current, tasks: current.tasks.map((item) => item.id === task.id ? { ...item, ...patch, updatedAt: new Date().toISOString() } : item) } : current);
    const ok = await mutate(`/api/tasks/${task.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    if (!ok && before && committedDataRef.current) setData(committedDataRef.current);
    return ok;
  }

  function closeTaskDialog() {
    setTaskDialog(null);
  }

  const rememberTaskDraft = useCallback((draft: TaskDraft) => {
    // SiteAuth may briefly unmount TaskDialog while rechecking a resumed tab;
    // keep the uncontrolled form values in this still-mounted parent state.
    setTaskDialog((current) => {
      if (!current || current.draft &&
        current.draft.title === draft.title && current.draft.description === draft.description &&
        current.draft.projectId === draft.projectId &&
        JSON.stringify(current.draft.projectIds ?? []) === JSON.stringify(draft.projectIds ?? []) &&
        current.draft.startDate === draft.startDate &&
        current.draft.endDate === draft.endDate) return current;
      return { ...current, draft };
    });
  }, []);

  async function saveTask(draft: TaskDraft) {
    setSaving(true);
    try {
      const ok = taskDialog?.task ? await patchTask(taskDialog.task, draft) : await createTask(draft);
      if (ok) closeTaskDialog();
    } finally {
      setSaving(false);
    }
  }

  async function completeTask(task: PersonalTask) {
    const ok = await mutate(`/api/tasks/${task.id}`, { method: "DELETE" });
    if (ok) closeTaskDialog();
  }

  async function deleteTask(task: PersonalTask) {
    if (!window.confirm(`Delete “${task.title}”? This cannot be undone.`)) return;
    const ok = await mutate(`/api/tasks/${task.id}`, { method: "DELETE" });
    if (ok) closeTaskDialog();
  }

  async function saveProject(name: string) {
    setSaving(true);
    try {
      const editing = projectDialog !== "new" && projectDialog;
      const url = editing ? `/api/tasks/projects/${editing.id}` : "/api/tasks/projects";
      const ok = await mutate(url, { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      if (ok) setProjectDialog(null);
    } finally {
      setSaving(false);
    }
  }

  async function deleteProject(project: TaskProject) {
    if (!window.confirm(`Delete project “${project.name}”? Tasks only in this project will become Uncategorized and keep their dates; tasks also in other projects will stay there.`)) return;
    const remaining = data?.projects.filter((item) => item.id !== project.id) ?? [];
    if (projectId === project.id) setProjectId(remaining[0]?.id ?? null);
    setProjectDialog(null);
    const ok = await mutate(`/api/tasks/projects/${project.id}`, { method: "DELETE" });
    if (!ok && projectId === project.id) setProjectId(project.id);
  }

  async function quickAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const title = String(new FormData(form).get("title") ?? "").trim();
    const activeProjectId = selectedProject?.id ?? null;
    if (!title) {
      setTaskDialog({ defaults: { projectId: activeProjectId, projectIds: activeProjectId ? [activeProjectId] : [] } });
      return;
    }
    const values = { title, projectId: activeProjectId, projectIds: activeProjectId ? [activeProjectId] : [] };
    const ok = await mutate("/api/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
    if (ok) form.reset();
  }

  function selectProject(selectedProjectId: string) {
    setProjectId(selectedProjectId);
    setError("");
  }

  async function projectDragEnd(event: DragEndEvent) {
    if (!data || !event.over || event.active.id === event.over.id) return;
    const sourceIndex = data.projects.findIndex((project) => project.id === event.active.id);
    const targetIndex = data.projects.findIndex((project) => project.id === event.over?.id);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const before = data;
    const projects = arrayMove(data.projects, sourceIndex, targetIndex);
    setData({ ...data, projects });
    const ok = await mutate("/api/tasks/projects", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ projectIds: projects.map((project) => project.id) }) });
    if (!ok) setData(before);
  }

  const selectedProject = data?.projects.find((project) => project.id === projectId) ?? data?.projects[0] ?? null;
  const visibleTasks = selectedProject
    ? (data?.tasks.filter((task) => taskProjectIds(task).includes(selectedProject.id)) ?? [])
    : (data?.tasks ?? []);

  async function taskListDragEnd(event: DragEndEvent) {
    if (!data || !event.over || event.active.id === event.over.id) return;
    const sourceId = String(event.active.id).replace(/^list:/, "");
    const targetId = String(event.over.id).replace(/^list:/, "");
    const sourceIndex = visibleTasks.findIndex((task) => task.id === sourceId);
    const targetIndex = visibleTasks.findIndex((task) => task.id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const before = data;
    const moved = arrayMove(visibleTasks, sourceIndex, targetIndex);
    const visibleIds = new Set(moved.map((task) => task.id));
    let cursor = 0;
    const tasks = data.tasks.map((task) => visibleIds.has(task.id) ? moved[cursor++] : task);
    setData({ ...data, tasks });
    const ok = await mutate("/api/tasks", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: "base", taskIds: tasks.map((task) => task.id) }) });
    if (!ok) setData(before);
  }

  const title = selectedProject?.name ?? "Tasks";

  if (loadingData && (!data || dataAccountId !== accountId)) return <section className="task-loading" role="status"><RefreshCw size={20} /> Loading tasks…</section>;
  if (!data || dataAccountId !== accountId) return <section className="task-loading"><p role="alert">{error || "Could not load tasks."}</p><button type="button" onClick={() => void load()}>Retry</button></section>;

  return <>
    <div className="task-layout" data-dragging-task={draggingTask ? "true" : undefined} data-dragging-project={draggingProject ? "true" : undefined}>
      <aside id="page-sidebar" className="places-sidebar tasks-sidebar" aria-label="Task projects">
        <div className="tasks-project-heading"><h2>Projects</h2><button type="button" onClick={() => setProjectDialog("new")} aria-label="Create project" title="Create project"><Plus size={14} /></button></div>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={() => { setDraggingProject(true); if (typeof navigator !== "undefined") navigator.vibrate?.(12); }} onDragCancel={() => setDraggingProject(false)} onDragEnd={(event) => { setDraggingProject(false); void projectDragEnd(event); }}>
          <SortableContext items={data.projects.map((project) => project.id)} strategy={verticalListSortingStrategy}>
            <div className="tasks-project-list">{data.projects.length === 0 ? <p>No projects yet</p> : data.projects.map((project) => <SortableProjectRow key={project.id} project={project} active={selectedProject?.id === project.id} disabled={false} onSelect={() => selectProject(project.id)} onEdit={() => setProjectDialog(project)} onDelete={() => void deleteProject(project)} />)}</div>
          </SortableContext>
        </DndContext>
      </aside>

      <main
        className="task-main"
        onMouseDownCapture={() => { blockTaskClick.current = false; }}
        onPointerDownCapture={() => { blockTaskClick.current = false; }}
        onTouchStartCapture={() => { blockTaskClick.current = false; }}
        onKeyDownCapture={() => { blockTaskClick.current = false; }}
        onClickCapture={(event) => {
          if (!blockTaskClick.current || !(event.target instanceof Element) || !event.target.closest(".task-description")) return;
          event.preventDefault();
          event.stopPropagation();
          blockTaskClick.current = false;
        }}
      >
        <header className="task-header">
          <div>
            <h1>{title}</h1>
            <p>{visibleTasks.length} {visibleTasks.length === 1 ? "task" : "tasks"}</p>
          </div>
          <form className="task-header-tools task-quick-add" onSubmit={(event) => void quickAdd(event)}>
            <label className="sr-only" htmlFor="quick-task-title">Quick add task</label>
            <input
              id="quick-task-title"
              name="title"
              maxLength={200}
              placeholder={selectedProject ? `Quick add to ${selectedProject.name}…` : "Quick add task…"}
              autoComplete="off"
            />
            <button className="task-header-action primary" type="submit" title="Add task">
              <Plus size={15} /> Task
            </button>
          </form>
        </header>
        {error && <p className="task-error" role="alert">{error}</p>}
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[taskListModifier]} onDragStart={() => { blockTaskClick.current = true; setDraggingTask(true); if (typeof navigator !== "undefined") navigator.vibrate?.(12); }} onDragCancel={() => { blockTaskClick.current = true; setDraggingTask(false); }} onDragEnd={(event) => { blockTaskClick.current = true; setDraggingTask(false); void taskListDragEnd(event); }}>
          <TaskList tasks={visibleTasks} empty={selectedProject ? "This project has no tasks." : "No tasks yet."} projects={data.projects} selectedProjectId={selectedProject?.id ?? null} disabled={false} listRef={taskListRef} onOpen={setTaskDialog} onComplete={(task) => void completeTask(task)} onDelete={(task) => void deleteTask(task)} />
        </DndContext>
      </main>
    </div>
    {taskDialog && <TaskDialog value={taskDialog} projects={data.projects} busy={saving} error={error} onClose={closeTaskDialog} onDraftChange={rememberTaskDraft} onSave={saveTask} />}
    {projectDialog && <ProjectDialog project={projectDialog === "new" ? undefined : projectDialog} busy={saving} onClose={() => setProjectDialog(null)} onSave={saveProject} />}
  </>;
}

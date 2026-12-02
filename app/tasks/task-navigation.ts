let pendingTaskId: string | null = null;

export function setPendingTaskId(id: string) {
  pendingTaskId = id;
}

export function consumePendingTaskId(): string | null {
  const next = pendingTaskId;
  pendingTaskId = null;
  return next;
}

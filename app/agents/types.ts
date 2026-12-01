export type AgentId = "claude" | "agy" | "codex";

export type ModelOption = {
  id: string;
  label: string;
};

export type AgentCatalogItem = {
  id: AgentId;
  label: string;
  available: boolean;
  version: string | null;
  modes: string[];
  efforts: string[];
  models: ModelOption[];
};

export type GatewayHealth = {
  ok: boolean;
  host: string;
  agents: AgentCatalogItem[];
  activeRuns: number;
  activeTerminals: number;
  vncAvailable?: boolean;
  activeVnc?: number;
};

export type ToolCallItem = {
  callId: string;
  name: string;
  input: unknown;
  output: string | null;
  isError?: boolean;
};

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  thinking?: string;
  tools?: ToolCallItem[];
  createdAt: string;
};

export type SessionMeta = {
  id: string;
  title: string;
  agent: AgentId;
  nativeSessionId: string | null;
  cwd: string;
  model: string;
  mode: string;
  effort: string;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
  running?: boolean;
};

export type SessionDetail = SessionMeta & {
  messages: ChatMessage[];
};

export type StreamEvent =
  | { type: "session.init"; nativeSessionId?: string; model?: string }
  | { type: "thinking.delta"; text: string }
  | { type: "message.delta"; text: string }
  | { type: "tool.start"; callId: string; name: string; input: unknown }
  | { type: "tool.result"; callId: string; output: string; isError?: boolean }
  | { type: "turn.done"; nativeSessionId?: string; durationMs?: number; usage?: unknown }
  | { type: "error"; message: string };

export type WorkspaceRoot = { path: string; label: string };
export type TreeItem = { name: string; path: string; kind: "dir" | "file" };
export type GitInfo = {
  isGitRepo: boolean;
  branch: string | null;
  files: { status: string; path: string }[];
  diff: string;
};
export type McpListResult = {
  agent: AgentId;
  servers: { name: string; detail: string }[];
  raw: string;
  error?: string;
};

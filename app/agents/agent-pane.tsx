"use client";

import { Bot, Plug, Send, Square, Terminal, Wrench, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { agentApiJson, streamAgentTurn } from "./api";
import styles from "./agents.module.css";
import { MarkdownView } from "./markdown-view";
import type {
  AgentCatalogItem,
  ChatMessage,
  SessionDetail,
  ToolCallItem,
} from "./types";

function ToolStepsGroup({
  tools,
  onOpenFile,
}: {
  tools: ToolCallItem[];
  onOpenFile: (p: string) => void;
}) {
  const names = [...new Set(tools.map((t) => t.name))].slice(0, 4).join(", ");
  const hasErr = tools.some((t) => t.isError);
  return (
    <details className={styles.toolGroup}>
      <summary className={styles.toolGroupSummary}>
        <Wrench size={13} />
        <span>
          Used {tools.length} {tools.length === 1 ? "tool" : "tools"} · {names}
        </span>
        {hasErr && <span className={styles.toolBadgeErr}>· error</span>}
      </summary>
      <div className={styles.toolList}>
        {tools.map((t) => {
          const inputObj = t.input && typeof t.input === "object" ? (t.input as Record<string, unknown>) : null;
          const filePath =
            (typeof inputObj?.file_path === "string" && inputObj.file_path) ||
            (typeof inputObj?.path === "string" && inputObj.path) ||
            null;
          return (
            <div key={t.callId} className={styles.toolCard}>
              <div className={styles.toolCardHead}>
                <span>{t.name}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  {filePath && (
                    <button
                      type="button"
                      className={styles.fileChip}
                      onClick={() => onOpenFile(filePath)}
                    >
                      Open file
                    </button>
                  )}
                  {t.output !== null && (
                    <span className={t.isError ? styles.toolBadgeErr : styles.toolBadgeOk}>
                      {t.isError ? "failed" : "done"}
                    </span>
                  )}
                </div>
              </div>
              {t.input !== undefined && (
                <pre className={styles.toolPre}>
                  {typeof t.input === "string" ? t.input : JSON.stringify(t.input, null, 2)}
                </pre>
              )}
              {t.output !== null && (
                <pre className={styles.toolPre}>{t.output}</pre>
              )}
            </div>
          );
        })}
      </div>
    </details>
  );
}

export function AgentPane({
  sessionId,
  catalog,
  onSessionUpdated,
  onOpenFile,
  onOpenMcp,
  onTakeoverTerminal,
}: {
  sessionId: string;
  catalog: AgentCatalogItem[];
  onSessionUpdated: () => void;
  onOpenFile: (path: string) => void;
  onOpenMcp: (agent: SessionDetail["agent"]) => void;
  onTakeoverTerminal: (session: SessionDetail) => void;
}) {
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [running, setRunning] = useState(false);

  // Live streaming draft state
  const [draftText, setDraftText] = useState("");
  const [draftThinking, setDraftThinking] = useState("");
  const [draftTools, setDraftTools] = useState<ToolCallItem[]>([]);

  // Floating /btw side-question state
  const [btwState, setBtwState] = useState<{
    question: string;
    answer: string;
    loading: boolean;
  } | null>(null);

  // @file autocomplete
  const [atFiles, setAtFiles] = useState<string[]>([]);
  const [atQuery, setAtQuery] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const loadSession = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await agentApiJson<{ session: SessionDetail }>(
        `/api/agents/sessions/${encodeURIComponent(sessionId)}`
      );
      setSession(data.session);
      setRunning(Boolean(data.session.running));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load session");
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadSession(), 0);
    return () => window.clearTimeout(t);
  }, [loadSession]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [session?.messages.length, draftText, draftThinking, draftTools.length]);

  useEffect(() => {
    const match = input.match(/(?:^|\s)@([^\s@]*)$/);
    if (!match || !session?.cwd) {
      setAtQuery(null);
      setAtFiles([]);
      return;
    }
    const q = match[1];
    setAtQuery(q);
    const timer = window.setTimeout(async () => {
      try {
        const res = await agentApiJson<{ files: string[] }>(
          `/api/agents/workspace?action=search&cwd=${encodeURIComponent(session.cwd)}&q=${encodeURIComponent(q)}`
        );
        setAtFiles(res.files.slice(0, 12));
      } catch {
        setAtFiles([]);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [input, session?.cwd]);

  const agentInfo = catalog.find((c) => c.id === session?.agent);
  const isBtwInput = input.trimStart().startsWith("/btw ");

  async function patchConfig(patch: Partial<Pick<SessionDetail, "model" | "mode" | "effort">>) {
    if (!session) return;
    setSession({ ...session, ...patch });
    try {
      await agentApiJson(`/api/agents/sessions/${encodeURIComponent(session.id)}`, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      onSessionUpdated();
    } catch {
      // ignore
    }
  }

  async function onSend() {
    if (!session) return;
    const prompt = input.trim();
    if (!prompt) return;

    // Handle /btw ephemeral side-question without polluting main chat!
    if (prompt.startsWith("/btw ")) {
      const q = prompt.slice(5).trim();
      if (!q) return;
      setInput("");
      setBtwState({ question: q, answer: "", loading: true });
      try {
        await streamAgentTurn(
          `/api/agents/sessions/${encodeURIComponent(session.id)}/btw`,
          { prompt: q },
          (ev) => {
            if (ev.type === "message.delta") {
              setBtwState((prev) => (prev ? { ...prev, answer: prev.answer + ev.text } : prev));
            } else if (ev.type === "error") {
              setBtwState((prev) =>
                prev ? { ...prev, answer: prev.answer + `\n\nError: ${ev.message}` } : prev
              );
            }
          }
        );
      } catch (err) {
        setBtwState((prev) =>
          prev
            ? {
                ...prev,
                answer: err instanceof Error ? err.message : "Side question failed",
              }
            : prev
        );
      } finally {
        setBtwState((prev) => (prev ? { ...prev, loading: false } : prev));
      }
      return;
    }

    if (running) return;
    setInput("");
    setError(null);
    setRunning(true);
    setDraftText("");
    setDraftThinking("");
    setDraftTools([]);

    const optimisticUser: ChatMessage = {
      id: `local-${Date.now()}`,
      role: "user",
      text: prompt,
      createdAt: new Date().toISOString(),
    };
    setSession((prev) => (prev ? { ...prev, messages: [...prev.messages, optimisticUser] } : prev));

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      await streamAgentTurn(
        `/api/agents/sessions/${encodeURIComponent(session.id)}/turns`,
        {
          prompt,
          model: session.model,
          mode: session.mode,
          effort: session.effort,
        },
        (ev) => {
          if (ev.type === "message.delta") {
            setDraftText((t) => t + ev.text);
          } else if (ev.type === "thinking.delta") {
            setDraftThinking((t) => t + ev.text);
          } else if (ev.type === "tool.start") {
            setDraftTools((list) => [
              ...list,
              { callId: ev.callId, name: ev.name, input: ev.input, output: null },
            ]);
          } else if (ev.type === "tool.result") {
            setDraftTools((list) =>
              list.map((t) =>
                t.callId === ev.callId
                  ? { ...t, output: ev.output, isError: Boolean(ev.isError) }
                  : t
              )
            );
          } else if (ev.type === "error") {
            setError(ev.message);
          }
        },
        ctrl.signal
      );
      await loadSession();
      onSessionUpdated();
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setError(err instanceof Error ? err.message : "Failed to run turn");
      }
    } finally {
      abortRef.current = null;
      setRunning(false);
      setDraftText("");
      setDraftThinking("");
      setDraftTools([]);
    }
  }

  async function onStop() {
    abortRef.current?.abort();
    if (!session) return;
    try {
      await agentApiJson(`/api/agents/sessions/${encodeURIComponent(session.id)}/abort`, {
        method: "POST",
      });
    } catch {
      // ignore
    }
    setRunning(false);
  }

  function insertAtFile(file: string) {
    setInput((prev) => prev.replace(/(^|\s)@[^\s@]*$/, `$1@${file} `));
    setAtFiles([]);
    setAtQuery(null);
  }

  if (loading && !session) {
    return (
      <div className={styles.pane}>
        <div className={styles.emptyPane}>
          <p>Loading session...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className={styles.pane}>
        <div className={styles.emptyPane}>
          <p>{error || "Session not found."}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.pane}>
      <div className={styles.paneHeader}>
        <div className={styles.paneHeaderLeft}>
          <span className={styles.agentPill}>
            <Bot size={12} />
            {agentInfo?.label || session.agent}
          </span>
          <span className={styles.cwdLabel} title={session.cwd}>
            {session.cwd}
          </span>
        </div>
        <button
          type="button"
          className={styles.iconActionBtn}
          onClick={() => onTakeoverTerminal(session)}
          title="Resume this session in the interactive Mac mini PTY terminal"
        >
          <Terminal size={12} />
          <span>Terminal Takeover</span>
        </button>
      </div>

      {btwState && (
        <div className={styles.btwFloat} role="region" aria-label="Side question">
          <div className={styles.btwHeader}>
            <span>/btw · {btwState.question.slice(0, 42)}</span>
            <button
              type="button"
              className={styles.copyBtn}
              onClick={() => setBtwState(null)}
              aria-label="Close side question"
            >
              <X size={13} />
            </button>
          </div>
          <div className={styles.btwBody}>
            {btwState.answer ? (
              <MarkdownView content={btwState.answer} onOpenFile={onOpenFile} />
            ) : (
              <span style={{ color: "var(--text-muted)" }}>Thinking (ephemeral, won&apos;t pollute chat)...</span>
            )}
          </div>
        </div>
      )}

      <div ref={scrollRef} className={styles.messagesScroll}>
        {session.messages.length === 0 && !running && (
          <div className={styles.emptyPane}>
            <Bot size={28} />
            <h2>{session.title}</h2>
            <p>
              Connected to <strong>{agentInfo?.label || session.agent}</strong> on Mac mini.
              Type a task, use <code>@file</code> to reference workspace files, or start with{" "}
              <code>/btw </code> for a quick side question.
            </p>
          </div>
        )}

        {session.messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className={styles.msgUser}>
              {m.text}
            </div>
          ) : (
            <div key={m.id} className={styles.msgAssistant}>
              {m.thinking && (
                <details className={styles.thinkingBox}>
                  <summary className={styles.thinkingSummary}>Thought process</summary>
                  <div className={styles.thinkingBody}>{m.thinking}</div>
                </details>
              )}
              {m.tools && m.tools.length > 0 && (
                <ToolStepsGroup tools={m.tools} onOpenFile={onOpenFile} />
              )}
              {m.text && <MarkdownView content={m.text} onOpenFile={onOpenFile} />}
            </div>
          )
        )}

        {running && (
          <div className={styles.msgAssistant}>
            {draftThinking && (
              <details className={styles.thinkingBox} open>
                <summary className={styles.thinkingSummary}>Thinking...</summary>
                <div className={styles.thinkingBody}>{draftThinking}</div>
              </details>
            )}
            {draftTools.length > 0 && (
              <ToolStepsGroup tools={draftTools} onOpenFile={onOpenFile} />
            )}
            {draftText ? (
              <MarkdownView content={draftText} onOpenFile={onOpenFile} />
            ) : (
              <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                Agent is working on Mac mini...
              </span>
            )}
          </div>
        )}

        {error && <div className={styles.errorBanner}>{error}</div>}
      </div>

      <div className={styles.composerWrap}>
        {atQuery !== null && atFiles.length > 0 && (
          <div className={styles.atPopup}>
            {atFiles.map((f) => (
              <button key={f} type="button" className={styles.atItem} onClick={() => insertAtFile(f)}>
                @{f}
              </button>
            ))}
          </div>
        )}

        <div className={styles.composerBox}>
          <textarea
            className={styles.composerInput}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask the agent... (@file to reference, /btw to side-ask, Ctrl+Enter to send)"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void onSend();
              } else if (e.key === "Escape" && running) {
                e.preventDefault();
                void onStop();
              }
            }}
          />
          <div className={styles.composerBar}>
            <div className={styles.composerControls}>
              {isBtwInput && <span className={styles.btwBadge}>/btw ephemeral</span>}
              <select
                className={styles.miniSelect}
                value={session.model}
                onChange={(e) => void patchConfig({ model: e.target.value })}
                aria-label="Model"
                title="Model"
              >
                {(agentInfo?.models || [{ id: "", label: "Default (CLI)" }]).map((m) => (
                  <option key={m.id || "default"} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <select
                className={styles.miniSelect}
                value={session.mode}
                onChange={(e) => void patchConfig({ mode: e.target.value })}
                aria-label="Execution mode"
                title="Execution mode"
              >
                {(agentInfo?.modes || ["default"]).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                className={styles.miniSelect}
                value={session.effort}
                onChange={(e) => void patchConfig({ effort: e.target.value })}
                aria-label="Reasoning effort"
                title="Reasoning effort"
              >
                {(agentInfo?.efforts || ["medium"]).map((ef) => (
                  <option key={ef} value={ef}>
                    effort: {ef}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={styles.iconActionBtn}
                onClick={() => onOpenMcp(session.agent)}
                title="Manage MCP servers"
              >
                <Plug size={12} />
                <span>MCP</span>
              </button>
            </div>

            {running && !isBtwInput ? (
              <button type="button" className={styles.stopBtn} onClick={() => void onStop()}>
                <Square size={12} />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                className={styles.sendBtn}
                onClick={() => void onSend()}
                disabled={!input.trim()}
              >
                <Send size={12} />
                <span>{isBtwInput ? "Ask /btw" : "Send"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

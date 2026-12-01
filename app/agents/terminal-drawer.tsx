"use client";

import "@xterm/xterm/css/xterm.css";
import { RefreshCw, Terminal as TerminalIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { agentApiJson } from "./api";
import styles from "./agents.module.css";

function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export function TerminalDrawer({
  cwd,
  initialCommand,
  onClearInitialCommand,
  onClose,
}: {
  cwd: string;
  initialCommand?: string | null;
  onClearInitialCommand?: () => void;
  onClose: () => void;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [status, setStatus] = useState<"connecting" | "connected" | "closed" | "error">("connecting");
  const [statusText, setStatusText] = useState("Connecting to Mac mini PTY...");
  const [reconnectSeq, setReconnectSeq] = useState(0);

  useEffect(() => {
    let disposed = false;
    let term: import("@xterm/xterm").Terminal | null = null;
    let fitAddon: import("@xterm/addon-fit").FitAddon | null = null;
    let observer: ResizeObserver | null = null;
    let ws: WebSocket | null = null;

    async function boot() {
      if (!mountRef.current) return;
      setStatus("connecting");
      setStatusText("Requesting one-time terminal ticket...");

      const [{ Terminal }, { FitAddon }, { WebLinksAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
        import("@xterm/addon-web-links"),
      ]);
      if (disposed || !mountRef.current) return;

      term = new Terminal({
        cursorBlink: true,
        fontSize: 13,
        fontFamily: "var(--font-noto-mono), Menlo, Monaco, Consolas, monospace",
        theme: {
          background: "#141618",
          foreground: "#eff0f1",
          cursor: "#3daee9",
          selectionBackground: "rgba(61, 174, 233, 0.35)",
        },
        scrollback: 3000,
      });
      fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.loadAddon(new WebLinksAddon());
      mountRef.current.innerHTML = "";
      term.open(mountRef.current);
      fitAddon.fit();

      try {
        const { ticket } = await agentApiJson<{ ticket: string }>("/api/agents/ws-ticket", {
          method: "POST",
          body: JSON.stringify({ cwd }),
        });
        if (disposed) return;

        const wsUrl =
          process.env.NEXT_PUBLIC_AGENTS_WS_URL ||
          `wss://agents-ws.labulubius.com/ws/terminal`;
        ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          if (!ws || !term) return;
          ws.send(
            JSON.stringify({
              type: "auth",
              ticket,
              cwd,
              cols: term.cols || 100,
              rows: term.rows || 24,
            })
          );
        };

        ws.onmessage = (ev) => {
          if (!term) return;
          try {
            const msg = JSON.parse(String(ev.data));
            if (msg.type === "ready") {
              setStatus("connected");
              setStatusText(`zsh · ${msg.cwd || cwd}`);
              term.focus();
              if (initialCommand && ws && ws.readyState === WebSocket.OPEN) {
                ws.send(
                  JSON.stringify({
                    type: "in",
                    data: encodeBase64Utf8(initialCommand + "\r"),
                  })
                );
                onClearInitialCommand?.();
              }
            } else if (msg.type === "out" && typeof msg.data === "string") {
              term.write(decodeBase64ToBytes(msg.data));
            } else if (msg.type === "exit") {
              setStatus("closed");
              setStatusText(`Exited (code ${msg.code ?? 0})`);
            }
          } catch {
            // ignore
          }
        };

        ws.onerror = () => {
          if (disposed) return;
          setStatus("error");
          setStatusText("WebSocket error (check agents-ws.labulubius.com)");
        };

        ws.onclose = (ev) => {
          if (disposed) return;
          setStatus((prev) => (prev === "error" ? "error" : "closed"));
          setStatusText(ev.reason || "Disconnected");
        };

        term.onData((data) => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "in", data: encodeBase64Utf8(data) }));
          }
        });

        observer = new ResizeObserver(() => {
          if (!fitAddon || !term) return;
          fitAddon.fit();
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
          }
        });
        observer.observe(mountRef.current);
      } catch (err) {
        if (disposed) return;
        setStatus("error");
        setStatusText(err instanceof Error ? err.message : "Failed to connect");
      }
    }

    void boot();

    return () => {
      disposed = true;
      observer?.disconnect();
      ws?.close();
      wsRef.current = null;
      term?.dispose();
    };
  }, [cwd, reconnectSeq, initialCommand, onClearInitialCommand]);

  return (
    <section className={styles.terminalDrawer} aria-label="Mac mini interactive terminal">
      <div className={styles.terminalHeader}>
        <div className={styles.terminalHeaderLeft}>
          <TerminalIcon size={14} />
          <strong>Mac mini PTY</strong>
          <span
            style={{
              color:
                status === "connected"
                  ? "#27ae60"
                  : status === "error"
                    ? "#da4453"
                    : "#a1a9b1",
            }}
          >
            {statusText}
          </span>
        </div>
        <div className={styles.tabActions}>
          <button
            type="button"
            className={styles.iconActionBtn}
            onClick={() => setReconnectSeq((n) => n + 1)}
            title="Reconnect terminal"
          >
            <RefreshCw size={12} />
            <span>Reconnect</span>
          </button>
          <button
            type="button"
            className={styles.iconActionBtn}
            onClick={onClose}
            title="Close terminal drawer"
          >
            <X size={13} />
          </button>
        </div>
      </div>
      <div ref={mountRef} className={styles.terminalMount} />
    </section>
  );
}

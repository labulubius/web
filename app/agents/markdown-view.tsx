"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import styles from "./agents.module.css";

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  async function onCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  }

  return (
    <div className={styles.codeBlock}>
      <div className={styles.codeHeader}>
        <span>{lang || "text"}</span>
        <button type="button" className={styles.copyBtn} onClick={onCopy}>
          {copied ? <Check size={12} /> : <Copy size={12} />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre className={styles.codePre}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInline(text: string, onOpenFile?: (path: string) => void) {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return <strong key={i}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      const inner = tok.slice(1, -1);
      const looksLikePath =
        onOpenFile &&
        /^[a-zA-Z0-9._/-]+\.[a-zA-Z0-9]{1,8}$/.test(inner) &&
        !inner.startsWith("http");
      if (looksLikePath) {
        return (
          <button
            key={i}
            type="button"
            className={styles.fileChip}
            onClick={() => onOpenFile(inner)}
            title={`Preview ${inner}`}
          >
            {inner}
          </button>
        );
      }
      return (
        <code key={i} className={styles.inlineCode}>
          {inner}
        </code>
      );
    }
    return <span key={i}>{tok}</span>;
  });
}

export function MarkdownView({
  content,
  onOpenFile,
}: {
  content: string;
  onOpenFile?: (path: string) => void;
}) {
  const segments: { kind: "text" | "code"; lang?: string; value: string }[] = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ kind: "text", value: content.slice(lastIdx, match.index) });
    }
    segments.push({ kind: "code", lang: match[1] || "", value: match[2].replace(/\n$/, "") });
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < content.length) {
    segments.push({ kind: "text", value: content.slice(lastIdx) });
  }

  return (
    <div className={styles.markdown}>
      {segments.map((seg, idx) => {
        if (seg.kind === "code") {
          return <CodeBlock key={idx} lang={seg.lang || ""} code={seg.value} />;
        }
        const lines = seg.value.split("\n");
        return (
          <div key={idx} className={styles.mdBlock}>
            {lines.map((line, li) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={li} className={styles.mdSpacer} />;
              if (trimmed.startsWith("### ")) {
                return <h4 key={li}>{renderInline(trimmed.slice(4), onOpenFile)}</h4>;
              }
              if (trimmed.startsWith("## ")) {
                return <h3 key={li}>{renderInline(trimmed.slice(3), onOpenFile)}</h3>;
              }
              if (trimmed.startsWith("# ")) {
                return <h2 key={li}>{renderInline(trimmed.slice(2), onOpenFile)}</h2>;
              }
              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={li} className={styles.mdListItem}>
                    <span className={styles.mdBullet}>•</span>
                    <span>{renderInline(trimmed.replace(/^[-*]\s+/, ""), onOpenFile)}</span>
                  </div>
                );
              }
              return <p key={li}>{renderInline(line, onOpenFile)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
}

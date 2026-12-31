import { marked } from "marked";
import { useRef, type MouseEvent } from "react";
import type { Priority, StatusCategory } from "./api";
import { useAssetEmbeds } from "./hooks/useAssetEmbeds";
import { useDocEmbeds } from "./hooks/useDocEmbeds";
import { useMermaidBlocks } from "./hooks/useMermaidBlocks";
import { useTaskBlocks } from "./hooks/useTaskBlocks";
import { followLink } from "./links";
import { markdownLinks } from "./markdown-links";
import { mermaidMarkdown } from "./mermaid-markdown";
import { taskBlockMarkdown } from "./task-block-markdown";

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Agents write markdown; raw HTML inside it is shown as text, never executed.
marked.use({
  gfm: true,
  breaks: true,
  renderer: {
    html(token) {
      return escapeHtml(token.text);
    },
  },
});
// task://, space:// and the other schemes in links.ts become links that open in the app.
marked.use(markdownLinks);
// ```tasks fences become placeholders where useTaskBlocks draws the live list (docs.md §10.5).
marked.use(taskBlockMarkdown);
// ```mermaid fences become placeholders where useMermaidBlocks draws the diagram (D101).
marked.use(mermaidMarkdown);

/** A plain click on an app link navigates from the current route; modified clicks keep the browser's behaviour (new tab). */
function onLinkClick(e: MouseEvent<HTMLDivElement>) {
  const a = (e.target as Element).closest?.("a[data-link]");
  if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (followLink(a.getAttribute("data-link")!)) e.preventDefault();
}

/**
 * Rendered markdown. Embedded assets (`![alt](asset://...)`) load through signed content URLs; embedded
 * diagrams (`![caption](doc://...)`) draw their canvas; ```tasks blocks list their tasks; ```mermaid
 * blocks draw their diagram.
 */
export function Markdown({ text, className }: { text: string; className?: string }) {
  const html = marked.parse(text, { async: false }) as string;
  const ref = useRef<HTMLDivElement>(null);
  useAssetEmbeds(ref, html);
  const diagrams = useDocEmbeds(ref, html);
  const taskLists = useTaskBlocks(ref, html);
  const mermaid = useMermaidBlocks(ref, html);
  return (
    <>
      <div ref={ref} className={`md ${className ?? ""}`} onClick={onLinkClick} dangerouslySetInnerHTML={{ __html: html }} />
      {diagrams}
      {taskLists}
      {mermaid}
    </>
  );
}

export function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export const CATEGORY_LABEL: Record<StatusCategory, string> = {
  backlog: "Backlog",
  todo: "To do",
  in_progress: "In progress",
  review: "Review",
  done: "Done",
  cancelled: "Cancelled",
};

export const CATEGORY_COLOR: Record<StatusCategory, string> = {
  backlog: "#9ca3af",
  todo: "#64748b",
  in_progress: "#3b82f6",
  review: "#a855f7",
  done: "#22c55e",
  cancelled: "#ef4444",
};

export const PRIORITY_COLOR: Record<Priority, string> = {
  urgent: "var(--p-urgent)",
  high: "var(--p-high)",
  normal: "var(--p-normal)",
  low: "var(--p-low)",
};

function hash(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0;
  return Math.abs(h);
}

export function Avatar({ id, kind, name, size = 22 }: { id: string; kind?: string | null; name?: string | null; size?: number }) {
  const hue = hash(id) % 360;
  const initials = (name || id)
    .split(/[-_.@\s]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  return (
    <span
      className={`avatar ${kind === "agent" ? "agent" : ""}`}
      title={`${name ? `${name} · ` : ""}${id}${kind ? ` (${kind})` : ""}`}
      style={{ width: size, height: size, fontSize: size * 0.42, background: `hsl(${hue} 55% 52%)` }}
    >
      {initials || "?"}
    </span>
  );
}

const ICONS: Record<string, string> = {
  plus: "M12 5v14M5 12h14",
  refresh: "M21 12a9 9 0 1 1-2.64-6.36L21 8M21 3v5h-5",
  x: "M6 6l12 12M18 6L6 18",
  board: "M4 4h6v16H4zM14 4h6v10h-6z",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  activity: "M3 12h4l3-8 4 16 3-8h4",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  flag: "M5 21V4M5 4h11l-2 4 2 4H5",
  filter: "M4 5h16l-6 7.5V19l-4 2v-8.5z",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  link: "M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 018 0v4",
  check: "M5 12.5l4.5 4.5L19 7.5",
  archive: "M4 7h16v13H4zM3 3h18v4H3zM10 12h4",
  search: "M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5",
  sub: "M6 4v9a3 3 0 003 3h9M14 12l4 4-4 4",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.65 1.65 0 004.68 15a1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06A1.65 1.65 0 009 4.68a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06A1.65 1.65 0 0019.4 9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z",
  up: "M12 19V5M5 12l7-7 7 7",
  down: "M12 5v14M19 12l-7 7-7-7",
  doc: "M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6",
  diagram: "M3 4h7v5H3zM14 15h7v5h-7zM6.5 9v4.5a1.5 1.5 0 001.5 1.5h6",
  book: "M5 4.5A1.5 1.5 0 016.5 3H19v15H6.5A1.5 1.5 0 005 19.5zM5 19.5A1.5 1.5 0 006.5 21H19v-3",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01",
  video: "M3 6h13v12H3zM16 10l5-3v10l-5-3",
  clip: "M20 11.5l-8.2 8.2a5 5 0 01-7.1-7.1l8.5-8.5a3.3 3.3 0 014.7 4.7l-8.5 8.5a1.7 1.7 0 01-2.4-2.4l7.8-7.8",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  chevron: "M9 6l6 6-6 6",
  "collapse-all": "M7 4l5 5 5-5M7 20l5-5 5 5",
  "expand-all": "M7 9l5-5 5 5M7 15l5 5 5-5",
  folder: "M3 6.5A1.5 1.5 0 014.5 5H9l2 2h8.5A1.5 1.5 0 0121 8.5v9a1.5 1.5 0 01-1.5 1.5h-15A1.5 1.5 0 013 17.5z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  github: "M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 00-1.3-3.2 4.2 4.2 0 00-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 00-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 00-.1 3.2A4.6 4.6 0 004 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21",
  bot: "M8 9h8a3 3 0 013 3v4a3 3 0 01-3 3H8a3 3 0 01-3-3v-4a3 3 0 013-3zM12 5v4M9.5 13.5h.01M14.5 13.5h.01",
  key: "M7.5 20a4.5 4.5 0 110-9 4.5 4.5 0 010 9zM10.7 12.3L20 3M16 7l3 3M18 5l2 2",
  users: "M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 3.1a4 4 0 010 7.8M22 21a7 7 0 00-5-6.7",
  "sign-out": "M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9",
};

export function Icon({ name, size = 16 }: { name: keyof typeof ICONS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name] ?? ""} />
    </svg>
  );
}

export function PriorityFlag({ priority, showLabel }: { priority: Priority | null; showLabel?: boolean }) {
  if (!priority) return showLabel ? <span className="muted">None</span> : null;
  return (
    <span className="prio" style={{ color: PRIORITY_COLOR[priority] }} title={`Priority: ${priority}`}>
      <Icon name="flag" size={14} />
      {showLabel && <span>{priority[0]!.toUpperCase() + priority.slice(1)}</span>}
    </span>
  );
}

import { useState, type DragEvent } from "react";
import type { DocNode } from "../../api";
import type { NewDocKind } from "./DocsDialogs";
import { Icon } from "../../util";
import { planDrop, type DocMove, type DropZone } from "./tree-drop";

interface Props {
  tree: DocNode[];
  /** The open doc (its slug or id). */
  active: string | undefined;
  onOpen: (node: DocNode) => void;
  /** A new page or diagram under this one. */
  onNewChild: (node: DocNode, kind: NewDocKind) => void;
  /** Applies a drop's moves; the tree reloads afterwards. */
  onMove: (moves: DocMove[]) => void;
  /** Extra classes on the tree, e.g. `in-folder`; the top-level rows' left padding is the CSS variable `--doc-indent` (sidebar.css). */
  className?: string;
}

const kindIcon = (kind: string) => (kind === "file" ? "image" : kind === "diagram" ? "diagram" : "doc");

/** Which part of a row the pointer is over: its top quarter drops before it, its bottom quarter after, the middle inside. */
function zoneOf(e: DragEvent<HTMLElement>): DropZone {
  const r = e.currentTarget.getBoundingClientRect();
  const y = (e.clientY - r.top) / r.height;
  return y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
}

/** A collection's page tree in the sidebar: click to open, drag a page onto another to reorder or nest it. */
export function DocTree({ tree, active, onOpen, onNewChild, onMove, className = "" }: Props) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; zone: DropZone } | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const row = (node: DocNode, depth: number) => {
    const expanded = open[node.id] ?? true;
    const isActive = active === node.slug || active === node.id;
    const drop = over?.id === node.id ? `drop-${over.zone}` : "";
    return (
      <div key={node.id} role="treeitem" aria-expanded={node.children.length ? expanded : undefined} aria-selected={isActive}>
        <div
          className={`nav-item doc-row ${isActive ? "active" : ""} ${drop} ${dragged === node.id ? "dragging" : ""}`}
          style={{ paddingLeft: `calc(var(--doc-indent) + ${depth * 14}px)` }}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", node.uri);
            setDragged(node.id);
          }}
          onDragEnd={() => {
            setDragged(null);
            setOver(null);
          }}
          onDragOver={(e) => {
            if (!dragged || !planDrop(tree, dragged, node.id, zoneOf(e))) return;
            e.preventDefault();
            const zone = zoneOf(e);
            if (over?.id !== node.id || over.zone !== zone) setOver({ id: node.id, zone });
          }}
          onDragLeave={() => over?.id === node.id && setOver(null)}
          onDrop={(e) => {
            e.preventDefault();
            const moves = dragged ? planDrop(tree, dragged, node.id, zoneOf(e)) : null;
            setDragged(null);
            setOver(null);
            if (moves?.length) onMove(moves);
          }}
        >
          <button
            className={`icon-btn twisty ${node.children.length ? "" : "none"} ${expanded ? "open" : ""}`}
            aria-label={expanded ? "Collapse" : "Expand"}
            tabIndex={node.children.length ? 0 : -1}
            onClick={() => setOpen({ ...open, [node.id]: !expanded })}
          >
            <Icon name="chevron" size={12} />
          </button>
          <button className="space-link" onClick={() => onOpen(node)} title={node.uri}>
            <Icon name={kindIcon(node.kind)} size={14} />
            <span className="truncate">{node.title}</span>
          </button>
          <button className="icon-btn reveal" title="New diagram inside" aria-label={`New diagram inside ${node.title}`} onClick={() => onNewChild(node, "diagram")}>
            <Icon name="diagram" size={13} />
          </button>
          <button className="icon-btn reveal" title="New page inside" aria-label={`New page inside ${node.title}`} onClick={() => onNewChild(node, "markdown")}>
            <Icon name="plus" size={13} />
          </button>
        </div>
        {expanded && node.children.map((child) => row(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className={`doc-tree ${className}`} role="tree">
      {tree.length ? tree.map((n) => row(n, 0)) : <div className="muted small doc-tree-empty">No pages yet.</div>}
    </div>
  );
}

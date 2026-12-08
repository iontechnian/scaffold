// What diagram stories pass as the app: markdown as plain paragraphs, links titled from a small table,
// and a saver that applies ops in memory, so the editor works without a server.
import type { DiagramDocument } from "@scaffold/diagram-core";
import { applyOps } from "@scaffold/diagram-core/ops";
import type { DiagramEnv, DiagramSaver, LinkInfo } from "../env.js";
import type { Stored } from "../editor/editor-state.js";

const titles: Record<string, LinkInfo> = {
  "task://TASKER-40": { title: "HTTP routes for diagrams", exists: true, kind: "task" },
  "doc://arch/auth#node=api": { title: "Auth", exists: true, kind: "diagram" },
};

export const storyEnv: DiagramEnv = {
  renderMarkdown: (text) => <p>{text}</p>,
  links: {
    describe: async (uris) => Object.fromEntries(uris.map((u) => [u, titles[u] ?? { title: null, exists: null, kind: null }])),
    href: (uri) => (uri.startsWith("task://") || uri.startsWith("doc://") ? `#${uri}` : null),
    follow: () => false,
    search: async (query) =>
      Object.entries(titles)
        .filter(([, l]) => l.title?.toLowerCase().includes(query.toLowerCase()))
        .map(([uri, l]) => ({ uri, title: l.title ?? uri, kind: l.kind ?? "task" })),
  },
};

export function memorySaver(document: DiagramDocument): DiagramSaver {
  let stored: Stored = { document, version: 1 };
  return {
    async save(ops) {
      const res = applyOps(stored.document, ops);
      if (!res.ok) throw res.error;
      stored = { document: res.document, version: stored.version + 1 };
      return stored;
    },
    load: async () => stored,
    isConflict: () => false,
    describeError: (e) => String(e),
  };
}

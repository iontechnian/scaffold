// Mermaid block sources (DOCS-22), for the diagram, page and editor stories.

export const mermaidFlowchart = "flowchart LR\n  Agent -->|update_doc| Server\n  Server --> DB[(Postgres)]\n  Web -->|get_doc| Server";

export const mermaidSequence =
  "sequenceDiagram\n  participant A as Agent\n  participant S as Server\n  A->>S: claim_task\n  S-->>A: the task, leased\n  A->>S: update_task (review)";

/** Bad syntax: an arrow to nothing. */
export const mermaidBroken = "flowchart LR\n  A -->";

/** What an attacker might write: an HTML label with a handler, a script, a callback and a javascript: link. */
export const mermaidMalicious =
  'flowchart LR\n  A["<img src=x onerror=alert(1)>"] --> B["<script>alert(2)</script>"]\n  click A call alert(3)\n  click B "javascript:alert(4)"';

export const mermaidFence = (source: string) => `\`\`\`mermaid\n${source}\n\`\`\``;

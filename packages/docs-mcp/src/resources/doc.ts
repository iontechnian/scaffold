import { ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { DocNode } from "@scaffold/docs-core";
import { one, readJson } from "@scaffold/platform-mcp";
import type { McpContext } from "../context.js";

/** At most this many docs are listed; clients find the rest through list_docs or completion. */
const LISTED = 200;

/** doc://KEY/SLUG: a doc as attachable context, identical to get_doc. */
export function registerDocResource({ server, svc }: McpContext) {
  const docsOf = async (key: string) => {
    const flat: DocNode[] = [];
    const walk = (nodes: DocNode[]) => nodes.forEach((n) => (flat.push(n), walk(n.children)));
    walk((await svc.services.docs.listTree({ collection: key })).docs);
    return flat;
  };
  server.registerResource(
    "doc",
    new ResourceTemplate("doc://{collection}/{slug}", {
      list: async () => {
        const resources = [];
        for (const col of await svc.services.collections.listCollections()) {
          for (const d of await docsOf(col.key)) {
            if (resources.length >= LISTED) return { resources };
            resources.push({ uri: d.uri, name: `${col.key}/${d.slug} ${d.title}`, description: `${d.kind} in ${col.name}`, mimeType: "application/json" });
          }
        }
        return { resources };
      },
      complete: {
        collection: async (value) => (await svc.services.collections.listCollections()).map((c) => c.key).filter((k) => k.startsWith(value.trim().toLowerCase())),
        slug: async (value, context) => {
          const key = context?.arguments?.collection;
          if (!key) return [];
          return (await docsOf(key).catch(() => [])).map((d) => d.slug).filter((s) => s.startsWith(value.trim().toLowerCase())).slice(0, 50);
        },
      },
    }),
    {
      title: "Doc",
      description: "One doc from the knowledge base (a markdown page with its outline, and its content when short), by its readable link doc://KEY/SLUG; identical to get_doc without `section` or `full`. For a stable link (doc://KEY/doc_... or doc://doc_...), use get_doc.",
      mimeType: "application/json",
    },
    (uri, vars) => readJson(uri, () => svc.services.docs.getDoc(`doc://${decodeURIComponent(one(vars.collection))}/${decodeURIComponent(one(vars.slug))}`)),
  );
}

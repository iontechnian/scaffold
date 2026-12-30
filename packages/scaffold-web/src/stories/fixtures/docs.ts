// Story fixtures: Docs' collections, a collection's page tree, docs (a markdown page, a file, a diagram) and assets.
import type { DiagramDocument } from "@scaffold/diagram-web";
import type { AssetDTO, CollectionDTO, DocNode, DocPage, DocTreeDTO, OutlineEntry, RequestUploadsDTO } from "../../api";

const at = "2026-12-07T12:00:00.000Z";

export function collection(patch: Partial<CollectionDTO> & Pick<CollectionDTO, "key" | "name">): CollectionDTO {
  return { id: `col_${patch.key}`, description: null, uri: `doc://${patch.key}/`, space: "space://WEB", folder: null, created_by: "sam", created_at: at, updated_at: at, ...patch };
}

/** Three live collections: one at WEB's root, one in its Release 1 folder, one in no space. */
export const collections: CollectionDTO[] = [
  collection({ key: "arch", name: "Architecture", description: "How the site and the app fit together: services, data, auth." }),
  collection({ key: "runbooks", name: "Runbooks", description: "What to do when something breaks.", folder: "folder://WEB/Release 1" }),
  collection({ key: "notes", name: "Meeting notes", space: null }),
];

/** Archived collections, as `api.collections(true)` lists them beside the live ones. */
export const archivedCollectionList: CollectionDTO[] = [
  collection({ key: "old-site", name: "Old site", archived: true }),
  collection({ key: "beta", name: "Beta launch", folder: "folder://WEB/Release 1", archived: true }),
  collection({ key: "scratch", name: "Scratch", space: null, archived: true }),
];

export function docNode(patch: Partial<DocNode> & Pick<DocNode, "slug" | "title">, collectionKey = "arch"): DocNode {
  return { id: `doc_${patch.slug}`, uri: `doc://${collectionKey}/${patch.slug}`, kind: "markdown", position: 0, version: 1, child_count: patch.children?.length ?? 0, children: [], ...patch };
}

/** Architecture's pages: an overview with two pages under it, a diagram and a screenshot. */
export const docNodes: DocNode[] = [
  docNode({ slug: "overview", title: "Overview", children: [docNode({ slug: "auth", title: "Authentication" }), docNode({ slug: "storage", title: "Storage", position: 1 })] }),
  docNode({ slug: "system-overview", title: "System overview", kind: "diagram", position: 1 }),
  docNode({ slug: "sign-in-screenshot", title: "Sign-in screenshot", kind: "file", position: 2 }),
];

/** Architecture's pages with its archived one, as `api.docTree("arch", true)` lists them: Legacy API, archived, with a page under it. */
export const docNodesWithArchived: DocNode[] = [
  ...docNodes,
  docNode({ slug: "legacy-api", title: "Legacy API", position: 3, archived: true, version: 4, children: [docNode({ slug: "v1-endpoints", title: "v1 endpoints" })] }),
];

export function docTree(patch: Partial<DocTreeDTO> = {}): DocTreeDTO {
  const c = collections[0]!;
  return { collection: { key: c.key, name: c.name, description: "How the site and the app fit together.\n\nStart with **Overview**; the diagram shows the services.", uri: c.uri }, docs: docNodes, ...patch };
}

export const overviewContent = `Website is a React app talking to one Node server, which stores everything in Postgres.

## Services

- **Web app**: the signed-in app, served as static files.
- **HTTP API**: \`/api\`, token or session auth.

## Data

One database, one schema per environment. See task://WEB-2 for the sign-in work.

### Backups

Nightly, kept for 30 days.
`;

export const overviewOutline: OutlineEntry[] = [
  { slug: "services", title: "Services", level: 2, size: 120 },
  { slug: "data", title: "Data", level: 2, size: 110 },
  { slug: "backups", title: "Backups", level: 3, size: 40 },
];

/** A doc as `get_doc` returns it; a markdown page (Architecture's Overview) unless patched. */
export function docPage(patch: Partial<DocPage> = {}): DocPage {
  const slug = patch.slug ?? "overview";
  const key = patch.collection ?? "arch";
  return {
    id: `doc_${slug}`,
    collection: key,
    slug,
    uri: `doc://${key}/${slug}`,
    stable_uri: `doc://${key}/doc_${slug}`,
    kind: "markdown",
    viewer: "markdown",
    title: "Overview",
    parent: null,
    position: 0,
    version: 3,
    created_by: "sam",
    updated_by: "claude-code",
    created_at: at,
    updated_at: at,
    content: overviewContent,
    outline: overviewOutline,
    ...patch,
  };
}

/** A small placeholder image, inline so no request leaves the story. */
export const screenshotUrl = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#1e293b"/><rect x="220" y="90" width="200" height="180" rx="8" fill="#334155"/><text x="320" y="185" fill="#e2e8f0" font-family="sans-serif" font-size="20" text-anchor="middle">Sign in</text></svg>',
)}`;

export function asset(patch: Partial<AssetDTO> = {}): AssetDTO {
  return {
    id: "ast_1",
    uri: "asset://ast_1",
    media_type: "image/svg+xml",
    size_bytes: 48_213,
    sha256: "9f2c",
    filename: "sign-in.svg",
    title: "Sign-in screen",
    width: 640,
    height: 360,
    duration_ms: null,
    status: "ready",
    content_url: screenshotUrl,
    created_by: "claude-code",
    created_at: at,
    ...patch,
  };
}

/** A text file's content as a data URL, so TextPreview's fetch never leaves the browser. */
export const textUrl = (text: string, mediaType = "text/plain") => `data:${mediaType},${encodeURIComponent(text)}`;

/** A small placed diagram: web app, API and database, the API inside a server group. */
export function systemDiagram(): DiagramDocument {
  return {
    format: "scaffold-diagram",
    version: 1,
    nodes: [
      { id: "web", label: "Web app", kind: "ui", description: "The React app." },
      { id: "api", label: "HTTP API", kind: "service", group: "server", links: ["task://WEB-2"] },
      { id: "db", label: "Database", kind: "database" },
    ],
    edges: [
      { id: "web-api", from: "web", to: "api", label: "HTTP /api", kind: "calls" },
      { id: "api-db", from: "api", to: "db", kind: "writes" },
    ],
    groups: [{ id: "server", label: "Server" }],
    layout: {
      nodes: { web: { x: 100, y: 0 }, api: { x: 120, y: 160 }, db: { x: 100, y: 340 } },
      groups: { server: { x: 80, y: 120, w: 240, h: 120 } },
      edges: {},
    },
  };
}

/** Architecture's diagram doc, System overview. */
export function diagramPage(patch: Partial<DocPage> = {}): DocPage {
  return docPage({ slug: "system-overview", title: "System overview", kind: "diagram", viewer: "diagram", content: undefined, outline: undefined, document: systemDiagram(), ...patch });
}

/** Architecture's file doc, the sign-in screenshot. */
export function fileDocPage(patch: Partial<DocPage> = {}): DocPage {
  return docPage({ slug: "sign-in-screenshot", title: "Sign-in screenshot", kind: "file", viewer: "file", content: undefined, outline: undefined, asset: asset(), ...patch });
}

/** `api.requestUploads`' answer for one file: a ticket for asset ast_9. */
export function uploadTickets(filename: string, mediaType: string): RequestUploadsDTO {
  return { uploads: [{ uri: "asset://ast_9", filename, media_type: mediaType, upload_url: "/api/uploads/ast_9?t=story", command: "" }], expires_at: "2026-12-07T12:15:00.000Z", max_bytes: 50 * 1024 * 1024 };
}

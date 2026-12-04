// DIAG-3: placeNew positions what the layout lacks without moving anything (docs/suite/diagram.md §4, D17, D52).
import { describe, expect, it } from "vitest";
import { parseDiagram, PLACEMENT_GAP, placeNew, validateDiagram, type DiagramDocument } from "../src/index.js";
import { diagram, edge, expectClearOfOtherFrames, expectGroupsHoldMembers, expectNoOverlaps, groupBox, inside, node, nodeBox, overlap } from "./layout-helpers.js";

/** A person's layout: web above api above db, a server frame around api and db, arranged by hand. */
function arranged(): DiagramDocument {
  return diagram({
    nodes: [node("web"), node("api", "server"), node("db", "server")],
    edges: [edge("web", "api"), edge("api", "db")],
    groups: [{ id: "server", label: "Server" }],
    layout: {
      nodes: { web: { x: 300, y: 0, color: "#335" }, api: { x: 300, y: 200, w: 180, h: 70 }, db: { x: 300, y: 340 } },
      groups: { server: { x: 260, y: 140, w: 260, h: 300 } },
      edges: { "web-api": { points: [{ x: 360, y: 100 }], label_at: 0.4 } },
      viewport: { x: 10, y: 20, zoom: 1.5 },
    },
  });
}

function withAdded(doc: DiagramDocument, add: { nodes?: DiagramDocument["nodes"]; edges?: DiagramDocument["edges"]; groups?: DiagramDocument["groups"] }): DiagramDocument {
  return { ...doc, nodes: [...doc.nodes, ...(add.nodes ?? [])], edges: [...doc.edges, ...(add.edges ?? [])], groups: [...doc.groups, ...(add.groups ?? [])] };
}

describe("placeNew", () => {
  it("returns the document itself when everything has a position", async () => {
    const doc = arranged();
    expect(await placeNew(doc)).toBe(doc);
  });

  it("never moves, resizes or recolours what the person laid out, and keeps edges and the viewport", async () => {
    const doc = withAdded(arranged(), { nodes: [node("cache", "server"), node("queue"), node("worker")], edges: [edge("api", "cache"), edge("api", "queue"), edge("queue", "worker"), edge("worker", "db")] });
    const before = structuredClone(doc);
    const out = await placeNew(doc);
    expect(doc).toEqual(before); // the input is untouched
    for (const [id, at] of Object.entries(before.layout.nodes)) expect(out.layout.nodes[id]).toEqual(at);
    expect(out.layout.edges).toEqual(before.layout.edges);
    expect(out.layout.viewport).toEqual(before.layout.viewport);
    expect(out.nodes).toEqual(before.nodes);
    expect(out.edges).toEqual(before.edges);
  });

  it("puts new nodes clear of existing ones and of each other", async () => {
    const doc = withAdded(arranged(), {
      nodes: [node("cache"), node("queue"), node("worker"), node("mailer"), node("lonely")],
      edges: [edge("api", "cache"), edge("api", "queue"), edge("queue", "worker"), edge("worker", "mailer")],
    });
    const out = await placeNew(doc);
    expectNoOverlaps(out, PLACEMENT_GAP - 1);
    // Not in a frame they don't belong to.
    for (const id of ["cache", "queue", "worker", "mailer", "lonely"]) expect(overlap(nodeBox(out, id), groupBox(out, "server"))).toBe(false);
  });

  it("places a new node near what it's connected to, following the arrow downwards", async () => {
    const doc = withAdded(arranged(), { nodes: [node("browser")], edges: [edge("browser", "web")] });
    const out = await placeNew(doc);
    const web = nodeBox(out, "web");
    const browser = nodeBox(out, "browser");
    expect(browser.y + browser.h).toBeLessThanOrEqual(web.y);
    expect(Math.hypot(browser.x - web.x, browser.y - web.y)).toBeLessThan(300);
  });

  it("puts a new member of an existing group in its frame, growing the frame (never shrinking it)", async () => {
    const doc = withAdded(arranged(), { nodes: [node("cache", "server")], edges: [edge("api", "cache")] });
    const out = await placeNew(doc);
    const frame = groupBox(out, "server");
    expect(inside(doc.layout.groups.server!, frame)).toBe(true);
    expectGroupsHoldMembers(out);
    expectNoOverlaps(out, PLACEMENT_GAP - 1);
  });

  it("keeps earlier-placed outsiders out of a frame that grows later", async () => {
    // queue (outside the group) is placed before cache (inside it), right where the frame then grows.
    const doc = withAdded(arranged(), {
      nodes: [node("queue"), node("worker"), node("cache", "server"), node("cache2", "server"), node("cache3", "server")],
      edges: [edge("db", "queue"), edge("queue", "worker"), edge("db", "cache"), edge("cache", "cache2"), edge("cache2", "cache3")],
    });
    const out = await placeNew(doc);
    expectGroupsHoldMembers(out);
    expectClearOfOtherFrames(out);
    expectNoOverlaps(out, PLACEMENT_GAP - 1);
  });

  it("places a new group with new members as one frame sized to fit them, clear of the layout", async () => {
    const doc = withAdded(arranged(), {
      groups: [{ id: "jobs", label: "Jobs" }, { id: "inner", label: "Inner", parent: "jobs" }],
      nodes: [node("queue", "jobs"), node("worker", "inner"), node("cron", "inner")],
      edges: [edge("api", "queue"), edge("queue", "worker"), edge("cron", "worker")],
    });
    const out = await placeNew(doc);
    expectGroupsHoldMembers(out);
    expectClearOfOtherFrames(out);
    expectNoOverlaps(out, PLACEMENT_GAP - 1);
    const jobs = groupBox(out, "jobs");
    expect(overlap(jobs, groupBox(out, "server"))).toBe(false);
    expect(overlap(jobs, nodeBox(out, "web"))).toBe(false);
  });

  it("places a new group inside an existing one, growing the outer frame", async () => {
    const doc = withAdded(arranged(), { groups: [{ id: "caching", label: "Caching", parent: "server" }], nodes: [node("cache", "caching"), node("warmer", "caching")], edges: [edge("api", "cache"), edge("warmer", "cache")] });
    const out = await placeNew(doc);
    expectGroupsHoldMembers(out);
    expectClearOfOtherFrames(out);
    expectNoOverlaps(out, PLACEMENT_GAP - 1);
    for (const id of ["web", "api", "db"]) expect(out.layout.nodes[id]).toEqual(doc.layout.nodes[id]);
  });

  it("keeps its promises on a busier diagram", async () => {
    // A hand-made 4x5 grid in two groups, then twelve new nodes wired to it and to each other.
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const old = Array.from({ length: 20 }, (_, i) => node(`n${i}`, i < 5 ? "left" : i < 10 ? "right" : undefined));
    const fresh = Array.from({ length: 12 }, (_, i) => node(`new${i}`, i % 4 === 0 ? "left" : undefined));
    const all = [...old, ...fresh];
    const edges = Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, from: all[next(all.length)]!.id, to: all[next(all.length)]!.id }));
    const nodes = Object.fromEntries(old.map((n, i) => [n.id, { x: (i % 5) * 200, y: Math.floor(i / 5) * 150 }]));
    const doc = diagram({
      nodes: all,
      edges,
      groups: [{ id: "left", label: "Left" }, { id: "right", label: "Right" }],
      layout: { nodes, groups: { left: { x: -30, y: -50, w: 1000, h: 130 }, right: { x: -30, y: 100, w: 1000, h: 130 } } },
    });
    const out = await placeNew(doc);
    for (const [id, at] of Object.entries(nodes)) expect(out.layout.nodes[id]).toEqual(at);
    expectNoOverlaps(out, PLACEMENT_GAP - 1);
    expectGroupsHoldMembers(out);
    expectClearOfOtherFrames(out);
  });

  it("frames a new group around an existing member inside an existing group, growing the outer frame to hold it", async () => {
    // caching is new, inside server, and takes db (laid out) with no new nodes; server must hold caching's padded frame.
    // server's frame is drawn by hand 10 around its members, tighter than the padding caching gets.
    const doc = withAdded(arranged(), { groups: [{ id: "caching", label: "Caching", parent: "server" }] });
    doc.nodes[2] = { ...doc.nodes[2]!, group: "caching" };
    doc.layout.groups.server = { x: 290, y: 190, w: 200, h: 216 };
    const out = await placeNew(doc);
    for (const id of ["web", "api", "db"]) expect(out.layout.nodes[id]).toEqual(doc.layout.nodes[id]);
    expectGroupsHoldMembers(out);
    expect(inside(doc.layout.groups.server!, groupBox(out, "server"))).toBe(true);
  });

  it("grows a boxed-in group's frame over as little as it can, not down past everything", async () => {
    // box holds a, padded tightly; eight nodes surround it 20 clear of its frame, and a far row lies below.
    const ring = { n: [0, -136], s: [0, 96], w: [-160, 0], e: [160, 0], nw: [-160, -136], ne: [160, -136], sw: [-160, 96], se: [160, 96] } as const;
    const far = Array.from({ length: 4 }, (_, i) => [`far${i}`, [i * 200 - 300, 700]] as const);
    const placedAt = Object.fromEntries([["a", { x: 0, y: 0 }], ...[...Object.entries(ring), ...far].map(([id, [x, y]]) => [id, { x, y }])]);
    const doc = diagram({
      nodes: [node("a", "box"), ...Object.keys(ring).map((id) => node(id)), ...far.map(([id]) => node(id)), node("b", "box")],
      groups: [{ id: "box", label: "Box" }],
      edges: [edge("a", "b")],
      layout: { nodes: placedAt, groups: { box: { x: -20, y: -40, w: 160, h: 116 } } },
    });
    const out = await placeNew(doc);
    for (const [id, at] of Object.entries(placedAt)) expect(out.layout.nodes[id]).toEqual(at);
    expectNoOverlaps(out, PLACEMENT_GAP - 1);
    expectGroupsHoldMembers(out);
    const frame = groupBox(out, "box");
    const covered = doc.nodes.filter((n) => n.group !== "box" && overlap(frame, nodeBox(out, n.id)));
    expect(covered.length, `covers ${covered.map((n) => n.id).join(", ")}`).toBeLessThanOrEqual(1);
    for (const [id] of far) expect(overlap(frame, nodeBox(out, id))).toBe(false);
  });

  it("keeps a nested group's outer frame clear of outsiders, counting both groups' padding", async () => {
    // inner sits in outer; a new member of inner goes beside a, and outer must grow by inner's padding and its own.
    const doc = diagram({
      nodes: [node("a", "inner"), node("o"), node("p"), node("q"), node("b", "inner")],
      groups: [{ id: "outer", label: "Outer" }, { id: "inner", label: "Inner", parent: "outer" }],
      edges: [edge("a", "b")],
      layout: {
        nodes: { a: { x: 0, y: 0 }, o: { x: 260, y: 0 }, p: { x: 0, y: 220 }, q: { x: -220, y: 0 } },
        groups: { inner: { x: -20, y: -40, w: 160, h: 116 }, outer: { x: -40, y: -80, w: 200, h: 176 } },
      },
    });
    const out = await placeNew(doc);
    expectNoOverlaps(out, PLACEMENT_GAP - 1);
    expectGroupsHoldMembers(out);
    expectClearOfOtherFrames(out);
    for (const id of ["o", "p", "q"]) expect(overlap(groupBox(out, "outer"), nodeBox(out, id), PLACEMENT_GAP - 1), `outer clear of ${id}`).toBe(false);
  });

  it("returns a document that shares nothing with the input", async () => {
    const doc = withAdded(arranged(), { nodes: [node("queue")], edges: [edge("api", "queue")] });
    const before = structuredClone(doc);
    const out = await placeNew(doc);
    out.layout.viewport!.zoom = 3;
    out.layout.edges["web-api"]!.label_at = 0.9;
    out.layout.nodes.web!.color = "#000";
    out.layout.groups.server!.w = 1;
    out.nodes[0]!.label = "changed";
    out.edges[0]!.label = "changed";
    out.groups[0]!.label = "changed";
    expect(doc).toEqual(before);
  });

  it("places dozens of new nodes among a few hundred in reasonable time", async () => {
    // 300 laid-out nodes on a 12-wide grid. Columns 1 to 10 of the first 24 rows are six groups of four
    // rows, with frames fitted around them; the outer columns and the last row are outsiders, so each
    // frame is boxed in on every side and no new member fits without growing over something. Then 60
    // new nodes, a third of them in those groups, wired at random to each other and the rest.
    let seed = 11;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const groups = Array.from({ length: 6 }, (_, i) => ({ id: `g${i}`, label: `G${i}` }));
    const groupOf = (i: number) => (i % 12 === 0 || i % 12 === 11 || i >= 288 ? undefined : `g${Math.floor(i / 48)}`);
    const old = Array.from({ length: 300 }, (_, i) => node(`n${i}`, groupOf(i)));
    const fresh = Array.from({ length: 60 }, (_, i) => node(`new${i}`, i % 3 === 0 ? `g${i % 6}` : undefined));
    const all = [...old, ...fresh];
    const edges = Array.from({ length: 200 }, (_, i) => ({ id: `e${i}`, from: all[next(all.length)]!.id, to: all[next(all.length)]!.id }));
    const nodes = Object.fromEntries(old.map((n, i) => [n.id, { x: (i % 12) * 200, y: Math.floor(i / 12) * 150 }]));
    const frames = Object.fromEntries(groups.map((g, k) => [g.id, { x: 180, y: k * 600 - 40, w: 1960, h: 566 }]));
    const doc = diagram({ nodes: all, edges, groups, layout: { nodes, groups: frames } });
    const started = performance.now();
    const out = await placeNew(doc);
    const ms = performance.now() - started;
    expect(ms, `took ${Math.round(ms)} ms`).toBeLessThan(15_000); // about 2 s here, ELK included (about 7 s before the growth check was prepared once per unit)
    for (const [id, at] of Object.entries(nodes)) expect(out.layout.nodes[id]).toEqual(at);
    expectNoOverlaps(out, PLACEMENT_GAP - 1);
    expectGroupsHoldMembers(out);
  }, 60_000);

  it("frames a new group around members that already have positions, without moving them", async () => {
    const doc = withAdded(arranged(), { groups: [{ id: "edge", label: "Edge" }] });
    doc.nodes[0] = { ...doc.nodes[0]!, group: "edge" };
    const out = await placeNew(doc);
    expect(out.layout.nodes.web).toEqual(doc.layout.nodes.web);
    expectGroupsHoldMembers(out);
  });

  it("gives an empty new group a frame clear of everything", async () => {
    const out = await placeNew(withAdded(arranged(), { groups: [{ id: "later", label: "Later" }] }));
    const later = groupBox(out, "later");
    expect(later.w).toBeGreaterThan(0);
    expect(overlap(later, groupBox(out, "server"))).toBe(false);
    expect(overlap(later, nodeBox(out, "web"))).toBe(false);
  });

  it("lays out a diagram with no positions at all readably: no overlaps, groups hold members, arrows point down", async () => {
    const doc = diagram({
      nodes: [node("web", "client"), node("mobile", "client"), node("api", "server"), node("auth", "server"), node("db"), node("blobs")],
      groups: [{ id: "client", label: "Clients" }, { id: "server", label: "Server" }],
      edges: [edge("web", "api"), edge("mobile", "api"), edge("api", "auth"), edge("api", "db"), edge("api", "blobs")],
    });
    const out = await placeNew(doc);
    expectNoOverlaps(out, 10);
    expectGroupsHoldMembers(out);
    expectClearOfOtherFrames(out);
    expect(overlap(groupBox(out, "client"), groupBox(out, "server"))).toBe(false);
    for (const e of doc.edges) if (e.from !== e.to) expect(nodeBox(out, e.from).y, `${e.id} points down`).toBeLessThan(nodeBox(out, e.to).y);
  });

  it("returns a valid document that parses back the same, and is deterministic", async () => {
    const doc = withAdded(arranged(), { nodes: [node("cache", "server"), node("queue")], edges: [edge("api", "cache"), edge("api", "queue")], groups: [{ id: "later", label: "Later" }] });
    const out = await placeNew(doc);
    expect(() => validateDiagram(out)).not.toThrow();
    expect(parseDiagram(JSON.stringify(out))).toEqual(out);
    expect(await placeNew(doc)).toEqual(out);
  });
});

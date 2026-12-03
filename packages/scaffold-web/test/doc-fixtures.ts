import type { DocPage } from "../src/api";

/** A markdown page as the API returns it, with what the editor tests need. */
export const page = (patch: Partial<DocPage> = {}): DocPage =>
  ({ id: "doc_1", collection: "arch", slug: "intro", uri: "doc://arch/intro", title: "Intro", version: 1, content: "Hello", ...patch }) as DocPage;

/**
 * Docs' section of the server instructions, read after the platform preamble and Tasker's section.
 * One document, edited as a whole; it grows as Docs gains files and attachments.
 */
export const DOCS_INSTRUCTIONS = `Docs is the project's knowledge base, shared with the humans in the web UI. It is organised into collections (key like "arch"), each with a description saying what belongs in it; list_docs lists them, and create_collection adds one when no existing collection fits. A collection may belong to a Tasker space.

Each collection holds a tree of markdown pages. list_docs with a collection shows its tree (titles, slugs, no content); get_doc reads a page; create_doc adds one, nested under a parent if it belongs there; update_doc edits, moves, reorders or archives one. Pages are linked as doc://KEY/SLUG (e.g. doc://arch/system-overview), and the same link reads the page as an MCP resource. A slug comes from the title and stays when the title changes. Pages have no version history: pass get_doc's version as expected_version when you edit, prefer append for adding to a page, and re-read and merge on CONFLICT rather than overwriting. get_activity with subject "doc://KEY/" shows a collection's history and its pages'; with a page's link, that page's.`;

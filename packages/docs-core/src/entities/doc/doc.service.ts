import { type ActivityLogger, type ActorScope, asPlatformDb, type Clock, describeChanges, type IdGenerator, invalid, isUniqueViolation, type LinkRegistry, notFound, requireAdmin, ScaffoldError } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { toAssetDto } from "../asset/asset-view.js";
import type { AssetRepository } from "../asset/asset.repository.js";
import { collectionUri } from "../collection/collection-key.js";
import type { CollectionRepository } from "../collection/collection.repository.js";
import type { CollectionsTable } from "../collection/collection.table.js";
import type { DocKind, DocKindRegistry, DocView } from "./doc-kind.js";
import { sectionSlugOf } from "../markdown/sections.js";
import { DOC_LINK_FORMS } from "./doc-link.js";
import { blockFragment } from "./markdown.kind.js";
import { buildTree, checkMove, descendantsOf, lastPosition } from "./doc-tree.js";
import { docStableUri, docUri } from "./doc-uri.js";
import type { DeleteDocResultDTO, DeletedDocDTO, DocDTO, DocTreeDTO, OwnedDocCreatedDTO } from "./doc.dto.js";
import type { DocRepository, DocWithCollection } from "./doc.repository.js";
import type { CreateDocInput, CreateOwnedDocInput, DeleteDocInput, ListDocTreeInput, UpdateDocInput } from "./doc.shapes.js";
import { embedsDoc } from "../block/embed-targets.js";
import type { TaskListAccess } from "../block/task-list.port.js";
import type { DocsTable } from "./doc.table.js";
import { DOC_SLUG, MAX_SLUG, slugify, uniqueSlug } from "./slug.js";

/** The unique index on a doc's slug in its collection (`docs/0002_docs`). */
const DOC_SLUG_INDEX = "docs_collection_slug_idx";

/**
 * Docs in a collection's tree (docs/suite/docs.md §2, §5): create, read, edit, move, reorder and
 * archive, and delete for good once archived. No version history (decisions.md D10): content is overwritten in place, guarded by
 * `expected_version`, and the activity entry records that it changed and its new length, never the
 * text. Every mutation is logged under the doc's stable link (`doc://arch/doc_...`), inside the
 * collection's prefix, so `get_activity` with `doc://arch/` covers the collection and its docs.
 */
export class DocService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly collections: CollectionRepository,
    private readonly docs: DocRepository,
    private readonly kinds: DocKindRegistry,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly assets: AssetRepository,
    private readonly links: LinkRegistry,
    /** Tasker's task lists bound to the caller, which tasks blocks are checked and read with; absent when Tasker isn't loaded. */
    private readonly taskList?: TaskListAccess,
  ) {}

  /** A collection's docs as a tree: titles, slugs, kinds and child counts, no content. */
  async listTree(input: ListDocTreeInput): Promise<DocTreeDTO> {
    const col = await this.collections.resolve(this.db, input.collection);
    const rows = await this.docs.tree(this.db, col.id);
    return {
      collection: { key: col.key, name: col.name, description: col.description, uri: collectionUri(col.key) },
      docs: buildTree(col.key, rows, !!input.include_archived),
    };
  }

  /**
   * One doc. A markdown page comes as its outline plus its content when short; `view.section` reads
   * one section (a link's `#heading` does the same), `view.full` all of it (decisions.md D11). With
   * `collection` (a key or id), `ref` may be a bare slug in it, and a doc in another collection is
   * NOT_FOUND.
   */
  async getDoc(ref: string, collection?: string, view: DocView = {}): Promise<DocDTO> {
    const hash = ref.indexOf("#");
    const fragment = hash < 0 ? null : ref.slice(hash + 1);
    if (fragment !== null && fragment.trim() === "") throw invalid(`"${ref}" is not a doc link.`, DOC_LINK_FORMS);
    const { doc, collection: col } = await this.resolve(this.db, hash < 0 ? ref : ref.slice(0, hash), collection);
    const kind = this.kinds.of(doc);
    // A fragment names a section only in a kind that has sections; on others (a diagram's
    // `#node=...`) it points inside the doc, which is read whole.
    if (fragment !== null && kind.replaceSection) {
      if (view.section !== undefined && sectionSlugOf(view.section) !== sectionSlugOf(fragment)) {
        throw invalid(`"${ref}" names section "${fragment}", but \`section\` is "${view.section}".`, "Name the section once: in the link's #fragment or in `section`.");
      }
      const block = blockFragment(fragment);
      if (block !== null) {
        if (view.section !== undefined) throw invalid(`"${ref}" names block "${block}", which can't go with \`section\`.`, "Pass either the link's #block=<id> or `section`, not both.");
        view = { ...view, block };
      } else view = { ...view, section: fragment };
    }
    if ((view.section !== undefined || view.block !== undefined) && view.full) throw invalid("Pass either `section` or `full`, not both.", "Use `section` for one section, or `full: true` for the whole page.");
    if (view.section !== undefined) this.sectioned(kind);
    return this.toDto(this.db, col, doc, view);
  }

  async createDoc(input: CreateDocInput): Promise<DocDTO> {
    const kind = this.kinds.get(input.kind ?? (input.asset !== undefined ? "file" : "markdown"));
    if (kind.creatable !== true) throw invalid(`Docs of kind "${kind.name}" can't be created with create_doc.`, kind.creatable.hint);
    const title = this.title(input.title);
    const content = kind.content(input.content);
    // The slug is checked free, then inserted; a concurrent create can pick the same one and hit
    // the unique index (PLAT-13). A slug derived from the title is chosen again once (giving
    // `overview-2`); a slug given explicitly, or a second clash, is a CONFLICT.
    const create = () => this.insertDoc(input, kind, title, content);
    if (input.slug === undefined) {
      try {
        return await create();
      } catch (error) {
        if (!isUniqueViolation(error, DOC_SLUG_INDEX)) throw error;
      }
    }
    try {
      return await create();
    } catch (error) {
      if (!isUniqueViolation(error, DOC_SLUG_INDEX)) throw error;
      const slug = input.slug?.trim().toLowerCase();
      throw new ScaffoldError(
        "CONFLICT",
        slug !== undefined ? `Slug "${slug}" was just taken in ${input.collection} by another create.` : `Another create in ${input.collection} took the slug for "${title}" at the same time, twice.`,
        slug !== undefined ? "Pick another slug, or omit `slug` to have one made from the title." : "Call create_doc again; it picks the next free slug.",
      );
    }
  }

  /** One attempt at `createDoc`, in its own transaction. */
  private async insertDoc(input: CreateDocInput, kind: DocKind, title: string, content: string | null): Promise<DocDTO> {
    const written = await this.db.transaction().execute(async (trx) => {
      const col = await this.collections.resolve(trx, input.collection);
      if (col.archived_at) throw invalid(`Collection ${col.key} is archived.`, "Unarchive it first (in the web UI), or create the page in another collection.");
      let parentId: string | null = null;
      if (input.parent !== undefined) {
        // Before the parent is read, so a delete of its subtree either waits for this create or has
        // already committed (the parent is then NOT_FOUND), never a foreign-key error (D99 (4)).
        await this.collections.lock(trx, col.id, "share");
        const parent = await this.docs.resolve(trx, input.parent, col);
        if (parent.collection.id !== col.id) throw invalid(`The parent "${input.parent}" is in collection ${parent.collection.key}, not ${col.key}.`, "Pick a parent in the same collection, or omit `parent` for the top level.");
        await this.checkLiveParent(trx, parent.doc, col.key);
        parentId = parent.doc.id;
      }
      const assetId = await this.wrappedAsset(trx, kind, input.asset);
      const stored = await this.storeLinks(trx, kind, content);
      await this.validateContent(trx, kind, stored, null);
      const slug = input.slug !== undefined ? await this.freeSlug(trx, col, input.slug) : uniqueSlug(slugify(title), await this.docs.slugsLike(trx, col.id, slugify(title)));
      const ts = this.clock.now();
      const row: DocsTable = {
        id: this.ids.newId("doc"),
        collection_id: col.id,
        parent_id: parentId,
        position: input.position ?? (await lastPosition(trx, col.id, parentId)),
        slug,
        kind: kind.name,
        title,
        content: stored,
        asset_id: assetId,
        version: 1,
        created_by: this.scope.actor.id,
        updated_by: this.scope.actor.id,
        created_at: ts,
        updated_at: ts,
        archived_at: null,
        owner_id: null,
      };
      await trx.insertInto("docs").values(row).execute();
      await this.activity.log(trx, {
        subject: docStableUri(col.key, row.id),
        action: "doc_created",
        summary: `${this.scope.who} created doc ${col.key}/${slug} (${title})`,
      });
      return { col, row };
    });
    return this.reply(written);
  }

  /** Title, slug, parent, position, content (replace or append) and archive, with an optional version check. */
  async updateDoc(input: UpdateDocInput, collection?: string): Promise<DocDTO> {
    const edits = [input.content, input.append, input.section].filter((v) => v !== undefined).length;
    if (edits > 1) {
      throw invalid("Pass one of `content` (replace), `append` or `section` (replace one section).", "Use `content` to replace the whole page, `append` to add to its end, or `section` with `section_content` to replace one section.");
    }
    if ((input.section === undefined) !== (input.section_content === undefined)) {
      throw invalid("`section` and `section_content` go together.", "Pass the section's heading slug as `section` and its new markdown, heading included, as `section_content`.");
    }
    const written = await this.db.transaction().execute(async (trx) => {
      const { doc, collection: col } = await this.resolve(trx, input.doc, collection);
      const shown = `${col.key}/${doc.slug}`;
      if (input.expected_version !== undefined && input.expected_version !== doc.version) throw this.conflict(shown, doc.version, input.expected_version);
      const patch: Partial<DocsTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      // A doc its page owns goes with the page (docs.md §10.4): it is archived and moved only by
      // archiving or moving the page, unless this write detaches it (`owner: null`).
      if (doc.owner_id !== null) {
        if (input.owner === null) {
          patch.owner_id = null;
          changes.owner = [await this.pageUri(trx, doc.owner_id, col.key), null];
        } else if (input.archived === true || input.parent !== undefined || input.position !== undefined) {
          throw await this.ownedRefusal(trx, doc, col.key, input.archived === true ? "archived on its own" : "moved");
        }
      }
      if (input.title !== undefined) {
        const title = this.title(input.title);
        if (title !== doc.title) [patch.title, changes.title] = [title, [doc.title, title]];
      }
      if (input.slug !== undefined && input.slug.trim().toLowerCase() !== doc.slug) {
        const slug = await this.freeSlug(trx, col, input.slug);
        [patch.slug, changes.slug] = [slug, [doc.slug, slug]];
      }
      if (input.parent !== undefined) {
        // As in insertDoc: a move under a parent locks the collection before reading the parent.
        if (input.parent !== null) await this.collections.lock(trx, col.id, "share");
        const parent = input.parent === null ? null : (await this.docs.resolve(trx, input.parent, col)).doc;
        if ((parent?.id ?? null) !== doc.parent_id) {
          if (parent) {
            await checkMove(trx, doc, parent);
            await this.checkLiveParent(trx, parent, col.key);
          }
          const was = doc.parent_id === null ? null : await trx.selectFrom("docs").select("slug").where("id", "=", doc.parent_id).executeTakeFirst();
          patch.parent_id = parent?.id ?? null;
          changes.parent = [was ? docUri(col.key, was.slug) : null, parent ? docUri(col.key, parent.slug) : null];
          if (input.position === undefined) patch.position = await lastPosition(trx, col.id, patch.parent_id);
        }
      }
      if (input.position !== undefined && input.position !== doc.position) patch.position = input.position;
      if (patch.position !== undefined && patch.position !== doc.position) changes.position = [doc.position, patch.position];
      if (input.content !== undefined || input.append !== undefined || input.section !== undefined) {
        const kind = this.kinds.of(doc);
        let next: string | null;
        if (input.section !== undefined) {
          next = kind.content(this.sectioned(kind)(doc.content ?? "", input.section, input.section_content!));
        } else if (input.append !== undefined) {
          if (!kind.appendable) throw invalid(`Docs of kind "${kind.name}" can't be appended to.`, "Replace the content with `content` instead.");
          const current = (doc.content ?? "").replace(/\s+$/, "");
          next = kind.content(current ? `${current}\n\n${input.append}` : input.append);
        } else {
          next = kind.content(input.content);
        }
        next = await this.storeLinks(trx, kind, next);
        if (next !== doc.content) await this.validateContent(trx, kind, next, doc.content);
        if (next !== doc.content) [patch.content, changes.content_length] = [next, [doc.content?.length ?? 0, next?.length ?? 0]];
      }
      if (input.archived !== undefined && input.archived !== (doc.archived_at !== null)) {
        patch.archived_at = input.archived ? this.clock.now() : null;
        changes.archived = [doc.archived_at !== null, input.archived];
      }
      if (!Object.keys(changes).length) return { col, row: doc };
      const row: DocsTable = { ...doc, ...patch, version: doc.version + 1, updated_by: this.scope.actor.id, updated_at: this.clock.now() };
      // Guarded by the version read above, so a concurrent write in between (two appends, or two
      // edits with the same expected_version on Postgres) fails instead of being silently lost.
      const updated = await trx
        .updateTable("docs")
        .set({ ...patch, version: row.version, updated_by: row.updated_by, updated_at: row.updated_at })
        .where("id", "=", doc.id)
        .where("version", "=", doc.version)
        .executeTakeFirst();
      if (Number(updated.numUpdatedRows) !== 1) throw this.conflict(shown, doc.version);
      // Archiving alone is its own action; with anything else it is an update whose changes include `archived`.
      const archivedOnly = changes.archived !== undefined && Object.keys(changes).length === 1;
      const what = archivedOnly ? `${input.archived ? "archived" : "unarchived"} doc ${col.key}/${row.slug}` : `updated doc ${col.key}/${row.slug}: ${describeChanges(changes)}`;
      await this.activity.log(trx, {
        subject: docStableUri(col.key, doc.id),
        action: archivedOnly ? (input.archived ? "doc_archived" : "doc_unarchived") : "doc_updated",
        summary: `${this.scope.who} ${what}`,
        changes,
      });
      return { col, row };
    });
    return this.reply(written);
  }

  /**
   * Deletes an archived doc for good, with its whole subtree, in one transaction (admin only,
   * decisions.md D99). A file doc's asset stays (it may be used elsewhere; blob GC is a later admin
   * command, docs.md §3). Attachments and embeds that store a deleted doc's link stay and read as
   * missing; its slug is free again. Logs `doc_deleted` under each deleted doc's stable link.
   *
   * A diagram its page owns (docs.md §10.4) is the exception: it goes with its page, and alone only
   * once the page no longer embeds it, by anyone who may edit the page, without being archived first.
   */
  async delete(input: DeleteDocInput, collection?: string): Promise<DeleteDocResultDTO> {
    return this.db.transaction().execute(async (trx) => {
      const found = await this.resolve(trx, input.doc, collection);
      if (found.doc.owner_id === null) requireAdmin(this.scope, "Deleting a doc");
      // The collection is locked before anything is checked or the tree is read, so no create or move
      // under the subtree can slip in before the DELETE (they lock it too, before reading their parent;
      // D99 (4)), and the doc is read again, current, under the lock.
      await this.collections.lock(trx, found.collection.id, "update");
      const { doc, collection: col } = await this.docs.resolve(trx, found.doc.id, found.collection);
      const shown = `${col.key}/${doc.slug}`;
      if (input.expected_version !== undefined && input.expected_version !== doc.version) throw this.conflict(shown, doc.version, input.expected_version);
      const view = (row: DocsTable): DeletedDocDTO => ({ id: row.id, uri: docUri(col.key, row.slug), stable_uri: docStableUri(col.key, row.id), kind: row.kind, title: row.title });
      if (doc.owner_id !== null) return { deleted: view(await this.deleteOwned(trx, doc, col)), descendants: [] };
      // Detached since it was first read: a standalone doc again, under D99's rules.
      if (found.doc.owner_id !== null) requireAdmin(this.scope, "Deleting a doc");
      if (!doc.archived_at) {
        throw invalid(`Doc ${shown} isn't archived; only an archived doc can be deleted.`, `Archive it first with update_doc (doc: "${docUri(col.key, doc.slug)}", archived: true), then delete it.`);
      }
      const descendants = descendantsOf(await this.docs.tree(trx, col.id), doc.id);
      const ids = [doc.id, ...descendants.map((d) => d.id)];
      // Logged while the rows still exist (the logger checks a subject exists or has history); the
      // DELETE below rolls these back with everything else if it misses.
      const n = descendants.length;
      await this.activity.log(trx, {
        subject: docStableUri(col.key, doc.id),
        action: "doc_deleted",
        summary: `${this.scope.who} deleted doc ${shown} (${doc.title})${n ? ` and its ${n} descendant${n === 1 ? "" : "s"}` : ""}`,
      });
      for (const d of descendants) {
        await this.activity.log(trx, {
          subject: docStableUri(col.key, d.id),
          action: "doc_deleted",
          summary: `${this.scope.who} deleted doc ${col.key}/${d.slug} (${d.title}) with ${shown}`,
        });
      }
      // One statement, so the parent_id foreign key is checked once every row of the subtree is gone;
      // the root is guarded by the version read above, like updateDoc, and a miss rolls it all back.
      const removed = await trx
        .deleteFrom("docs")
        .where((eb) => eb.or([eb.and([eb("id", "=", doc.id), eb("version", "=", doc.version)]), ...(descendants.length ? [eb("id", "in", ids.slice(1))] : [])]))
        .executeTakeFirst();
      if (Number(removed.numDeletedRows) !== ids.length) throw this.conflict(shown, doc.version);
      return { deleted: view(doc), descendants: descendants.map(view) };
    });
  }

  /**
   * Deletes a doc its page owns, alone (docs.md §10.4): only once the page's text no longer embeds
   * it (the page's row is locked while that is checked, so an edit putting the embed back waits).
   * It has no children (an owned doc can't be a parent) and no `archived_at` of its own.
   */
  private async deleteOwned(trx: Db, doc: DocsTable, col: CollectionsTable): Promise<DocsTable> {
    const shown = `${col.key}/${doc.slug}`;
    const page = await trx.selectFrom("docs").selectAll().where("id", "=", doc.owner_id!).forUpdate().executeTakeFirstOrThrow();
    const pageUri = docUri(col.key, page.slug);
    if (embedsDoc(page.content ?? "", doc, col.key)) {
      throw invalid(`${shown} belongs to page ${pageUri}, which still embeds it.`, `Remove its embed from ${pageUri} first (update_doc), or delete the page.`);
    }
    await this.activity.log(trx, {
      subject: docStableUri(col.key, doc.id),
      action: "doc_deleted",
      summary: `${this.scope.who} deleted doc ${shown} (${doc.title}) from page ${col.key}/${page.slug}`,
    });
    const removed = await trx.deleteFrom("docs").where("id", "=", doc.id).where("version", "=", doc.version).executeTakeFirst();
    if (Number(removed.numDeletedRows) !== 1) throw this.conflict(shown, doc.version);
    return doc;
  }

  /**
   * Creates a doc owned by a markdown page (a diagram drawn for it, docs.md §10.4; `create_diagram`
   * with `page`): in the page's collection, under it in the tree but hidden from trees, its slug
   * `<page slug>-<title slug>` (made unique), and, unless `embed` is false, its embed appended to
   * the page, all in one transaction. Logs one entry, "added diagram X to page Y".
   */
  async createOwnedDoc(input: CreateOwnedDocInput): Promise<OwnedDocCreatedDTO> {
    const kind = this.kinds.get(input.kind);
    if (kind.creatable !== true) throw invalid(`Docs of kind "${kind.name}" can't be created.`, kind.creatable.hint);
    const title = this.title(input.title);
    const content = kind.content(input.content);
    // As in createDoc: a slug taken by a concurrent create is picked again once.
    try {
      return await this.insertOwnedDoc(input, kind, title, content);
    } catch (error) {
      if (!isUniqueViolation(error, DOC_SLUG_INDEX)) throw error;
    }
    try {
      return await this.insertOwnedDoc(input, kind, title, content);
    } catch (error) {
      if (!isUniqueViolation(error, DOC_SLUG_INDEX)) throw error;
      throw new ScaffoldError("CONFLICT", `Another create took the slug for "${title}" on ${input.page} at the same time, twice.`, "Call it again; it picks the next free slug.");
    }
  }

  /** One attempt at `createOwnedDoc`, in its own transaction. */
  private async insertOwnedDoc(input: CreateOwnedDocInput, kind: DocKind, title: string, content: string | null): Promise<OwnedDocCreatedDTO> {
    const written = await this.db.transaction().execute(async (trx) => {
      const found = await this.docs.resolve(trx, input.page);
      // As a create under a parent: the collection is locked before the page is read (D99 (4)).
      await this.collections.lock(trx, found.collection.id, "share");
      const { doc: page, collection: col } = await this.docs.resolve(trx, found.doc.id, found.collection);
      const pageShown = `${col.key}/${page.slug}`;
      if (col.archived_at) throw invalid(`Collection ${col.key} is archived.`, "Unarchive it first (in the web UI), or add the diagram to a page in another collection.");
      if (page.kind !== "markdown") {
        throw invalid(`${docUri(col.key, page.slug)} is a ${page.kind} doc; only a markdown page owns diagrams.`, "Pass a markdown page as `page`, or leave out `page` and pass `collection` (and `parent`) for a standalone diagram.");
      }
      if (page.archived_at) throw invalid(`Page ${pageShown} is archived.`, "Unarchive it first with update_doc (archived: false), or pick another page.");
      if (input.expected_version !== undefined && input.expected_version !== page.version) throw this.conflict(pageShown, page.version, input.expected_version);
      const stored = await this.storeLinks(trx, kind, content);
      await this.validateContent(trx, kind, stored, null);
      const base = slugify(`${page.slug}-${slugify(title)}`);
      const slug = uniqueSlug(base, await this.docs.slugsLike(trx, col.id, base));
      const ts = this.clock.now();
      const row: DocsTable = {
        id: this.ids.newId("doc"),
        collection_id: col.id,
        parent_id: page.id,
        position: await lastPosition(trx, col.id, page.id),
        slug,
        kind: kind.name,
        title,
        content: stored,
        asset_id: null,
        version: 1,
        created_by: this.scope.actor.id,
        updated_by: this.scope.actor.id,
        created_at: ts,
        updated_at: ts,
        archived_at: null,
        owner_id: page.id,
      };
      await trx.insertInto("docs").values(row).execute();
      const embed = `![${title.replace(/[\\[\]]/g, "\\$&")}](${docStableUri(col.key, row.id)})`;
      let pageVersion = page.version;
      const changes: Record<string, [unknown, unknown]> = {};
      if (input.embed !== false) {
        const pageKind = this.kinds.of(page);
        const current = (page.content ?? "").replace(/\s+$/, "");
        const next = pageKind.content(current ? `${current}\n\n${embed}` : embed);
        await this.validateContent(trx, pageKind, next, page.content);
        const updated = await trx
          .updateTable("docs")
          .set({ content: next, version: page.version + 1, updated_by: this.scope.actor.id, updated_at: ts })
          .where("id", "=", page.id)
          .where("version", "=", page.version)
          .executeTakeFirst();
        if (Number(updated.numUpdatedRows) !== 1) throw this.conflict(pageShown, page.version);
        pageVersion = page.version + 1;
        changes.page_version = [page.version, pageVersion];
        changes.page_content_length = [page.content?.length ?? 0, next?.length ?? 0];
      }
      await this.activity.log(trx, {
        subject: docStableUri(col.key, row.id),
        action: "doc_created",
        summary: `${this.scope.who} added ${kind.name} ${col.key}/${slug} (${title}) to page ${pageShown}${input.embed === false ? " (not embedded)" : ""}`,
        ...(Object.keys(changes).length ? { changes } : {}),
      });
      return { col, row, embed, embedded: input.embed !== false, page: docUri(col.key, page.slug), pageVersion };
    });
    const dto = await this.reply(written);
    return { ...dto, embed: written.embed, embedded: written.embedded, page: written.page, page_version: written.pageVersion };
  }

  /** The readable link of the page that owns a doc. */
  private async pageUri(db: Db, ownerId: string, key: string): Promise<string> {
    const page = await db.selectFrom("docs").select("slug").where("id", "=", ownerId).executeTakeFirst();
    return page ? docUri(key, page.slug) : `doc://${key}/${ownerId}`;
  }

  /** Why a doc its page owns can't be archived or moved on its own. */
  private async ownedRefusal(db: Db, doc: DocsTable, key: string, what: string) {
    const page = await this.pageUri(db, doc.owner_id!, key);
    return invalid(
      `${key}/${doc.slug} belongs to page ${page}, so it can't be ${what}.`,
      `It belongs to ${page}: archive, move or delete the page, or detach it with update_doc (doc: "${docUri(key, doc.slug)}", owner: null).`,
    );
  }

  /** The content with its links in stored form, for a kind that holds links (`DocKind.storeLinks`). */
  private async storeLinks(trx: Db, kind: DocKind, content: string | null): Promise<string | null> {
    return content !== null && kind.storeLinks ? kind.storeLinks(content, { links: this.links, db: asPlatformDb(trx) }) : content;
  }

  /** The kind's further checks of new content (`DocKind.validateContent`: markdown's blocks). */
  private async validateContent(trx: Db, kind: DocKind, content: string | null, previous: string | null): Promise<void> {
    if (content !== null && kind.validateContent) await kind.validateContent(content, previous, { links: this.links, db: asPlatformDb(trx), taskList: this.taskList });
  }

  private conflict(shown: string, read: number, expected?: number) {
    return new ScaffoldError(
      "CONFLICT",
      expected === undefined ? `Doc ${shown} was changed by someone else while this edit ran (it was at version ${read}).` : `Doc ${shown} has changed (version ${read}, you expected ${expected}).`,
      "Re-read it with get_doc, merge your change into the current content, then retry with the new version.",
    );
  }

  /** The kind's section replacement; VALIDATION for kinds whose content has no sections. */
  private sectioned(kind: DocKind): NonNullable<DocKind["replaceSection"]> {
    // Called through the kind, so a class-based kind from another module keeps its `this`.
    if (kind.replaceSection) return (content, section, replacement) => kind.replaceSection!(content, section, replacement);
    throw invalid(`Docs of kind "${kind.name}" have no sections.`, "Leave out `section`: read the doc whole with get_doc, and replace its content with `content`.");
  }

  private title(raw: string): string {
    const title = raw.trim();
    if (!title) throw invalid("A doc's title can't be empty.", "Pass a non-empty `title`.");
    return title;
  }

  /** A doc by reference, optionally within a collection given by key or id (as the HTTP routes address it). */
  private async resolve(db: Db, ref: string, collection?: string): Promise<DocWithCollection> {
    if (collection === undefined) return this.docs.resolve(db, ref);
    const col = await this.collections.resolve(db, collection);
    const found = await this.docs.resolve(db, ref, col);
    if (found.collection.id !== col.id) throw notFound(`Doc "${ref}" in collection ${col.key}`, `list_docs with collection "${col.key}" lists its docs and their slugs.`);
    return found;
  }

  /** A slug given explicitly: checked, lowercased and free in the collection (CONFLICT otherwise). */
  private async freeSlug(db: Db, col: CollectionsTable, raw: string): Promise<string> {
    const slug = raw.trim().toLowerCase();
    if (!DOC_SLUG.test(slug) || slug.length > MAX_SLUG) {
      throw invalid(`"${raw}" is not a valid slug.`, `Use lowercase words joined by single hyphens, at most ${MAX_SLUG} characters, e.g. "${slugify(raw)}".`);
    }
    const clash = await db.selectFrom("docs").select(["id", "title", "archived_at"]).where("collection_id", "=", col.id).where("slug", "=", slug).executeTakeFirst();
    if (clash) {
      throw new ScaffoldError("CONFLICT", `Slug "${slug}" is already used in ${col.key}${clash.archived_at ? " (by an archived doc)" : ""}.`, `Pick another slug; "${slug}" is "${clash.title}" (${clash.id}).`);
    }
    return slug;
  }

  /** The asset a new doc wraps: required for a kind that wraps one (`file`), refused for the others. */
  private async wrappedAsset(db: Db, kind: DocKind, asset: string | undefined): Promise<string | null> {
    if (!kind.wrapsAsset) {
      if (asset !== undefined) throw invalid(`A ${kind.name} doc doesn't wrap an asset.`, 'Leave out `kind` (or pass "file") to place the asset in the tree, or embed it in a page with ![alt](asset://...).');
      return null;
    }
    if (asset === undefined) throw invalid(`A ${kind.name} doc needs \`asset\`: the file it places in the tree.`, "Create the asset first (create_asset for text), then pass its link (asset://ast_...) as `asset`.");
    return (await this.assets.resolve(db, asset)).id;
  }

  /** A file doc's asset, or null when it has none or its row is gone, so the doc stays readable and editable. */
  private async wrapped(db: Db, assetId: string | null) {
    const row = assetId === null ? undefined : (await this.assets.byIds(db, [assetId])).get(assetId);
    return row ? toAssetDto(row) : null;
  }

  /** A doc may go under this parent: not archived, and not a doc a page owns (docs.md §10.4), which can't have children. */
  private async checkLiveParent(db: Db, parent: DocsTable, key: string) {
    if (parent.archived_at) throw invalid(`The parent "${parent.slug}" is archived.`, "Unarchive it first with update_doc, or pick another parent.");
    if (parent.owner_id !== null) {
      const page = await this.pageUri(db, parent.owner_id, key);
      throw invalid(`The parent "${parent.slug}" is a diagram owned by page ${page}, so nothing can go under it.`, `Put it under the page itself (parent: "${page}"), or detach the diagram first with update_doc owner: null.`);
    }
  }

  /**
   * A write's reply, built after its transaction has committed, on the pool: reading the doc runs
   * block kinds' `resolve` (other modules' queries), whose failure must not abort the write's
   * transaction (a failed statement would turn its COMMIT into a rollback) and which shouldn't run
   * while the write holds the doc's row locks.
   */
  private reply({ col, row }: { col: CollectionsTable; row: DocsTable }): Promise<DocDTO> {
    return this.toDto(this.db, col, row);
  }

  private async toDto(db: Db, col: CollectionsTable, row: DocsTable, view: DocView = {}): Promise<DocDTO> {
    const parent = row.parent_id === null ? null : await db.selectFrom("docs").select("slug").where("id", "=", row.parent_id).executeTakeFirst();
    const kind = this.kinds.of(row);
    return {
      id: row.id,
      collection: col.key,
      slug: row.slug,
      uri: docUri(col.key, row.slug),
      stable_uri: docStableUri(col.key, row.id),
      kind: row.kind,
      viewer: kind.viewer,
      title: row.title,
      parent: parent ? docUri(col.key, parent.slug) : null,
      position: row.position,
      version: row.version,
      created_by: row.created_by,
      updated_by: row.updated_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
      ...(row.archived_at ? { archived: true } : {}),
      ...(row.owner_id !== null ? { owner: await this.pageUri(db, row.owner_id, col.key) } : {}),
      ...(await kind.read(row, view, { id: row.id, uri: docUri(col.key, row.slug), links: this.links, db: asPlatformDb(db), taskList: this.taskList })),
      ...(kind.wrapsAsset ? { asset: await this.wrapped(db, row.asset_id) } : {}),
    };
  }
}

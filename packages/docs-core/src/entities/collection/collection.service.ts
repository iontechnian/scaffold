import {
  type ActivityLogger,
  type ActorScope,
  type Clock,
  conflictOnDuplicate,
  describeChanges,
  type IdGenerator,
  invalid,
  type LinkRegistry,
  ScaffoldError,
  splitLink,
} from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";
import { CollectionFolders } from "./collection-folders.js";
import { COLLECTION_KEY, collectionUri } from "./collection-key.js";
import type { CollectionDTO } from "./collection.dto.js";
import type { CollectionRepository } from "./collection.repository.js";
import type { CreateCollectionInput, ListCollectionsInput, UpdateCollectionInput } from "./collection.shapes.js";
import type { CollectionsTable } from "./collection.table.js";

/**
 * Collections: the top level of the knowledge base (docs/suite/docs.md §2). Every mutation logs an
 * activity entry whose subject is the collection's link prefix (`doc://arch/`), so
 * `get_activity` with that prefix finds the collection's history and, later, its docs'.
 */
export class CollectionService {
  constructor(
    private readonly db: Db,
    private readonly scope: ActorScope,
    private readonly collections: CollectionRepository,
    private readonly folders: CollectionFolders,
    private readonly links: LinkRegistry,
    private readonly activity: ActivityLogger,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async listCollections(opts: ListCollectionsInput = {}): Promise<CollectionDTO[]> {
    let q = this.db.selectFrom("collections").selectAll();
    if (!opts.include_archived) q = q.where("archived_at", "is", null);
    if (opts.space !== undefined) q = q.where("space", "=", await this.stableSpace(this.db, opts.space));
    return this.toDtos(this.db, await q.orderBy("key").execute());
  }

  async getCollection(ref: string): Promise<CollectionDTO> {
    return (await this.toDtos(this.db, [await this.collections.resolve(this.db, ref)]))[0]!;
  }

  async createCollection(input: CreateCollectionInput): Promise<CollectionDTO> {
    const key = input.key.trim().toLowerCase();
    if (!COLLECTION_KEY.test(key)) {
      throw invalid(`"${input.key}" is not a valid collection key.`, 'Use 2 to 20 letters, digits or hyphens, starting with a letter, e.g. "arch".');
    }
    const name = input.name.trim();
    if (!name) throw invalid("Collection name can't be empty.", "Pass a non-empty `name`.");
    const row = await this.db.transaction().execute(async (trx) => {
      const clash = await this.collections.byKey(trx, key);
      if (clash) {
        throw new ScaffoldError("CONFLICT", `Collection key "${key}" is already used${clash.archived_at ? " (by an archived collection)" : ""}.`, `Pick another \`key\`; "${key}" is ${clash.name} (${clash.id}).`);
      }
      const ts = this.clock.now();
      const space = input.space === undefined ? null : await this.stableSpace(trx, input.space);
      const row: CollectionsTable = {
        id: this.ids.newId("col"),
        key,
        name,
        description: input.description?.trim() || null,
        space,
        folder: input.folder === undefined ? null : await this.folders.stable(trx, input.folder, space, key),
        created_by: this.scope.actor.id,
        created_at: ts,
        updated_at: ts,
        archived_at: null,
      };
      // A concurrent create can pass the check above too; its insert then hits the unique key.
      await conflictOnDuplicate(
        trx.insertInto("collections").values(row).execute(),
        () => new ScaffoldError("CONFLICT", `Collection key "${key}" was just taken by another create.`, `Pick another \`key\`, or use the existing one (list_docs lists collections).`),
        "collections_key_key",
      );
      await this.activity.log(trx, {
        subject: collectionUri(key),
        action: "collection_created",
        summary: `${this.scope.who} created collection ${key} (${name})${row.folder ? ` in folder ${(await this.folders.describe(trx, [row.folder])).get(row.folder)!.readable}` : ""}`,
      });
      return row;
    });
    return (await this.toDtos(this.db, [row]))[0]!;
  }

  /** Rename, describe, link to a space or unlink, put in a folder or take out, archive or unarchive. The key never changes. */
  async updateCollection(input: UpdateCollectionInput): Promise<CollectionDTO> {
    const id = await this.db.transaction().execute(async (trx) => {
      const col = await this.collections.resolve(trx, input.collection);
      const patch: Partial<CollectionsTable> = {};
      const changes: Record<string, [unknown, unknown]> = {};
      if (input.name !== undefined && input.name.trim() !== col.name) {
        if (!input.name.trim()) throw invalid("Collection name can't be empty.", "Pass a non-empty `name`, or omit it to keep the current one.");
        patch.name = input.name.trim();
        changes.name = [col.name, patch.name];
      }
      if (input.description !== undefined) {
        const desc = input.description?.trim() || null;
        if (desc !== col.description) {
          patch.description = desc;
          changes.description = [col.description, desc];
        }
      }
      let space = col.space;
      if (input.space !== undefined) {
        space = input.space === null ? null : await this.stableSpace(trx, input.space);
        if (space !== col.space) {
          patch.space = space;
          const shown = await this.readable(trx, [col.space, space]);
          changes.space = [col.space && shown.get(col.space)!, space && shown.get(space)!];
        }
      }
      // A folder belongs to one space: moving the collection to another space takes it out of its
      // folder, unless the same update names a folder of the new space (decisions.md D59).
      const folder =
        input.folder !== undefined
          ? input.folder === null
            ? null
            : await this.folders.stable(trx, input.folder, space, col.key)
          : space !== col.space
            ? null
            : col.folder;
      if (folder !== col.folder) {
        patch.folder = folder;
        const shown = await this.folders.describe(trx, [col.folder, folder]);
        const show = (f: string | null) => f && (shown.get(f)?.readable ?? f);
        changes.folder = [show(col.folder), show(folder)];
      }
      if (input.archived !== undefined && input.archived !== (col.archived_at !== null)) {
        patch.archived_at = input.archived ? this.clock.now() : null;
        changes.archived = [col.archived_at !== null, input.archived];
      }
      if (!Object.keys(changes).length) return col.id;
      await trx.updateTable("collections").set({ ...patch, updated_at: this.clock.now() }).where("id", "=", col.id).execute();
      // Archiving alone is its own action; with anything else it is an update whose changes include `archived`.
      const archivedOnly = changes.archived !== undefined && Object.keys(changes).length === 1;
      const folderOnly = changes.folder !== undefined && Object.keys(changes).length === 1;
      const what = archivedOnly
        ? `${input.archived ? "archived" : "unarchived"} collection ${col.key}`
        : folderOnly
          ? CollectionFolders.moveSummary(col.key, changes.folder as [string | null, string | null])
          : `updated collection ${col.key}: ${describeChanges(changes)}`;
      await this.activity.log(trx, {
        subject: collectionUri(col.key),
        action: archivedOnly ? (input.archived ? "collection_archived" : "collection_unarchived") : "collection_updated",
        summary: `${this.scope.who} ${what}`,
        changes,
      });
      return col.id;
    });
    return this.getCollection(id);
  }

  /**
   * A space reference as stored: its stable link (`space://spc_...`), through the link registry so
   * Docs never imports Tasker. Takes a key ("WEB") or a `space://` link; anything else is refused.
   */
  private async stableSpace(db: Db, ref: string): Promise<string> {
    const r = ref.trim();
    const uri = r.includes("://") ? r : `space://${r}`;
    // splitLink lowercases the scheme, as the registry does, so "SPACE://WEB" is a space link too.
    if (splitLink(uri).scheme !== "space") {
      throw invalid(`A collection belongs to a space, not to "${r}".`, 'Pass the space\'s key ("WEB") or its link ("space://WEB"); get_overview lists the spaces.');
    }
    return (await this.links.normalize([uri], "stable", db)).get(uri)!;
  }

  /** Stored space links in their readable form, in one batch; a dangling link comes back as stored. */
  private async readable(db: Db, uris: readonly (string | null)[]): Promise<Map<string, string>> {
    const present = uris.filter((u): u is string => u !== null);
    return present.length ? this.links.normalize(present, "readable", db) : new Map();
  }

  private async toDtos(db: Db, rows: readonly CollectionsTable[]): Promise<CollectionDTO[]> {
    const spaces = await this.readable(db, rows.map((r) => r.space));
    const folders = await this.folders.describe(db, rows.map((r) => r.folder));
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      uri: collectionUri(r.key),
      space: r.space && (spaces.get(r.space) ?? r.space),
      folder: CollectionFolders.shown(r.folder, r.space, folders),
      created_by: r.created_by,
      created_at: r.created_at,
      updated_at: r.updated_at,
      ...(r.archived_at ? { archived: true } : {}),
    }));
  }
}

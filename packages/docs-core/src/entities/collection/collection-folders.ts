import { invalid, type LinkDescription, type LinkRegistry, notFound, splitLink } from "@scaffold/platform-core";
import type { Db } from "../../shared/db.js";

const FOLDER_ID = /^fol_[0-9a-z]+$/;

/**
 * Where a collection sits inside its space (decisions.md D59): a Tasker folder, reached only
 * through `folder://` links and the link registry, so Docs never imports Tasker. The folder
 * resolver gives each folder's space as `parent` and whether it is `archived`.
 */
export class CollectionFolders {
  constructor(private readonly links: LinkRegistry) {}

  /**
   * A folder reference as stored (`folder://fol_...`), checked: it must exist, be open and belong to
   * `space` (the collection's stable space link, which it needs). Takes a `folder://` link, a folder
   * id or a folder name in that space. `collection` names the collection in messages.
   */
  async stable(db: Db, ref: string, space: string | null, collection: string): Promise<string> {
    const r = ref.trim();
    if (!space) {
      throw invalid(
        `Collection ${collection} has no space, so it can't sit in a folder.`,
        'Pass `space` too (e.g. space: "WEB"), and a folder of that space; get_overview lists each space\'s folders.',
      );
    }
    const spaceKey = await this.spaceKey(db, space);
    const uri = r.includes("://") ? r : FOLDER_ID.test(r) ? `folder://${r}` : `folder://${spaceKey}/${r}`;
    if (splitLink(uri).scheme !== "folder") {
      throw invalid(`A collection sits in a folder, not in "${r}".`, `Pass a folder of ${spaceKey}: its name ("Releases") or link ("folder://${spaceKey}/Releases").`);
    }
    const d = (await this.links.describe([uri], db)).get(uri)!;
    if (!d.exists) {
      throw notFound(`Folder "${r}"${r.includes("://") ? "" : ` in ${spaceKey}`}`, `get_overview lists ${spaceKey}'s folders; create one with create_folder, or pass null to keep the collection at the space's root.`);
    }
    if (d.parent !== space) {
      throw invalid(
        `Folder ${d.readable} is in another space than collection ${collection} (${spaceKey}).`,
        `Pick a folder of ${spaceKey}, or move the collection to that folder's space by passing \`space\` too.`,
      );
    }
    if (d.archived) {
      throw invalid(`Folder ${d.readable} is archived.`, `Restore it with update_folder (archived: false), or pick another folder of ${spaceKey}.`);
    }
    return d.stable!;
  }

  /** Each stored folder link described, in one batch (one query for any number of collections). */
  async describe(db: Db, folders: readonly (string | null)[]): Promise<Map<string, LinkDescription>> {
    const present = [...new Set(folders.filter((f): f is string => f !== null))];
    return present.length ? this.links.describe(present, db) : new Map();
  }

  /**
   * What a collection's DTO shows as its folder: the readable link while the folder exists, is open
   * and is in the collection's space; null otherwise, so the collection appears at the space's root.
   */
  static shown(folder: string | null, space: string | null, described: Map<string, LinkDescription>): string | null {
    const d = folder ? described.get(folder) : undefined;
    return d?.exists && !d.archived && space !== null && d.parent === space ? d.readable : null;
  }

  /** "moved collection web into folder folder://WEB/Design" for an update that only changes the folder (readable links). */
  static moveSummary(key: string, [from, to]: [string | null, string | null]): string {
    if (!from) return `moved collection ${key} into folder ${to}`;
    if (!to) return `took collection ${key} out of folder ${from}, to its space's root`;
    return `moved collection ${key} from folder ${from} to folder ${to}`;
  }

  /** The space's key, from its readable link (`space://WEB`). */
  private async spaceKey(db: Db, space: string): Promise<string> {
    const readable = (await this.links.normalize([space], "readable", db)).get(space)!;
    return readable.slice("space://".length);
  }
}

import { ScaffoldError } from "@scaffold/platform-core";
import type { SandboxDTO, SandboxSpaceDTO } from "./sandbox.dto.js";
import type { SandboxTaskerServices } from "./sandbox-services.port.js";
import { effectiveSettings, type SandboxSettings } from "./sandbox-settings.js";
import type { SandboxDefinitionsTable } from "./sandbox.table.js";

/** A JSON list column as stored. */
export const jsonList = (text: string): string[] => JSON.parse(text) as string[];
/** The settings column as stored. */
export const jsonSettings = (text: string): Partial<SandboxSettings> => JSON.parse(text) as Partial<SandboxSettings>;

/**
 * Definition rows to `SandboxDTO`s. Their spaces are read through Tasker's `getSpace` (passed in at
 * call time), once per distinct space, for the key, name and repo; `clone` is the definition's
 * `repos`, or when that is empty its non-archived spaces' repos (decisions.md D64, D82). A space
 * that can't be read any more is shown by its id, without a repo.
 */
export class SandboxView {
  async one(tasker: SandboxTaskerServices, row: SandboxDefinitionsTable): Promise<SandboxDTO> {
    return (await this.many(tasker, [row]))[0]!;
  }

  async many(tasker: SandboxTaskerServices, rows: readonly SandboxDefinitionsTable[]): Promise<SandboxDTO[]> {
    const ids = [...new Set(rows.flatMap((r) => jsonList(r.space_ids)))];
    const spaces = new Map<string, SandboxSpaceDTO>();
    await Promise.all(
      ids.map(async (id) => {
        try {
          const s = await tasker.spaces.getSpace(id);
          spaces.set(id, { key: s.key, name: s.name, archived: s.archived === true, repo: s.github?.repo ?? null });
        } catch (e) {
          // Only a space that is gone is shown by its id; any other failure must not pass for "no repo".
          if (!(e instanceof ScaffoldError && e.code === "NOT_FOUND")) throw e;
          spaces.set(id, { key: id, name: id, archived: false, repo: null });
        }
      }),
    );
    return rows.map((row) => {
      const own = jsonList(row.space_ids).map((id) => spaces.get(id)!);
      const repos = jsonList(row.repos);
      const settings = jsonSettings(row.settings);
      const clone = repos.length ? repos : [...new Set(own.filter((s) => !s.archived && s.repo).map((s) => s.repo!))];
      return {
        id: row.id,
        name: row.name,
        link: `sandbox://${row.name}`,
        version: row.version,
        description: row.description,
        spaces: own,
        repos,
        clone,
        image: row.image,
        toolchain: jsonList(row.toolchain),
        setup: jsonList(row.setup),
        allowlist: jsonList(row.allowlist),
        secrets: jsonList(row.secrets),
        settings,
        runner_settings: effectiveSettings(settings),
        created_by: row.created_by,
        created_at: row.created_at,
        updated_by: row.updated_by,
        updated_at: row.updated_at,
      };
    });
  }
}

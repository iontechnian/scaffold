import type { EvidenceAssetDTO, EvidenceSectionDTO } from "../../../api";
import { Markdown } from "../../../util";
import { BeforeAfter } from "./BeforeAfter";
import { ImageGrid } from "./ImageGrid";
import { LinkSection } from "./LinkSection";
import { TestRun } from "./TestRun";

/**
 * One section of a record, by its kind (docs/suite/evidence.md §3), under its title when it has one.
 * A new kind is one case here plus its viewer component.
 */
export function EvidenceSection({ section: s, onOpen }: { section: EvidenceSectionDTO; onOpen: (asset: EvidenceAssetDTO) => void }) {
  return (
    <div className={`evidence-section kind-${s.kind}`}>
      {s.title && <h4>{s.title}</h4>}
      {s.kind === "before_after" ? (
        <BeforeAfter before={s.before} after={s.after} caption={s.caption} onOpen={onOpen} />
      ) : s.kind === "images" ? (
        <>
          <ImageGrid images={s.images} onOpen={onOpen} />
          {s.caption && <p className="evidence-caption">{s.caption}</p>}
        </>
      ) : s.kind === "test_run" ? (
        <TestRun run={s} />
      ) : s.kind === "note" ? (
        <Markdown text={s.markdown} className="evidence-note" />
      ) : s.kind === "link" ? (
        <LinkSection link={s} />
      ) : null}
    </div>
  );
}

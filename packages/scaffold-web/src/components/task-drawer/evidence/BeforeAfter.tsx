import { useState } from "react";
import type { EvidenceAssetDTO } from "../../../api";
import { canCompare } from "../../../task-evidence/evidence-assets";
import { CompareSlider } from "./CompareSlider";
import { ImageGrid } from "./ImageGrid";

interface Props {
  before: EvidenceAssetDTO[];
  after: EvidenceAssetDTO[];
  caption: string | null;
  onOpen: (asset: EvidenceAssetDTO) => void;
}

/**
 * A before/after section: the two sides next to each other, labelled, each side's images stacked.
 * When each side is one image of the same size, a slider laid over both is offered too; side by side
 * stays the default, since it shows both whole at a glance and opens each in the lightbox.
 */
export function BeforeAfter({ before, after, caption, onOpen }: Props) {
  const comparable = canCompare(before, after);
  const [slider, setSlider] = useState(false);
  return (
    <div className="evidence-before-after">
      {comparable && (
        <div className="evidence-view-toggle" role="group" aria-label="How to show before and after">
          <button className={!slider ? "on" : ""} aria-pressed={!slider} onClick={() => setSlider(false)}>
            Side by side
          </button>
          <button className={slider ? "on" : ""} aria-pressed={slider} onClick={() => setSlider(true)}>
            Slider
          </button>
        </div>
      )}
      {comparable && slider ? (
        <CompareSlider before={before[0]!} after={after[0]!} />
      ) : (
        <div className="evidence-sides">
          <div className="evidence-side">
            <div className="evidence-side-head before">Before</div>
            <ImageGrid images={before} onOpen={onOpen} single />
          </div>
          <div className="evidence-side">
            <div className="evidence-side-head after">After</div>
            <ImageGrid images={after} onOpen={onOpen} single />
          </div>
        </div>
      )}
      {caption && <p className="evidence-caption">{caption}</p>}
    </div>
  );
}

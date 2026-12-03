import { useState } from "react";
import type { EvidenceAssetDTO } from "../../../api";
import { assetLabel } from "../../../task-evidence/evidence-assets";

interface Props {
  before: EvidenceAssetDTO;
  after: EvidenceAssetDTO;
}

/**
 * Two same-size images laid one over the other: the before image shows left of the handle, the after
 * image right of it. Dragging anywhere on the picture moves the handle; so do the arrow keys, since
 * the control is a range input stretched over the images (invisible, it keeps the browser's own
 * pointer, touch and keyboard handling).
 */
export function CompareSlider({ before, after }: Props) {
  const [at, setAt] = useState(50);
  return (
    <div className="evidence-compare" style={{ aspectRatio: `${after.width} / ${after.height}` }}>
      <img src={after.content_url!} alt={`After: ${assetLabel(after)}`} draggable={false} />
      <img src={before.content_url!} alt={`Before: ${assetLabel(before)}`} draggable={false} style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }} />
      <span className="evidence-compare-handle" style={{ left: `${at}%` }} aria-hidden />
      <span className="evidence-side-label left">Before</span>
      <span className="evidence-side-label right">After</span>
      <input
        type="range"
        min={0}
        max={100}
        step={0.5}
        value={at}
        onChange={(e) => setAt(Number(e.target.value))}
        aria-label="Before and after: drag to compare"
        aria-valuetext={`${Math.round(at)}% before`}
      />
    </div>
  );
}

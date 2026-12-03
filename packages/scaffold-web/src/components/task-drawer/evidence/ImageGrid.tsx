import type { EvidenceAssetDTO } from "../../../api";
import { EvidenceAsset } from "./EvidenceAsset";

interface Props {
  images: EvidenceAssetDTO[];
  /** Opens one image in the record's lightbox. */
  onOpen: (asset: EvidenceAssetDTO) => void;
  /** One column per image, as many as fit; `single` stacks them in one column (a before/after side). */
  single?: boolean;
}

/** Screenshots and videos of a section, in a grid; images open the lightbox, videos play inline. */
export function ImageGrid({ images, onOpen, single }: Props) {
  return (
    <div className={`evidence-grid ${single ? "single" : ""}`}>
      {images.map((a, i) => (
        <EvidenceAsset key={`${a.asset}-${i}`} asset={a} onOpen={() => onOpen(a)} />
      ))}
    </div>
  );
}

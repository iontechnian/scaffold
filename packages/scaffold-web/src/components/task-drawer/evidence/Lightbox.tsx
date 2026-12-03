import { useEffect, useRef } from "react";
import { assetLabel, type LightboxItem } from "../../../task-evidence/evidence-assets";
import { Icon } from "../../../util";

interface Props {
  items: LightboxItem[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
}

/**
 * Every image of one record, one at a time over the drawer: the arrow keys or the buttons step
 * through them (wrapping round), Esc or a click outside closes it and leaves the drawer open, with
 * focus back on the image that opened it.
 */
export function Lightbox({ items, index, onIndex, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  // Focused once when it opens, for the keys, not on every step; focus goes back to what opened it on close.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    box.current?.focus();
    return () => opener?.focus();
  }, []);
  const item = items[index];
  if (!item) return null;
  const step = (by: number) => onIndex((index + by + items.length) % items.length);
  const { asset, label } = item;
  return (
    <div
      className="overlay evidence-lightbox"
      tabIndex={-1}
      ref={box}
      onMouseDown={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        else if (e.key === "ArrowLeft") step(-1);
        else if (e.key === "ArrowRight") step(1);
        else return;
        e.stopPropagation(); // Esc closes the lightbox, not the drawer
        e.preventDefault();
      }}
    >
      <div className="evidence-lightbox-box" role="dialog" aria-label={`Image ${index + 1} of ${items.length}`} onMouseDown={(e) => e.stopPropagation()}>
        <header>
          <span className="evidence-lightbox-label truncate">
            {label && <b>{label}</b>} {assetLabel(asset)}
          </span>
          <span className="muted small">
            {index + 1} / {items.length}
          </span>
          <a className="link small" href={asset.content_url!} target="_blank" rel="noreferrer">
            Open original
          </a>
          <button className="icon-btn" title="Close (Esc)" onClick={onClose}>
            <Icon name="x" />
          </button>
        </header>
        <div className="evidence-lightbox-stage">
          {items.length > 1 && (
            <button className="evidence-lightbox-nav prev" title="Previous (←)" onClick={() => step(-1)}>
              ‹
            </button>
          )}
          <img src={asset.content_url!} alt={assetLabel(asset)} />
          {items.length > 1 && (
            <button className="evidence-lightbox-nav next" title="Next (→)" onClick={() => step(1)}>
              ›
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

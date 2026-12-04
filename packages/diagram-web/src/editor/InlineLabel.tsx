import { useEffect, useRef, useState } from "react";

/**
 * A label edited in place on the canvas: Enter or leaving the field saves, Escape cancels. `nodrag`
 * and `nopan` keep React Flow from dragging or panning while the person types or selects text.
 */
export function InlineLabel({ value, onDone, className = "", placeholder }: { value: string; onDone: (label: string | null) => void; className?: string; placeholder?: string }) {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const finish = (label: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(label);
  };
  return (
    <input
      ref={input}
      className={`dg-inline-label nodrag nopan ${className}`}
      value={text}
      placeholder={placeholder}
      aria-label="Label"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => finish(text)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(text);
        if (e.key === "Escape") finish(null);
      }}
    />
  );
}

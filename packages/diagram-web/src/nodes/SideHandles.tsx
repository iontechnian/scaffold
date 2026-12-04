import { Handle, Position } from "@xyflow/react";

const SIDES = [
  ["top", Position.Top],
  ["right", Position.Right],
  ["bottom", Position.Bottom],
  ["left", Position.Left],
] as const;

/**
 * One handle per side, ids as `edgeSides` names them. All are source handles: the canvas runs in
 * loose connection mode, so an arrow may end at any of them. Hidden while the canvas is read-only.
 */
export function SideHandles() {
  return (
    <>
      {SIDES.map(([id, position]) => (
        <Handle key={id} id={id} type="source" position={position} isConnectable={false} className="dg-handle" />
      ))}
    </>
  );
}

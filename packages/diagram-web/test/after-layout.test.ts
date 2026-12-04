// DIAG-10: centring again waits two frames, so React Flow has the stage's new size (the inspector
// opening in the same commit narrows it). Checked in a browser too, see the PR.
import { describe, expect, it } from "vitest";
import { afterLayout, type Frames } from "../src/after-layout";

const fakeFrames = () => {
  let next = 1;
  const queued = new Map<number, () => void>();
  const frames: Frames = {
    request: (fn) => (queued.set(next, fn), next++),
    cancel: (id) => void queued.delete(id),
  };
  const tick = () => {
    const now = [...queued.values()];
    queued.clear();
    for (const fn of now) fn();
  };
  return { frames, tick, pending: () => queued.size };
};

describe("afterLayout", () => {
  it("runs on the second frame, after the first frame's layout and resize observers", () => {
    const f = fakeFrames();
    let runs = 0;
    afterLayout(() => runs++, f.frames);
    expect(runs).toBe(0);
    f.tick();
    expect(runs).toBe(0);
    f.tick();
    expect(runs).toBe(1);
    expect(f.pending()).toBe(0);
  });

  it("can be cancelled in either frame", () => {
    for (const ticks of [0, 1]) {
      const f = fakeFrames();
      let runs = 0;
      const cancel = afterLayout(() => runs++, f.frames);
      for (let i = 0; i < ticks; i++) f.tick();
      cancel();
      f.tick();
      f.tick();
      expect(runs).toBe(0);
    }
  });

  it("runs at once without a browser", () => {
    let runs = 0;
    afterLayout(() => runs++, null);
    expect(runs).toBe(1);
  });
});

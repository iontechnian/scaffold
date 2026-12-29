import { Decoration } from "@codemirror/view";
import { BulletWidget } from "./bullet-widget";
import { CheckboxWidget } from "./checkbox-widget";
import type { NodeDecorators } from "./decorator";
import { pastSpace } from "./hide";

const bullet = Decoration.replace({ widget: new BulletWidget() });

/**
 * Lists: off the cursor line a bullet list's mark is drawn as a bullet, and a task's `[ ]`/`[x]`
 * as a checkbox you can click (its bullet hidden, a done task's text struck through). Numbered
 * lists keep their numbers.
 */
export const lists: NodeDecorators = {
  ListMark: (node, cx) => {
    const item = node.node.parent;
    if (item?.parent?.name !== "BulletList" || cx.revealed(node.from, node.to)) return;
    if (item.getChild("Task")) cx.add(Decoration.replace({}).range(node.from, pastSpace(cx.state, node.to)));
    else cx.add(bullet.range(node.from, node.to));
  },
  Task: (node, cx) => {
    const marker = node.node.getChild("TaskMarker");
    if (!marker) return;
    const checked = /x/i.test(cx.state.sliceDoc(marker.from, marker.to));
    if (checked && node.to > marker.to + 1) cx.add(Decoration.mark({ class: "cm-md-done" }).range(marker.to + 1, node.to));
    if (!cx.revealed(marker.from, marker.to)) cx.add(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(marker.from, marker.to));
  },
};

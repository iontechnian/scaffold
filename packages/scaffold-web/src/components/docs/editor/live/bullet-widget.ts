import { WidgetType } from "@codemirror/view";

/** A bullet list's `-`, `*` or `+`, drawn as a bullet off the cursor line. */
export class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    return Object.assign(document.createElement("span"), { className: "cm-md-bullet", textContent: "•" });
  }
}

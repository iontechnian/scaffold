import { useEffect, useState } from "react";
import { api, type ProcessSettingDTO } from "../../api";
import type { Apply } from "./StatusList";

/** What each setting is called here; the server's description explains it to agents. */
const LABELS: Record<string, { label: string; help: string }> = {
  evidence_required_for_review: {
    label: "Require evidence before review",
    help: "Moving a task to a review status needs at least one current evidence record whose uploads have finished. Agents are blocked until they add it; people can move a task anyway, and the override is logged.",
  },
};

const from = (s: ProcessSettingDTO) => (s.source === "space" ? "Set for this space" : s.source === "instance" ? "Inherited from the instance-wide setting" : "Default");

/** The Process section of space settings (TASKER-38): switches on the space's process, such as the evidence gate. */
export function ProcessSettings({ spaceKey, tick, busy, apply, onError }: { spaceKey: string; tick: number; busy: boolean; apply: Apply; onError: (e: unknown) => void }) {
  const [settings, setSettings] = useState<ProcessSettingDTO[] | null>(null);

  useEffect(() => {
    api.processSettings(spaceKey).then((p) => setSettings(p.settings), onError);
  }, [spaceKey, tick]);

  const set = (name: string, value: boolean | null) => apply(() => api.setProcessSetting(spaceKey, name, value), (p) => setSettings(p.settings));

  return (
    <section className="settings-section">
      <h2>Process</h2>
      <p className="settings-help">Rules for how work moves through this space. Agents see them as <code>process</code> in get_overview and get_task.</p>
      {settings?.map((s) => (
        <div key={s.name} className="process-setting">
          <label className="process-toggle">
            <input type="checkbox" checked={s.value} disabled={busy} onChange={(e) => set(s.name, e.target.checked)} />
            <span>{LABELS[s.name]?.label ?? s.name}</span>
          </label>
          <p className="settings-help small">{LABELS[s.name]?.help ?? s.description}</p>
          <p className="settings-help small">
            {from(s)}
            {s.updated_by && s.source !== "default" ? ` (by ${s.updated_by})` : ""}.
            {s.source === "space" && (
              <>
                {" "}
                <button className="link small" disabled={busy} onClick={() => set(s.name, null)}>
                  Use the instance-wide setting
                </button>
              </>
            )}
          </p>
        </div>
      ))}
    </section>
  );
}

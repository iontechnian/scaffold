import { useState } from "react";
import type { CreateFieldInput } from "@scaffold/tasker-core";
import type { FieldType } from "../../api";
import { Icon } from "../../util";
import { FIELD_TYPE_LABEL, FIELD_TYPES } from "./field-types";

export type NewFieldInput = Omit<CreateFieldInput, "space">;

/** The "add field" form at the end of the field list. Select fields take their options one per line. */
export function NewField({ busy, onAdd }: { busy: boolean; onAdd: (input: NewFieldInput) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [type, setType] = useState<FieldType>("text");
  const [description, setDescription] = useState("");
  const [options, setOptions] = useState("");

  const optionList = options
    .split("\n")
    .map((o) => o.trim())
    .filter(Boolean);
  const ready = Boolean(name.trim()) && (type !== "select" || optionList.length > 0);

  return (
    <form
      className="field-new"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ready) return;
        const input: NewFieldInput = { name: name.trim(), type };
        if (description.trim()) input.description = description.trim();
        if (type === "select") input.options = optionList;
        if (await onAdd(input)) {
          setName("");
          setDescription("");
          setOptions("");
        }
      }}
    >
      <div className="status-new">
        <Icon name="plus" size={14} />
        <input placeholder="New field name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
        <select aria-label="Type for new field" value={type} onChange={(e) => setType(e.target.value as FieldType)}>
          {FIELD_TYPES.map((t) => (
            <option key={t} value={t}>
              {FIELD_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
        <button className="btn" disabled={busy || !ready}>
          Add field
        </button>
      </div>
      <div className="field-new-details">
        <input
          aria-label="Description for new field"
          placeholder="Description (optional): what the field means and how to fill it"
          value={description}
          maxLength={500}
          onChange={(e) => setDescription(e.target.value)}
        />
        {type === "select" && (
          <textarea
            aria-label="Options for new field"
            placeholder={"Options, one per line, e.g.\nLow\nMedium\nHigh"}
            rows={3}
            value={options}
            onChange={(e) => setOptions(e.target.value)}
          />
        )}
      </div>
    </form>
  );
}

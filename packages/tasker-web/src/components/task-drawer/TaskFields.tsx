import type { FieldDTO, FieldValue } from "../../api";
import { FieldInput } from "./FieldInput";
import { Prop } from "./Prop";
import { Section } from "./Section";

/** Custom field values of a task (TASKER-14), one input per field of its space. Hidden when the space has none. */
export function TaskFields({ fields, values, onSave }: { fields: FieldDTO[]; values: Record<string, FieldValue> | undefined; onSave: (name: string, value: string | number | null) => void }) {
  if (fields.length === 0) return null;
  return (
    <Section title="Fields">
      <dl className="props">
        {fields.map((f) => (
          <Prop key={f.id} label={f.name}>
            <FieldInput field={f} value={values?.[f.name]} onSave={(v) => onSave(f.name, v)} />
          </Prop>
        ))}
      </dl>
    </Section>
  );
}

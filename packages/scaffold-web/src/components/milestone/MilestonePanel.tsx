import type { ListDTO, UpdateListInput } from "../../api";
import { DateInput } from "../task-drawer/DateInput";
import { EditableMarkdown } from "../task-drawer/EditableMarkdown";
import { Prop } from "../task-drawer/Prop";
import { Section } from "../task-drawer/Section";

/** The milestone header's details: its due date and markdown description, edited like a task's (SCAFF-3). */
export function MilestonePanel({ list, onSave }: { list: ListDTO; onSave: (patch: Omit<UpdateListInput, "list">) => void }) {
  return (
    <div className="milestone-panel">
      <dl className="props">
        <Prop label="Due">
          <DateInput label="Milestone due date" value={list.due_at} onSave={(due_at) => onSave({ due_at })} />
        </Prop>
      </dl>
      <Section title="Description">
        <EditableMarkdown value={list.description ?? ""} onSave={(description) => onSave({ description: description.trim() || null })} />
      </Section>
    </div>
  );
}

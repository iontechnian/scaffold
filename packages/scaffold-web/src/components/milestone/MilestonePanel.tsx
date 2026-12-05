import type { ListDTO, UpdateListInput } from "../../api";
import { useFileDrop } from "../../hooks/useFileDrop";
import { useSubjectAttachments } from "../../hooks/useSubjectAttachments";
import { attachFiles } from "../../task-attachments/attachment-uploads";
import { Attachments } from "../task-drawer/Attachments";
import { DateInput } from "../task-drawer/DateInput";
import { EditableMarkdown } from "../task-drawer/EditableMarkdown";
import { Prop } from "../task-drawer/Prop";
import { Section } from "../task-drawer/Section";

interface Props {
  list: ListDTO;
  /** The live refresh's counter, so attachments agents add show up. */
  tick: number;
  onSave: (patch: Omit<UpdateListInput, "list">) => void;
  onError: (message: string) => void;
}

/**
 * The milestone header's details: its due date and markdown description, edited like a task's
 * (SCAFF-3), and its attachments, the task drawer's section on the list's stable link (SCAFF-9,
 * decisions.md D61). Files dropped anywhere on the panel are uploaded and attached.
 */
export function MilestonePanel({ list, tick, onSave, onError }: Props) {
  const subject = `list://${list.id}`;
  const { attachments, failed, reload } = useSubjectAttachments(subject, tick, onError);
  // Files are taken only once the attachments are read, as Upload and Attach doc are.
  const drop = useFileDrop((files) => void attachFiles(subject, files, reload), !!attachments);
  const notLoadedText = failed ? "Attachments couldn't be loaded; retrying on the next refresh." : "Loading attachments…";
  return (
    <div className="milestone-details" {...drop.handlers}>
      {drop.dragging && <div className="drawer-drop">Drop to attach to {list.name}</div>}
      <div className="milestone-panel">
        <dl className="props">
          <Prop label="Due">
            <DateInput label="Milestone due date" value={list.due_at} onSave={(due_at) => onSave({ due_at })} />
          </Prop>
        </dl>
        <Section title="Description">
          <EditableMarkdown value={list.description ?? ""} onSave={(description) => onSave({ description: description.trim() || null })} />
        </Section>
        <Attachments subject={subject} attachments={attachments} onChanged={reload} onError={onError} emptyText="No attachments. Drop files on this panel, or attach a doc." notLoadedText={notLoadedText} />
      </div>
    </div>
  );
}

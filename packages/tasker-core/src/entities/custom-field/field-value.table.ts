export interface TaskFieldValuesTable {
  task_id: string;
  field_id: string;
  /** Normalised text: canonical number, YYYY-MM-DD or ISO datetime, select option, or text. */
  value: string;
}

export interface ListDTO {
  id: string;
  space: string;
  name: string;
  description: string | null;
  open_tasks?: number;
  /** The folder the list sits in (TASKER-15); absent when it sits directly in its space. */
  folder?: { id: string; name: string };
}

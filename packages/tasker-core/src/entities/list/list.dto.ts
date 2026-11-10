export interface ListDTO {
  id: string;
  space: string;
  name: string;
  description: string | null;
  open_tasks?: number;
}

export interface CommentsTable {
  id: string;
  task_id: string;
  author_id: string;
  kind: string;
  body: string;
  via: string | null;
  created_at: string;
  updated_at: string;
}

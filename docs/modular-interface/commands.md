# Tasker command set

The commands `scaffold-web` registers with the modular interface. Grammar: `NAME positional... key=value...`, quotes group a token, option values may be comma-separated, names are case-insensitive (see [architecture.md](architecture.md) §5). Each command is one file in `packages/scaffold-web/src/commands/`.

Filter options are shared by the task-listing commands and match `query_tasks` / the current `UiFilters`: `list=`, `status=` (names or categories), `assignee=` (`me` allowed), `tags=`, `priority=`, `text=`, `ready=1`, `closed=0` (hide done/cancelled), `subtasks=1` (include subtasks). A panel's filter bar edits these options and the header shows the resulting command.

| Command | Arguments | Shows | Today's equivalent |
| --- | --- | --- | --- |
| `CMDS` | none | Every command with summary and usage (built-in). | none |
| `HELP <name>` | command name | Usage, options and examples of one command (built-in). | none |
| `BOARD <space> [filters]` | space key; filters | Kanban board of a space (or `list=` one list), drag between statuses, quick add at the top. | `view=space`, `mode=board` |
| `TABLE <space> [filters]` | space key; filters | The list/table view with custom-field columns. | `mode=list` |
| `TASK <ref>` | task ref (`TASKER-12`) | Task detail: title, properties, description, checklist, subtasks, dependencies, conversation. | the task drawer |
| `MINE [mode=board\|table] [filters]` | | Tasks assigned to me across spaces. | `view=mine` |
| `ALL [mode=board\|table] [filters]` | | Every open task across spaces, grouped by status category. | `view=all` |
| `ACT [space] [task=<ref>]` | optional space key | The live activity feed, optionally for one space or one task. | `view=activity` |
| `VIEW <name>` | view name, `KEY/name`, or id | A saved view (its filters, in its space's board or table). Editing filters marks the view modified; "Update view" and "Save as" live in the filter bar. | `sv=` |
| `SPACE <key>` | space key | Space settings: details, statuses, custom fields, archive. | `view=settings` |
| `SPACES` | none | The spaces/lists tree with counts, each row a link (`BOARD KEY`, `BOARD KEY list=...`, `SPACE KEY`), plus "new space" and "new list". The sidebar shows the same tree as quick commands; this makes it available as a panel too. | the sidebar |
| `FIND <text>` | free text | Search results across all spaces (text filter over `ALL`, but with the query in the positional so it reads naturally). | the search box |

Link conventions inside these panels (the `prefer` of each `CommandLink`):

- Board cards and table rows → `TASK <ref>`, prefer `float`.
- Task detail: subtasks, dependencies, parent → `TASK <ref>`, prefer `self`; the space/list crumbs → `BOARD`, prefer `float`.
- Activity rows → `TASK <ref>`, prefer `float`.
- `SPACES` rows → prefer `self`.
- `CMDS` rows → prefer `self` (filling the panel is the point).

Ideas, not committed: `NEW <space> [list]` (a standalone quick-add form), `AGENTS` (actors and what they hold), `DEPS <ref>` (dependency graph), `SCREENS` (manage screens as a panel), `NOTES` (a scratch markdown panel). Add rows here when one becomes a task.

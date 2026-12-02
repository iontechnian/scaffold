/**
 * What the MCP layer needs from an opened `Scaffold`: this connection's services and a way to act
 * as a registered persona. Structural, so a `Scaffold<S>` and tasker-core's `TaskerService` facade
 * both fit without either knowing about MCP.
 */
export interface McpHandle<S extends object> {
  readonly services: S;
  /** The same connection acting as an agent persona (`actor` on a tool call), or itself for none. */
  actingAs(personaId: string | undefined | null): Promise<McpHandle<S>>;
}

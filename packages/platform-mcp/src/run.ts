import type { z } from "zod";
import { ScaffoldError } from "@scaffold/platform-core";
import type { McpHandle } from "./mcp-handle.js";
import { serialize } from "./serialize.js";
import { ToolText } from "./tool-text.js";
import { refuseUnknownArguments } from "./strict-input.js";

export interface RunOptions {
  /**
   * The tool's whole input shape (`actor` included), registered with `strictInput`: an argument not
   * in it is refused with `VALIDATION` before the handler runs, instead of being dropped.
   */
  strict?: z.ZodRawShape;
}

/**
 * Builds `run`: resolves the optional per-call `actor` persona, then runs the handler as that identity.
 * The result is serialized as JSON, except a `ToolText`, which is returned as the text it holds.
 * With `options.strict`, unknown arguments are refused first (see `RunOptions`).
 */
export function createRun<S extends object>(svc: McpHandle<S>) {
  return function run<A extends { actor?: string }>(fn: (s: McpHandle<S>, args: Omit<A, "actor">) => Promise<unknown>, options: RunOptions = {}) {
    return async (args: A) => {
      try {
        if (options.strict) refuseUnknownArguments(args, options.strict);
        const { actor, ...rest } = args;
        const result = await fn(await svc.actingAs(actor), rest);
        return { content: [{ type: "text" as const, text: result instanceof ToolText ? result.text : serialize(result) }] };
      } catch (err) {
        const payload =
          err instanceof ScaffoldError
            ? err.toJSON()
            : { error: "INTERNAL", message: err instanceof Error ? err.message : String(err) };
        return { isError: true, content: [{ type: "text" as const, text: serialize(payload) }] };
      }
    };
  };
}

/** The `run` wrapper every tool goes through, for a handle with services `S`. */
export type Run<S extends object> = ReturnType<typeof createRun<S>>;

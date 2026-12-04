import ElkModule, { type ELK } from "elkjs/lib/elk.bundled.js";

let engine: ELK | undefined;

/**
 * The one ELK engine layout uses, created on first use. `elk.bundled.js` runs in the calling thread,
 * with no worker file to serve, so Node and the browser load it the same way and lay out identically
 * (docs/suite/diagram.md §4). It is CommonJS: Node's default import is `module.exports`, which TypeScript
 * types as the module, so the constructor is read from its `default` (set on `module.exports` too).
 */
export function elk(): ELK {
  engine ??= new ElkModule.default();
  return engine;
}

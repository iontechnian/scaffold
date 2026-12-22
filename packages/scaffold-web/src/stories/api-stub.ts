// The `api` module as stories see it (SCAFF-31). Storybook's Vite config (packages/storybook/.storybook/main.ts)
// resolves every import of `src/api` (its index) to this file, so components that call `api` directly
// render without a server. Each call is answered by a handler: the story's own (`parameters.api`, set
// through `setApiHandlers` by the decorator in `.storybook/api-decorator.ts`), else a default from
// `api-defaults.ts`. A call without either rejects with an ApiError naming the missing handler.
// Nothing here imports Storybook, so scaffold-web's own typecheck covers it.
import type { api as realApi, putUpload as realPutUpload } from "../api/index";
import { ApiError } from "../api/client";
import { apiDefaults } from "./api-defaults";

export { ApiError, AuthRequired, forgetStoredToken, RateLimited } from "../api/client";
export type { CollectionChanges } from "../api/collections";
export type * from "../api/types";

type Api = typeof realApi;

/** Answers for the stubbed module: any `api` method, and `putUpload`. Each may return a value or a promise. */
export type ApiHandlers = {
  [K in keyof Api]?: (...args: Parameters<Api[K]>) => Awaited<ReturnType<Api[K]>> | ReturnType<Api[K]>;
} & { putUpload?: (...args: Parameters<typeof realPutUpload>) => ReturnType<typeof realPutUpload> };

let handlers: ApiHandlers = {};
let onCall: (name: string, args: unknown[]) => void = () => {};

/** Replaces the story's handlers (the decorator calls it before each story renders) and the call listener (the Actions panel). */
export function setApiHandlers(next: ApiHandlers, listener?: (name: string, args: unknown[]) => void): void {
  handlers = next;
  if (listener) onCall = listener;
}

/** A call that never settles: a story of a loading state passes it as a handler. */
export const pending = <T>(): Promise<T> => new Promise<T>(() => {});

function call(name: string, args: unknown[]): Promise<unknown> {
  onCall(`api.${name}`, args);
  const handler = (handlers as Record<string, unknown>)[name] ?? (apiDefaults as Record<string, unknown>)[name];
  if (typeof handler !== "function") {
    return Promise.reject(new ApiError(`No story fixture answers api.${name}.`, `Add \`${name}\` to the story's \`parameters.api\` (see src/stories/api-stub.ts).`));
  }
  try {
    return Promise.resolve(handler(...args));
  } catch (err) {
    return Promise.reject(err);
  }
}

export const api = new Proxy({} as Api, {
  get: (_target, name) => (typeof name === "string" ? (...args: unknown[]) => call(name, args) : undefined),
});

export const putUpload: typeof realPutUpload = (...args) => call("putUpload", args) as ReturnType<typeof realPutUpload>;

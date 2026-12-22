import type { Decorator } from "@storybook/react-vite";
import { action } from "storybook/actions";
import { setApiHandlers, type ApiHandlers } from "../../scaffold-web/src/stories/api-stub";

/**
 * Gives the stubbed `api` (scaffold-web's `src/stories/api-stub.ts`, see main.ts) the story's answers,
 * `parameters.api` (merged from the meta and the story; anything unset falls back to the defaults in
 * `api-defaults.ts`), and logs every call in the Actions panel.
 */
export const withApi: Decorator = (Story, { parameters }) => {
  setApiHandlers((parameters.api ?? {}) as ApiHandlers, (name, args) => action(name)(...args));
  return Story();
};

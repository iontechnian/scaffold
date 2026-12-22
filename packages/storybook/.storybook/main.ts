import path from "node:path";
import type { StorybookConfig } from "@storybook/react-vite";
import type { Plugin } from "vite";

const scaffoldWeb = path.resolve(import.meta.dirname, "../../scaffold-web/src");
const realApi = path.join(scaffoldWeb, "api/index.ts");
const stubApi = path.join(scaffoldWeb, "stories/api-stub.ts");

/**
 * Resolves every import of scaffold-web's `src/api` (its index, the module components call `api` through)
 * to `src/stories/api-stub.ts`, whose answers come from fixtures (SCAFF-31). The per-entity modules
 * (`api/github`, `api/runs`, ...) and `api/client` still resolve as usual.
 */
const stubScaffoldApi: Plugin = {
  name: "scaffold-api-stub",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (!importer || path.normalize(importer) === stubApi || !/(^|\/)api(\/index)?(\.[jt]s)?$/.test(source)) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved && path.normalize(resolved.id) === realApi ? stubApi : null;
  },
};

/**
 * Stories live next to their components, in the packages that own them (one `*.stories.tsx` per
 * component), so adding a component adds its story without touching this file.
 */
const config: StorybookConfig = {
  stories: ["../../scaffold-web/src/**/*.stories.tsx", "../../diagram-web/src/**/*.stories.tsx"],
  framework: { name: "@storybook/react-vite", options: {} },
  // Story tests (Vitest in Chromium) with accessibility checks; see vitest.config.ts.
  addons: ["@storybook/addon-vitest", "@storybook/addon-a11y"],
  core: { disableTelemetry: true },
  viteFinal: (vite) => ({ ...vite, plugins: [stubScaffoldApi, ...(vite.plugins ?? [])] }),
};

export default config;

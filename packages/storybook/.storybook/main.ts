import type { StorybookConfig } from "@storybook/react-vite";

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
};

export default config;

import path from "node:path";
import { defineConfig } from "vitest/config";
import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";
import { playwright } from "@vitest/browser-playwright";

/**
 * Story tests: every story is rendered in headless Chromium and its play function and accessibility
 * checks run (`npm run test-stories -w @scaffold/storybook`, or `npx storybook tools test run`).
 * See https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon
 */
export default defineConfig({
  test: {
    projects: [
      {
        extends: true,
        plugins: [storybookTest({ configDir: path.join(import.meta.dirname, ".storybook") })],
        test: {
          name: "storybook",
          browser: { enabled: true, headless: true, provider: playwright({}), instances: [{ browser: "chromium" }] },
        },
      },
    ],
  },
});

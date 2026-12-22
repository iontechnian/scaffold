import type { Preview } from "@storybook/react-vite";
// The app's own stylesheet (which imports diagram-web's), so components look as they do in the app.
import "../../scaffold-web/src/styles.css";
import { withApi } from "./api-decorator";

const preview: Preview = {
  // Components that call `api` get fixture answers instead of a server (SCAFF-31): `parameters.api`.
  decorators: [withApi],
  parameters: {
    layout: "padded",
    controls: { matchers: { date: /_at$/ } },
    // Accessibility checks run with every story test. "todo" reports violations as warnings
    // (in the Accessibility panel and test output) without failing; SCAFF-33 fixes the current
    // ones and switches this to "error".
    a11y: { test: "todo" },
  },
};

export default preview;

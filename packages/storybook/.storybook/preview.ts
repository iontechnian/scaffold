import type { Preview } from "@storybook/react-vite";
// The app's own stylesheet (which imports diagram-web's), so components look as they do in the app.
import "../../scaffold-web/src/styles.css";

const preview: Preview = {
  parameters: {
    layout: "padded",
    controls: { matchers: { date: /_at$/ } },
  },
};

export default preview;

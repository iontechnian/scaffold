import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { defaultFilters } from "../../filters";
import { SECTIONS } from "../../sections";
import { SectionNav } from "./SectionNav";

const meta = {
  title: "Sidebar/SectionNav",
  component: SectionNav,
  decorators: [(Story) => <aside className="sidebar" style={{ width: 260 }}><Story /></aside>],
  args: { route: { view: "all", mode: "board", filters: defaultFilters() }, navigate: fn() },
} satisfies Meta<typeof SectionNav>;
export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The tabs show only with two sections or more; `sections.ts` lists one (Spaces) since SCAFF-6, so today
 * this renders nothing. The story is here so the tabs get one as soon as a second tool adds its section.
 */
export const Sections: Story = {
  play: async ({ canvas }) => {
    if (SECTIONS.length < 2) await expect(canvas.queryByRole("navigation", { name: "Sections" })).toBeNull();
    else await expect(canvas.getByRole("navigation", { name: "Sections" })).toBeVisible();
  },
};

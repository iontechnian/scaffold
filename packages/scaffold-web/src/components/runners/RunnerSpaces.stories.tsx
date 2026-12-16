import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { runner } from "../../stories/fixtures";
import { RunnerSpaces } from "./RunnerSpaces";

const spaces = [
  { key: "WEB", name: "Website" },
  { key: "APP", name: "Mobile app" },
  { key: "OPS", name: "Operations" },
];

const meta = {
  title: "Runners/RunnerSpaces",
  component: RunnerSpaces,
  args: { runner: runner({ spaces: [{ key: "WEB", name: "Website", archived: false }, { key: "OLD", name: "Old site", archived: true }] }), spaces, admin: true, busy: false, onAssign: fn(), onUnassign: fn() },
} satisfies Meta<typeof RunnerSpaces>;
export default meta;
type Story = StoryObj<typeof meta>;

/** An admin unassigns WEB and assigns APP. */
export const Admin: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Unassign WEB" }));
    await expect(args.onUnassign).toHaveBeenCalledWith("WEB");
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Assign a space" }), "APP");
    await expect(args.onAssign).toHaveBeenCalledWith("APP");
  },
};
/** A member sees the spaces, with no controls. */
export const Member: Story = {
  args: { admin: false },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: /Unassign/ })).toBeNull();
    await expect(canvas.queryByRole("combobox")).toBeNull();
  },
};
export const NoSpaces: Story = { args: { runner: runner({ spaces: [] }) } };
/** While a change is in flight, the controls are off. */
export const Busy: Story = {
  args: { busy: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Unassign WEB" })).toBeDisabled();
  },
};

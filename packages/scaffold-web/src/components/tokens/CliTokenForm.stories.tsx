import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn } from "storybook/test";
import { CliTokenForm } from "./CliTokenForm";

const meta = {
  title: "Tokens/CliTokenForm",
  component: CliTokenForm,
  args: { role: "member", busy: false, onCreate: fn(async () => true) },
} satisfies Meta<typeof CliTokenForm>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A member's CLI token is a member's: no role to choose. */
export const Member: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.queryByRole("combobox")).toBeNull();
    await userEvent.type(canvas.getByPlaceholderText("laptop"), "work laptop");
    await userEvent.click(canvas.getByRole("button", { name: /Create CLI token/ }));
    await expect(args.onCreate).toHaveBeenCalledWith({ label: "work laptop", role: "member" });
  },
};

/** An admin's starts as admin and may be lowered to member. */
export const Admin: Story = {
  args: { role: "admin" },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.selectOptions(canvas.getByRole("combobox"), "member");
    await userEvent.click(canvas.getByRole("button", { name: /Create CLI token/ }));
    await expect(args.onCreate).toHaveBeenCalledWith({ label: undefined, role: "member" });
  },
};

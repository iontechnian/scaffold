import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError, pending, session } from "../stories/api-stub";
import { overview } from "../stories/fixtures";
import { SignIn } from "./SignIn";

const meta = {
  title: "App/SignIn",
  component: SignIn,
  parameters: { layout: "fullscreen", api: { signIn: () => overview() } },
  args: { onSignedIn: fn() },
} satisfies Meta<typeof SignIn>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

/** A token is checked with `api.signIn`; when it's accepted the app loads. */
export const SignsIn: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Access token"), "scf_story");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(args.onSignedIn).toHaveBeenCalled());
    // SignIn stored the token for the app; don't leave the story's behind in this browser.
    session.set(null);
  },
};

/** While the check runs the button is disabled. */
export const Checking: Story = {
  parameters: { api: { signIn: () => pending() } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Access token"), "scf_story");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(canvas.getByRole("button", { name: "Sign in" })).toBeDisabled();
  },
};

/** A refused token shows the server's message and leaves the form as it was. */
export const Refused: Story = {
  parameters: { api: { signIn: () => Promise.reject(new ApiError("That access token isn't valid.")) } },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Access token"), "scf_wrong");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(await canvas.findByText("That access token isn't valid.")).toBeVisible();
    await expect(args.onSignedIn).not.toHaveBeenCalled();
  },
};

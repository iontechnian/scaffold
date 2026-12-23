import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor } from "storybook/test";
import { ApiError, AuthRequired, pending, RateLimited } from "../stories/api-stub";
import { signedIn } from "../stories/fixtures";
import { SignIn } from "./SignIn";

const meta = {
  title: "App/SignIn",
  component: SignIn,
  parameters: { layout: "fullscreen", api: { signIn: () => signedIn() } },
  args: { onSignedIn: fn() },
} satisfies Meta<typeof SignIn>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing typed yet: Sign in waits for both fields. */
export const Empty: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Sign in" })).toBeDisabled();
  },
};

/** A username and password go to `api.signIn` (`POST /api/session`); the session it answers loads the app. */
export const SignsIn: Story = {
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Username"), "sam");
    await userEvent.type(canvas.getByLabelText("Password"), "correct horse");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(args.onSignedIn).toHaveBeenCalledWith(expect.objectContaining({ method: "session" })));
  },
};

/** While the server checks, the button says so and is disabled. */
export const Checking: Story = {
  parameters: { api: { signIn: () => pending() } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Username"), "sam");
    await userEvent.type(canvas.getByLabelText("Password"), "correct horse");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(await canvas.findByRole("button", { name: "Signing in…" })).toBeDisabled();
  },
};

/** A wrong username or password shows the server's message and hint, and clears the password. */
export const Refused: Story = {
  parameters: {
    api: { signIn: () => Promise.reject(new AuthRequired("Wrong username or password.", "Check both and try again. If you forgot your password, ask an admin to reset it (`scaffold user reset-password`).")) },
  },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(canvas.getByLabelText("Username"), "sam");
    await userEvent.type(canvas.getByLabelText("Password"), "wrong");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Wrong username or password.");
    await expect(canvas.getByLabelText("Password")).toHaveValue("");
    await expect(canvas.getByLabelText("Username")).toHaveValue("sam");
    await expect(args.onSignedIn).not.toHaveBeenCalled();
  },
};

/** After too many failures the server answers 429 for a while; the page shows how long to wait. */
export const Locked: Story = {
  parameters: {
    api: {
      signIn: () =>
        Promise.reject(new RateLimited("Too many failed sign-in attempts. Try again in 40 s.", "Wait 40 seconds (the Retry-After header) before signing in again; each further failure doubles the wait, up to 15 minutes.", 40)),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Username"), "sam");
    await userEvent.type(canvas.getByLabelText("Password"), "guess");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Try again in 40 s.");
  },
};

/** The server unreachable, or another failure: its message, and the form stays as it was. */
export const ServerError: Story = {
  name: "Server error",
  parameters: { api: { signIn: () => Promise.reject(new ApiError("Service Unavailable")) } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText("Username"), "sam");
    await userEvent.type(canvas.getByLabelText("Password"), "correct horse");
    await userEvent.click(canvas.getByRole("button", { name: "Sign in" }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Service Unavailable");
  },
};

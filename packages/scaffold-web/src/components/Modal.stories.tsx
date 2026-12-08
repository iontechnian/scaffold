import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { ApiError } from "../api";
import { Modal } from "./Modal";

const meta = {
  title: "Shared/Modal",
  component: Modal,
  parameters: { layout: "fullscreen" },
  args: {
    title: "New space",
    fields: [
      { name: "name", label: "Name", placeholder: "Website" },
      { name: "description", label: "Description", multiline: true },
    ],
    onClose: fn(),
    onSubmit: fn(async () => {}),
  },
} satisfies Meta<typeof Modal>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Create: Story = {};

/** Editing something: starting values and another button label. */
export const Rename: Story = {
  args: { title: "Rename folder", fields: [{ name: "name", label: "Name" }], initial: { name: "Release 1" }, submitLabel: "Save" },
};

/** A failed submit shows the error with its hint inside the modal. */
export const SubmitFails: Story = {
  args: {
    onSubmit: fn(async () => {
      throw new ApiError("A space with key WEB already exists.", "Pick another key, or open the existing space.");
    }),
  },
};

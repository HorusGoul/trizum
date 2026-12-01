import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "@trizum/ui/Button";

const meta = {
  title: "Components/Button",
  component: Button,
  parameters: {
    docs: {
      description: {
        component:
          "Full-width action button; pressAction handles async pending state automatically. Use `accent` for the one primary action of a view, `neutral` or `transparent` for secondary actions, `danger` for destructive confirmations, and `input-like` for field-like pickers.",
      },
    },
  },
} satisfies Meta<typeof Button>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "Continue" } };
export const Accent: Story = { args: { children: "Save", color: "accent" } };
export const Danger: Story = { args: { children: "Delete", color: "danger" } };
export const Large: Story = { args: { children: "Continue", color: "accent", size: "lg" } };
export const Small: Story = { args: { children: "Add", color: "neutral", size: "sm" } };
export const Neutral: Story = { args: { children: "Edit", color: "neutral" } };
export const InputLike: Story = { args: { children: "Choose a file", color: "input-like" } };
export const Disabled: Story = { args: { children: "Continue", isDisabled: true } };
export const Pending: Story = { args: { children: "Saving", isPending: true } };
export const Transparent: Story = { args: { children: "Cancel", color: "transparent" } };

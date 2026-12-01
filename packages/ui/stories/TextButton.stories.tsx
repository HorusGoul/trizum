import type { Meta, StoryObj } from "@storybook/react-vite";
import { TextButton } from "@trizum/ui/TextButton";

const meta = {
  title: "Components/TextButton",
  component: TextButton,
  parameters: {
    docs: {
      description: { component: "An action written inline in prose that looks like a link." },
    },
  },
} satisfies Meta<typeof TextButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "Premium settings" } };
export const Disabled: Story = { args: { children: "Premium settings", isDisabled: true } };

import type { Meta, StoryObj } from "@storybook/react-vite";
import { ButtonLink } from "@trizum/ui/ButtonLink";

const meta = {
  title: "Components/ButtonLink",
  component: ButtonLink,
  parameters: {
    docs: {
      description: {
        component:
          "Internal navigation that looks like Button. Takes the same `color` and `size` options.",
      },
    },
  },
} satisfies Meta<typeof ButtonLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "Back to home", href: "#", color: "neutral" } };

export const Accent: Story = {
  args: { children: "Create a party", href: "#", color: "accent", size: "lg" },
};

export const Disabled: Story = {
  args: { children: "Unavailable", href: "#", color: "neutral", isDisabled: true },
};

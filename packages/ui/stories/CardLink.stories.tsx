import type { Meta, StoryObj } from "@storybook/react-vite";
import { CardLink } from "@trizum/ui/CardLink";

const meta = {
  title: "Components/CardLink",
  component: CardLink,
  parameters: {
    docs: {
      description: {
        component: "Card-shaped internal navigation with the same feedback as CardButton.",
      },
    },
  },
} satisfies Meta<typeof CardLink>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "Open details", href: "#" } };
export const Disabled: Story = { args: { children: "Unavailable", href: "#", isDisabled: true } };

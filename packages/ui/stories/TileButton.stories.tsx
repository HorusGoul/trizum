import type { Meta, StoryObj } from "@storybook/react-vite";
import { TileButton } from "@trizum/ui/TileButton";

const meta = {
  title: "Components/TileButton",
  component: TileButton,
  parameters: {
    docs: {
      description: {
        component:
          "Filled control inside a surface with the field radius. Use it for stacked or multi-line content; the caller sets its size and layout.",
      },
    },
  },
} satisfies Meta<typeof TileButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = { args: { children: "Take photo", className: "h-16 w-32" } };

export const InputLike: Story = {
  args: { children: "🏝️", color: "input-like", className: "w-10 text-2xl" },
};

export const Disabled: Story = {
  args: { children: "Upload photo", className: "h-16 w-32", isDisabled: true },
};

import type { Meta, StoryObj } from "@storybook/react-vite";
import { RowButton } from "@trizum/ui/RowButton";
import { RowLink } from "@trizum/ui/RowLink";

const meta = {
  title: "Components/Row",
  component: RowButton,
  parameters: {
    docs: {
      description: {
        component:
          "Pressable regions inside a surface. The surface paints the background; the row adds tint, focus, and pressed feedback.",
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="surface w-80 overflow-hidden rounded-3xl">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof RowButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Action: Story = {
  args: { children: "Why is this taking so long?", className: "p-4" },
};

export const Disabled: Story = {
  args: { children: "Unavailable", className: "p-4", isDisabled: true },
};

export const Navigation: Story = {
  render: () => (
    <RowLink href="#" className="block p-4">
      Open settings
    </RowLink>
  ),
};

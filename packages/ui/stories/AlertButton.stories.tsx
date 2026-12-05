import type { Meta, StoryObj } from "@storybook/react-vite";
import { AlertTitle } from "@trizum/ui/Alert";
import { AlertButton } from "@trizum/ui/AlertButton";
import { Icon } from "@trizum/ui/Icon";

const meta = {
  title: "Components/AlertButton",
  component: AlertButton,
  parameters: {
    docs: {
      description: {
        component: "An Alert the user can press to see the details behind a status.",
      },
    },
  },
} satisfies Meta<typeof AlertButton>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Destructive: Story = {
  args: {
    variant: "destructive",
    children: (
      <>
        <Icon icon="lucide.circle-alert" />
        <AlertTitle>2 issues to fix</AlertTitle>
      </>
    ),
  },
};

export const Warning: Story = {
  args: {
    variant: "warning",
    children: (
      <>
        <Icon icon="lucide.triangle-alert" />
        <AlertTitle>1 thing to review</AlertTitle>
      </>
    ),
  },
};

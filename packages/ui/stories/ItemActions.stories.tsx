import type { Meta, StoryObj } from "@storybook/react-vite";
import { CardButton } from "@trizum/ui/CardButton";
import { ItemActions, type ItemAction } from "@trizum/ui/ItemActions";
import { RowButton } from "@trizum/ui/RowButton";

const actions: ItemAction[] = [
  { key: "pin", icon: "lucide.pin", label: "Pin party", onAction: () => {} },
  { key: "archive", icon: "lucide.archive", label: "Archive party", onAction: () => {} },
  {
    key: "remove",
    icon: "lucide.trash-2",
    label: "Remove",
    tone: "danger",
    onAction: () => {},
  },
];

const meta = {
  title: "Components/ItemActions",
  component: ItemActions,
  parameters: {
    docs: {
      description: {
        component:
          "Secondary actions for a card or row: a three-dot menu on hover or right click with a mouse, always focusable from the keyboard, and a sheet on long press with touch.",
      },
    },
  },
  args: {
    actions,
    label: "Party actions",
    title: "Camping weekend",
    longPressDescription: "Long press for party actions",
  },
} satisfies Meta<typeof ItemActions>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Card: Story = {
  args: {
    placement: "card",
    className: "w-80",
    children: (
      <CardButton>
        <span className="flex flex-col gap-1">
          <span className="text-lg font-semibold">Camping weekend</span>
          <span className="text-sm text-neutral-600 dark:text-neutral-400">Alex, Casey</span>
        </span>
      </CardButton>
    ),
  },
};

export const Row: Story = {
  args: {
    placement: "row",
    className: "surface w-80 overflow-hidden rounded-3xl",
    children: <RowButton className="p-4">Venmo</RowButton>,
  },
};

export const MultiLineRow: Story = {
  args: {
    placement: "row-start",
    className: "surface w-80 overflow-hidden rounded-3xl",
    children: (
      <RowButton className="flex flex-col gap-1 p-4">
        <span className="font-medium">Venmo</span>
        <span className="text-sm text-neutral-600 dark:text-neutral-400">
          Your Venmo username or profile link.
        </span>
      </RowButton>
    ),
  },
};

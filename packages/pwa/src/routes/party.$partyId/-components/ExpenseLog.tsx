import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useNavigate } from "@trizum/router";
import { MenuTrigger } from "react-aria-components";
import { Popover } from "@trizum/ui/Popover";
import { RowButton } from "@trizum/ui/RowButton";
import { useRef, useState } from "react";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { usePartyPaginatedExpenses } from "#src/hooks/usePartyPaginatedExpenses.js";
import { useCurrentParty } from "#src/hooks/useParty.js";
import {
  BLANK_EXPENSE_TEMPLATE_SYMBOL,
  shouldOpenExpenseTemplatePicker,
} from "#src/models/expenseTemplate.ts";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { Menu, MenuItem } from "@trizum/ui/Menu";
import {
  ModalSheet,
  ModalSheetActions,
  ModalSheetContent,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";
import { cn } from "@trizum/ui/utils";
import { VirtualizedExpenseList } from "./VirtualizedExpenseList.js";

export function ExpenseLog() {
  const { party, dev, setParticipantDetails } = useCurrentParty();
  const { expenses, hasNext, isLoadingNext, loadNext } = usePartyPaginatedExpenses(party.id);

  const {
    currentParticipant: participant,
    viewingParticipant,
    personalMode,
  } = useViewingParticipant();

  const action = useRef<HTMLDivElement>(null);
  const reversal = useRef(0);

  // Measure from the last change of direction. Ignore rubber-banding and
  // small reversals so the button doesn't flicker as a fling settles.
  function onListScroll(list: HTMLDivElement) {
    const button = action.current;

    if (!button) return;
    const end = Math.max(0, list.scrollHeight - list.clientHeight);
    const top = Math.max(0, Math.min(list.scrollTop, end));
    const hidden = button.hasAttribute("data-collapsed");
    // Measuring virtual rows can move the end up without a user scrolling back.
    reversal.current = hidden
      ? Math.min(end, Math.max(top, reversal.current))
      : Math.min(top, reversal.current);

    const collapse =
      top > 3 && (hidden ? reversal.current - top < 12 : top - reversal.current >= 18);

    if (collapse !== hidden) {
      reversal.current = top;
      button.toggleAttribute("data-collapsed", collapse);
    }
  }

  const navigate = useNavigate();
  const [isAddExpenseSheetOpen, setIsAddExpenseSheetOpen] = useState(false);

  const templates = Object.values(party.expenseTemplates ?? {}).sort((left, right) =>
    left.name.localeCompare(right.name),
  );

  const onlyUseCustomTemplates = Boolean(
    party.onlyUseCustomExpenseTemplates && templates.length > 0,
  );

  function openExpenseEditor(templateId?: string) {
    setIsAddExpenseSheetOpen(false);
    void navigate({
      to: "/party/$partyId/add",
      params: { partyId: party.id },
      search: templateId ? { template: templateId } : {},
    });
  }

  function onAddExpensePress() {
    if (
      shouldOpenExpenseTemplatePicker({
        alwaysUseDefaultTemplate: participant.alwaysUseDefaultExpenseTemplate ?? false,
        customTemplateCount: templates.length,
        onlyUseCustomTemplates,
      })
    ) {
      setIsAddExpenseSheetOpen(true);

      return;
    }

    const shouldUseDefaultTemplate =
      participant.alwaysUseDefaultExpenseTemplate || onlyUseCustomTemplates;

    const defaultTemplateId = shouldUseDefaultTemplate ? party.defaultExpenseTemplateId : undefined;

    const hasDefaultTemplate = Boolean(
      defaultTemplateId && party.expenseTemplates?.[defaultTemplateId],
    );

    const fallbackTemplateId = onlyUseCustomTemplates ? templates[0]?.id : undefined;
    openExpenseEditor(hasDefaultTemplate ? defaultTemplateId : fallbackTemplateId);
  }

  function toggleAlwaysUseDefaultTemplate() {
    setParticipantDetails(participant.id, {
      alwaysUseDefaultExpenseTemplate: !participant.alwaysUseDefaultExpenseTemplate,
    });
    trackEvent(
      participant.alwaysUseDefaultExpenseTemplate
        ? "expense_template_shortcut_disabled"
        : "expense_template_shortcut_enabled",
    );
  }

  const filteredExpenses = expenses.filter((expense) => {
    if (personalMode) {
      if (expense.paidBy[viewingParticipant.id]) {
        return true;
      }

      if (expense.shares[viewingParticipant.id]) {
        return true;
      }

      return false;
    }

    return true;
  });

  return (
    <>
      <div className="px-safe-or-4 relative container flex min-h-0 flex-1 flex-col">
        <div
          ref={action}
          className="expense-add-action right-safe-or-4 ease-out-strong absolute bottom-[calc(var(--navigation-bottom)+0.875rem)] z-10 origin-[50%_125%] transition-[transform,opacity] duration-200 focus-within:pointer-events-auto! focus-within:transform-none! focus-within:opacity-100! data-[collapsed]:pointer-events-none data-[collapsed]:opacity-0 motion-safe:data-[collapsed]:transform-[scale(0.18)]"
        >
          <IconButton
            aria-label={t`Add an expense`}
            icon="lucide.plus"
            color="accent"
            className="shadow-raised size-14"
            iconClassName="size-7"
            onPress={onAddExpensePress}
          />
        </div>
        <VirtualizedExpenseList
          expenses={filteredExpenses}
          partyId={party.id}
          hasNext={hasNext}
          isLoadingNext={isLoadingNext}
          loadNext={loadNext}
          onScroll={onListScroll}
        />
      </div>

      <ModalSheet isOpen={isAddExpenseSheetOpen} onOpenChange={setIsAddExpenseSheetOpen}>
        <ModalSheetHeader>
          <ModalSheetSection className="flex items-center gap-3">
            <ModalSheetTitle className="min-w-0 flex-1">
              <Trans>Add an expense</Trans>
            </ModalSheetTitle>

            <MenuTrigger>
              <IconButton
                icon="lucide.ellipsis-vertical"
                aria-label={t`Expense template options`}
              />
              <Popover placement="top end" offset={8}>
                <Menu className="min-w-72">
                  <MenuItem onAction={toggleAlwaysUseDefaultTemplate}>
                    <Icon icon="lucide.fast-forward" width={20} height={20} className="mr-3" />
                    <div className="mr-3 flex flex-1 flex-col">
                      <span className="leading-none">
                        <Trans>Always use default template</Trans>
                      </span>
                      <span className="mt-2 text-sm leading-snug opacity-80">
                        <Trans>Skip this picker next time</Trans>
                      </span>
                    </div>
                    <span
                      aria-hidden="true"
                      className={cn(
                        "inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors",
                        participant.alwaysUseDefaultExpenseTemplate
                          ? "bg-accent-500 dark:bg-accent-400"
                          : "bg-neutral-200 dark:bg-neutral-700",
                      )}
                    >
                      <span
                        className={cn(
                          "block size-5 rounded-full bg-white shadow-sm transition-transform",
                          participant.alwaysUseDefaultExpenseTemplate && "translate-x-5",
                        )}
                      />
                    </span>
                  </MenuItem>

                  <MenuItem
                    href={{
                      to: "/party/$partyId/settings/expense-templates",
                      params: { partyId: party.id },
                    }}
                  >
                    <Icon icon="lucide.settings" width={20} height={20} className="mr-3" />
                    <span className="leading-none">
                      <Trans>Manage expense templates</Trans>
                    </span>
                  </MenuItem>

                  {import.meta.env.DEV ? (
                    <MenuItem menuAction={dev.createTestExpenses}>
                      <Icon
                        icon="lucide.test-tube-diagonal"
                        width={20}
                        height={20}
                        className="mr-3"
                      />
                      <span className="leading-none">
                        <Trans>[DEV] Create expenses</Trans>
                      </span>
                    </MenuItem>
                  ) : null}
                </Menu>
              </Popover>
            </MenuTrigger>
          </ModalSheetSection>
        </ModalSheetHeader>

        <ModalSheetContent>
          <ModalSheetActions className="pb-2">
            {onlyUseCustomTemplates ? null : (
              <ExpenseTemplateSheetAction
                symbol={BLANK_EXPENSE_TEMPLATE_SYMBOL}
                name={t`Blank`}
                description={t`Start with empty expense values`}
                onPress={() => openExpenseEditor()}
              />
            )}

            {templates.map((template) => (
              <ExpenseTemplateSheetAction
                key={template.id}
                symbol={template.symbol}
                name={template.name}
                description={template.expenseName || t`Expense template`}
                onPress={() => openExpenseEditor(template.id)}
              />
            ))}
          </ModalSheetActions>
        </ModalSheetContent>
      </ModalSheet>
    </>
  );
}

function ExpenseTemplateSheetAction({
  description,
  name,
  onPress,
  symbol,
}: {
  description: string;
  name: string;
  onPress: () => void;
  symbol: string;
}) {
  return (
    <RowButton
      onPress={onPress}
      className="px-safe-or-4 sm:px-safe-or-5 grid min-h-16 grid-cols-[2.5rem_minmax(0,1fr)] items-center gap-x-3 rounded-3xl py-3"
    >
      <span
        aria-hidden="true"
        className="flex size-10 items-center justify-center rounded-full bg-neutral-100 text-xl dark:bg-neutral-800"
      >
        {symbol}
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="truncate font-medium text-neutral-950 dark:text-neutral-50">{name}</span>
        <span className="truncate text-sm text-neutral-600 dark:text-neutral-400">
          {description}
        </span>
      </span>
    </RowButton>
  );
}

import { trackEvent } from "#src/lib/analytics.ts";

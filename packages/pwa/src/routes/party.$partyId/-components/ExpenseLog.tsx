import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useNavigate } from "@trizum/router";
import { MenuTrigger } from "react-aria-components";
import { Popover } from "@trizum/ui/Popover";
import { Button } from "@trizum/ui/Button";
import { ProfileGroup, ProfileRow } from "#src/components/profile/ProfileLayout.tsx";
import { dismissPartyEntryToast } from "#src/lib/partyEntryToast.ts";
import { RowButton } from "@trizum/ui/RowButton";
import { useEffect, useRef, useState } from "react";
import { animate, m, useMotionValue, useTransform } from "motion/react";
import { useMediaQuery } from "@trizum/ui/useMediaQuery";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { usePartyPaginatedExpenses } from "#src/hooks/usePartyPaginatedExpenses.js";
import { isOnlyActiveParticipant } from "#src/models/party.ts";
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

// One button height of native scrolling takes the action into the bar.
const buttonTravel = 56;

function useAddButtonMotion(isEmpty: boolean) {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const distance = useMotionValue(0);
  const previousTop = useRef(0);
  const hidden = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const scale = useTransform(distance, [0, buttonTravel], [1, 0.18]);
  const opacity = useTransform(distance, [0, 14, buttonTravel], [1, 1, 0]);
  const pointerEvents = useTransform(distance, (value) => (value > 14 ? "none" : "auto"));

  useEffect(() => () => clearTimeout(settleTimer.current), []);

  useEffect(() => {
    // The empty log has no list scroll events to reveal a hidden action.
    if (!isEmpty) return;
    clearTimeout(settleTimer.current);
    previousTop.current = 0;
    hidden.current = false;
    distance.jump(0);
  }, [distance, isEmpty]);

  function settle() {
    const current = distance.get();
    // Require a little more travel to hide than to bring the action back.
    hidden.current = hidden.current ? current > buttonTravel - 12 : current >= 18;
    const target = hidden.current ? buttonTravel : 0;

    if (current === target) return;

    if (reducedMotion) distance.jump(target);
    else animate(distance, target, { type: "spring", stiffness: 440, damping: 42 });
  }

  function onScrollEnd() {
    // A wheel or trackpad can send a separate scrollend for every delta.
    // Wait for a gap so a burst never fights the release spring.
    clearTimeout(settleTimer.current);
    const current = distance.get();

    if (current > 0 && current < buttonTravel) {
      settleTimer.current = setTimeout(settle, 80);
    }
  }

  function onListScroll(list: HTMLDivElement) {
    // Clamp both samples to the current bounds. Virtual row measurement can
    // shorten the list, which must not look like a reversal at the bottom.
    const end = Math.max(0, list.scrollHeight - list.clientHeight);
    const top = Math.max(0, Math.min(list.scrollTop, end));
    const previous = Math.min(previousTop.current, end);
    const delta = top - previous;
    previousTop.current = top;

    if (!delta && top) return;

    clearTimeout(settleTimer.current);
    distance.stop();
    // A short scroll can settle fully hidden near the top. Spread the reveal
    // over the remaining scroll distance so the last pixel never causes a jump.
    const current = distance.get();
    const travel = delta < 0 && current > previous ? current * (top / previous) : current + delta;
    const next = top === 0 ? 0 : Math.max(0, Math.min(buttonTravel, travel));
    distance.set(next);

    if (next === 0 || next === buttonTravel) hidden.current = next === buttonTravel;

    // Older WebViews don't dispatch scrollend.
    if (!("onscrollend" in list)) onScrollEnd();
  }

  return {
    style: { scale: reducedMotion ? 1 : scale, opacity, pointerEvents },
    onListScroll,
    onScrollEnd,
  };
}

export function ExpenseLog({ onInvite }: { onInvite: () => void }) {
  const { party, dev, setParticipantDetails } = useCurrentParty();

  const { expenses, isEmpty, hasNext, isLoadingNext, loadNext } = usePartyPaginatedExpenses(
    party.id,
  );

  const {
    currentParticipant: participant,
    viewingParticipant,
    personalMode,
  } = useViewingParticipant();

  const isSolo = isEmpty && isOnlyActiveParticipant(party, participant.id);

  const { style, onListScroll, onScrollEnd } = useAddButtonMotion(isEmpty);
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
      state: (state) => ({ ...state, expenseAddOpenedFromLog: true }),
      search: templateId ? { template: templateId } : {},
    });
  }

  function onAddExpensePress() {
    if (isEmpty) dismissPartyEntryToast();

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

  return (
    <>
      <div className="px-safe-or-4 relative container flex min-h-0 flex-1 flex-col">
        <m.div
          style={style}
          className="expense-add-action right-safe-or-4 absolute bottom-[calc(var(--navigation-bottom)+0.875rem)] z-10 origin-[50%_125%] has-[:focus-visible]:pointer-events-auto! has-[:focus-visible]:transform-none! has-[:focus-visible]:opacity-100!"
        >
          <Button
            aria-label={t`Add an expense`}
            color="accent"
            className={cn(
              "shadow-raised h-14",
              isEmpty
                ? "gap-2 bg-accent-600 pr-3.5 pl-5 font-semibold data-[hovered]:bg-accent-700 dark:bg-accent-600"
                : "w-14",
            )}
            onPress={onAddExpensePress}
          >
            {isEmpty && <Trans>Add an expense</Trans>}
            <Icon icon="lucide.plus" className="size-7" />
          </Button>
        </m.div>
        {isEmpty ? (
          <div className="navigation-scroll no-scrollbar min-h-0 flex-1 scroll-pb-[calc(var(--navigation-bottom)+5rem)] overflow-y-auto overscroll-y-contain pt-(--navigation-top) pb-[calc(var(--navigation-bottom)+5.5rem)]">
            <div className="mx-auto max-w-md">
              <div className="px-1 pt-6 pb-5">
                <h2 className="text-2xl font-bold tracking-tight">
                  {isSolo ? (
                    <Trans>You’re the only participant</Trans>
                  ) : (
                    <Trans>No expenses yet</Trans>
                  )}
                </h2>
                <p className="mt-2 text-pretty text-neutral-600 dark:text-neutral-400">
                  {isSolo ? (
                    <Trans>
                      You can log expenses on your own. Add someone else to split a bill.
                    </Trans>
                  ) : (
                    <Trans>
                      Splitting dinner? Enter the total, choose who paid and select everyone who
                      ate.
                    </Trans>
                  )}
                </p>
              </div>
              <ProfileGroup>
                {isSolo && (
                  <ProfileRow
                    icon="lucide.users"
                    title={t`Add participants`}
                    href={{
                      to: "/party/$partyId/settings/participants",
                      params: { partyId: party.id },
                    }}
                  />
                )}
                <ProfileRow
                  icon="lucide.share"
                  title={t`Invite friends`}
                  description={t`Share a link or QR code`}
                  onPress={onInvite}
                />
                <ProfileRow
                  icon="lucide.settings"
                  title={t`Party settings`}
                  description={t`Edit names or expense templates`}
                  href={{ to: "/party/$partyId/settings", params: { partyId: party.id } }}
                />
              </ProfileGroup>
            </div>
          </div>
        ) : (
          <VirtualizedExpenseList
            expenses={expenses}
            personalParticipantId={personalMode ? viewingParticipant.id : undefined}
            partyId={party.id}
            hasNext={hasNext}
            isLoadingNext={isLoadingNext}
            loadNext={loadNext}
            onScroll={onListScroll}
            onScrollEnd={onScrollEnd}
          />
        )}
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
                          "block size-5 rounded-full bg-white shadow-compact transition-transform",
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

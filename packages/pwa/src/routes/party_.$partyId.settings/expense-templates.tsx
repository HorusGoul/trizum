import { partySettingsParent } from "#src/lib/routeParents.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute } from "@trizum/router";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { RowLink } from "@trizum/ui/RowLink";
import { useId, useState } from "react";
import { toast } from "sonner";
import { useParty } from "#src/hooks/useParty.ts";
import { useCurrentParticipant } from "#src/hooks/useCurrentParticipant.ts";
import {
  BLANK_EXPENSE_TEMPLATE_SYMBOL,
  MAX_EXPENSE_TEMPLATES,
} from "#src/models/expenseTemplate.ts";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { AppSelect, SelectItem } from "@trizum/ui/Select";
import { SwitchField } from "@trizum/ui/SwitchField";
import { OnlyUseCustomTemplatesSheet } from "./-components/OnlyUseCustomTemplatesSheet.tsx";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import { Chevron, ProfileGroup } from "#src/components/profile/ProfileLayout.tsx";

export const Route = createFileRoute("/party_/$partyId/settings/expense-templates")({
  parent: partySettingsParent,
  component: ExpenseTemplatesSettings,
});

interface DefaultTemplateOption {
  id: string;
  label: string;
  symbol: string;
}

const BLANK_TEMPLATE_ID = "blank";

function announceTemplateLimit() {
  toast(t`You can create up to ${MAX_EXPENSE_TEMPLATES} custom templates.`);
}

function ExpenseTemplatesSettings() {
  const { partyId } = Route.useParams();
  const { t: translate, i18n } = useLingui();

  const {
    party,
    setDefaultExpenseTemplate,
    setOnlyUseCustomExpenseTemplates,
    setParticipantDetails,
  } = useParty(partyId);

  const participant = useCurrentParticipant();
  const personalDescription = useId();
  const partyDescription = useId();
  const [isOnlyCustomTemplatesSheetOpen, setIsOnlyCustomTemplatesSheetOpen] = useState(false);

  const templates = Object.values(party.expenseTemplates ?? {}).sort((left, right) =>
    left.name.localeCompare(right.name, i18n.locale),
  );

  const templateCount = templates.length;
  const onlyUseCustomTemplates = Boolean(party.onlyUseCustomExpenseTemplates && templateCount > 0);

  const customTemplateOptions = templates.map((template) => ({
    id: template.id,
    label: template.name,
    symbol: template.symbol,
  }));

  const defaultOptions: DefaultTemplateOption[] = onlyUseCustomTemplates
    ? customTemplateOptions
    : [
        {
          id: BLANK_TEMPLATE_ID,
          label: translate`Blank`,
          symbol: BLANK_EXPENSE_TEMPLATE_SYMBOL,
        },
        ...customTemplateOptions,
      ];

  const configuredDefaultTemplate = party.defaultExpenseTemplateId
    ? party.expenseTemplates?.[party.defaultExpenseTemplateId]
    : undefined;

  const selectedDefaultId = configuredDefaultTemplate
    ? configuredDefaultTemplate.id
    : onlyUseCustomTemplates
      ? templates[0]!.id
      : BLANK_TEMPLATE_ID;

  const canAddTemplate = templateCount < MAX_EXPENSE_TEMPLATES;

  function changeOnlyUseCustomTemplates(isSelected: boolean) {
    if (!isSelected) {
      setOnlyUseCustomExpenseTemplates(false);
      trackEvent("custom_templates_only_disabled");

      return;
    }

    const firstTemplate = templates[0];

    if (!firstTemplate) {
      return;
    }

    if (configuredDefaultTemplate) {
      setOnlyUseCustomExpenseTemplates(true, firstTemplate.id);
      trackEvent("custom_templates_only_enabled");

      return;
    }

    setIsOnlyCustomTemplatesSheetOpen(true);
  }

  function confirmOnlyUseCustomTemplates() {
    const firstTemplate = templates[0];

    if (firstTemplate) {
      setOnlyUseCustomExpenseTemplates(true, firstTemplate.id);
      trackEvent("custom_templates_only_enabled");
    }

    setIsOnlyCustomTemplatesSheetOpen(false);
  }

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`Expense templates`}>
        {canAddTemplate ? (
          <ButtonLink
            href={{
              to: "/party/$partyId/settings/expense-templates/$templateId",
              params: { partyId, templateId: "new" },
            }}
            aria-label={t`Add`}
            className="size-12 shrink-0 p-0"
          >
            <Icon icon="lucide.plus" className="size-6" />
          </ButtonLink>
        ) : (
          <IconButton
            icon="lucide.plus"
            aria-label={t`Add`}
            className="size-12 shrink-0"
            onPress={announceTemplateLimit}
          />
        )}
      </ScreenHeader>

      <main className="px-safe-or-3.5 pb-safe-offset-8 container flex flex-col gap-5 pt-1">
        <ProfileGroup
          title={
            <span className="flex items-center justify-between gap-2">
              <Trans>Custom templates</Trans>
              <span className="shrink-0 tabular-nums">
                {templateCount} / {MAX_EXPENSE_TEMPLATES}
              </span>
            </span>
          }
        >
          {templates.length === 0 && (
            <div className="flex items-center gap-3 p-4">
              <Icon
                icon="lucide.layout-template"
                className="size-6 shrink-0 text-neutral-500 dark:text-neutral-400"
              />
              <div>
                <p className="font-medium">
                  <Trans>No custom templates yet</Trans>
                </p>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  <Trans>Create one to prefill common expense details and splits.</Trans>
                </p>
              </div>
            </div>
          )}
          {templates.map((template) => (
            <RowLink
              key={template.id}
              href={{
                to: "/party/$partyId/settings/expense-templates/$templateId",
                params: { partyId, templateId: template.id },
              }}
              className="flex min-h-14 items-center gap-3 px-4 py-2.5"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none grid size-9 shrink-0 place-items-center rounded-full bg-neutral-100 text-xl dark:bg-neutral-800"
              >
                {template.symbol}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium [overflow-wrap:anywhere]">{template.name}</span>
                {selectedDefaultId === template.id && (
                  <span className="text-sm text-neutral-600 dark:text-neutral-400">
                    <Trans>Default</Trans>
                  </span>
                )}
              </span>
              <Chevron />
            </RowLink>
          ))}
        </ProfileGroup>

        <ProfileGroup title={t`Party`}>
          <AppSelect<DefaultTemplateOption>
            className="px-4 py-4"
            label={t`Default template`}
            items={defaultOptions}
            selectedKey={selectedDefaultId}
            onSelectionChange={(key) => {
              const templateId = String(key);
              setDefaultExpenseTemplate(templateId === BLANK_TEMPLATE_ID ? undefined : templateId);

              if (templateId !== selectedDefaultId) trackEvent("expense_template_default_changed");
            }}
          >
            {(option) => (
              <SelectItem key={option.id} value={option} textValue={option.label}>
                <span className="mr-2 text-base">{option.symbol}</span>
                {option.label}
              </SelectItem>
            )}
          </AppSelect>
          <SwitchField
            className="relative min-h-14 px-4 py-3"
            aria-label={t`Only use custom templates`}
            aria-describedby={partyDescription}
            label={
              <span className="text-base leading-tight">
                <Trans>Only use custom templates</Trans>
              </span>
            }
            description={
              <span id={partyDescription}>
                {templateCount > 0 ? (
                  <Trans>Hide the blank option when adding an expense.</Trans>
                ) : (
                  <Trans>Create a custom template to enable this setting.</Trans>
                )}
              </span>
            }
            isDisabled={templateCount === 0}
            isSelected={onlyUseCustomTemplates}
            onChange={changeOnlyUseCustomTemplates}
          />
        </ProfileGroup>

        <ProfileGroup title={t`Personal`}>
          <SwitchField
            className="relative min-h-14 px-4 py-3"
            aria-label={t`Always use default template`}
            aria-describedby={personalDescription}
            label={
              <span className="text-base leading-tight">
                <Trans>Always use default template</Trans>
              </span>
            }
            description={
              <span id={personalDescription}>
                <Trans>Skip the template picker when you add an expense.</Trans>
              </span>
            }
            isSelected={participant.alwaysUseDefaultExpenseTemplate ?? false}
            onChange={(isSelected) => {
              setParticipantDetails(participant.id, {
                alwaysUseDefaultExpenseTemplate: isSelected,
              });
              trackEvent(
                isSelected
                  ? "expense_template_shortcut_enabled"
                  : "expense_template_shortcut_disabled",
              );
            }}
          />
        </ProfileGroup>
      </main>

      <OnlyUseCustomTemplatesSheet
        isOpen={isOnlyCustomTemplatesSheetOpen}
        onConfirm={confirmOnlyUseCustomTemplates}
        onOpenChange={setIsOnlyCustomTemplatesSheetOpen}
        templateName={templates[0]?.name ?? ""}
      />
    </div>
  );
}

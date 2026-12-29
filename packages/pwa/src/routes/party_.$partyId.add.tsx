import { requestExpenseReveal } from "#src/lib/expenseLogReturn.ts";
import { partyParent } from "#src/lib/routeParents.ts";
import { loadDuplicateExpense } from "#src/lib/duplicateExpense.ts";
import { createExpenseFromEditorValues } from "#src/lib/expenseEditor.ts";
import {
  expenseEditorSearchSchema,
  optionalNonemptySearchTextSchema,
} from "#src/lib/routerSearch.ts";
import { getFailureMessage } from "#src/lib/failureMessage.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { createFileRoute, redirect, useLocation, useNavigate, useRouter } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { getLogger } from "#src/lib/log.ts";
import { toast } from "sonner";
import { guardParticipatingInParty } from "#src/lib/guards.js";
import { useCurrentParticipant } from "#src/hooks/useCurrentParticipant.js";
import { useCurrentParty } from "#src/hooks/useParty.js";
import { ExpenseEditor, type ExpenseEditorFormValues } from "#src/components/ExpenseEditor.js";
import { RouteMediaGallery } from "#src/components/RouteMediaGallery.tsx";
import { useRouteCalculator } from "#src/components/useRouteCalculator.ts";
import { useRouteMediaGallery } from "#src/components/useRouteMediaGallery.ts";
import { useState } from "react";
import { resolveExpenseTemplateValues } from "#src/models/expenseTemplate.ts";
import { useAdvertising } from "#src/lib/advertising/AdvertisingContext.ts";
import { getLatestExchangeRates } from "#src/lib/exchangeRates.ts";

interface AddExpenseSearchParams {
  calculator?: string;
  media?: number;
  template?: string;
  duplicate?: string;
}

const logger = getLogger("routes", "AddExpense");

export const Route = createFileRoute("/party_/$partyId/add")({
  parent: partyParent,
  component: AddExpense,
  pendingComponent: PartyPendingComponent,

  validateSearch: (search): AddExpenseSearchParams => {
    return expenseEditorSearchSchema
      .extend({
        template: optionalNonemptySearchTextSchema,
        duplicate: optionalNonemptySearchTextSchema,
      })
      .parse(search);
  },

  loaderDeps: ({ search }) => ({ template: search.template, duplicate: search.duplicate }),
  async loader({ context, params, location, deps }) {
    const { party } = await guardParticipatingInParty(params.partyId, context, location);

    if (deps.duplicate) {
      const duplicate = await loadDuplicateExpense(context.repo, party, deps.duplicate);

      if (!duplicate) {
        throw redirect({
          to: "/party/$partyId",
          params,
          search: { tab: "expenses" },
          replace: true,
        });
      }

      return { duplicate };
    }

    const template = deps.template ? party.expenseTemplates?.[deps.template] : undefined;

    const exchangeRates =
      template?.currency &&
      template.currency !== party.currency &&
      template.exchangeRateMode !== "fixed"
        ? await getLatestExchangeRates(party.currency)
        : undefined;

    return { exchangeRates };
  },
});

function AddExpense() {
  const { party, partyId, addExpenseToParty } = useCurrentParty();
  const search = Route.useSearch();
  const { exchangeRates, duplicate } = Route.useLoaderData();
  const navigate = useNavigate({ from: Route.fullPath });
  const router = useRouter();
  const currentLocation = useLocation();
  const participant = useCurrentParticipant();
  const { presentInterstitialOpportunity } = useAdvertising();

  function mergeSearchOptions<TOptions extends { search: Partial<AddExpenseSearchParams> }>(
    options: TOptions,
  ) {
    return {
      ...options,
      search: {
        ...search,
        ...options.search,
      },
    };
  }

  const { galleryIndex, openGallery, closeGallery, onIndexChange } = useRouteMediaGallery({
    mediaIndex: search.media,
    currentLocation,
    buildLocation: (options) =>
      router.buildLocation({ ...mergeSearchOptions(options), from: Route.fullPath }),
    navigate: (options) => void navigate(mergeSearchOptions(options)),
    history: router.history,
  });

  const { activeCalculatorId, openCalculator, closeCalculator } = useRouteCalculator({
    calculatorId: search.calculator,
    currentLocation,
    buildLocation: (options) =>
      router.buildLocation({ ...mergeSearchOptions(options), from: Route.fullPath }),
    navigate: (options) => void navigate(mergeSearchOptions(options)),
    history: router.history,
  });

  const [initialExpense] = useState(() => {
    if (duplicate) return { defaultValues: duplicate, source: "duplicate" };

    // Custom-only affects the picker; direct add URLs intentionally fall back to Blank.
    return {
      defaultValues: resolveExpenseTemplateValues({
        currentParticipantId: participant.id,
        now: new Date(),
        party,
        templateId: search.template,
        exchangeRates,
      }),
      source: search.template && party.expenseTemplates?.[search.template] ? "template" : "blank",
    };
  });

  const [photos, setPhotos] = useState<string[]>(initialExpense.defaultValues.photos);

  async function onCreateExpense(values: ExpenseEditorFormValues) {
    try {
      toast.loading(t`Adding expense...`, {
        id: "add-expense",
        // Sonner merges live notifications. Drop any previous Open expense action.
        action: null,
      });

      const expense = await addExpenseToParty(createExpenseFromEditorValues(values));

      trackEvent("expense_created");

      if (initialExpense.source === "template") trackEvent("expense_template_used");

      if (requestExpenseReveal(currentLocation.state, partyId, expense.id)) {
        router.back();
      } else {
        await navigate({
          to: "/party/$partyId/expense/$expenseId",
          replace: true,
          params: {
            partyId,
            expenseId: expense.id,
          },
        });
      }

      requestAnimationFrame(() => presentInterstitialOpportunity());

      toast.success(t`Expense added`, {
        id: "add-expense",
      });
    } catch (error) {
      logger.error("Failed to add expense", { error });
      toast.error(t`Failed to add expense`, {
        id: "add-expense",
        description: getFailureMessage(error),
      });
    }
  }

  return (
    <>
      <ExpenseEditor
        mode="create"
        isPrefilled={initialExpense.source !== "blank"}
        title={t`New expense`}
        onSubmit={onCreateExpense}
        onChange={(_prev, current) => setPhotos(current.photos)}
        defaultValues={initialExpense.defaultValues}
        activeCalculatorId={activeCalculatorId}
        onCloseCalculator={closeCalculator}
        onOpenCalculator={openCalculator}
        onViewPhoto={openGallery}
      />
      <RouteMediaGallery
        photoIds={photos}
        galleryIndex={galleryIndex}
        onIndexChange={onIndexChange}
        onClose={closeGallery}
      />
    </>
  );
}

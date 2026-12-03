import { partyParent } from "#src/lib/routeParents.ts";
import { getExpenseConversionFields } from "#src/lib/currencyConversion.ts";
import {
  expenseEditorSearchSchema,
  optionalNonemptySearchTextSchema,
} from "#src/lib/routerSearch.ts";
import { getFailureMessage } from "#src/lib/failureMessage.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { createFileRoute, useLocation, useNavigate, useRouter } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";

import { type Expense } from "#src/models/expense.js";
import { convertToUnits } from "#src/lib/expenses.js";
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
}

const logger = getLogger("routes", "AddExpense");

export const Route = createFileRoute("/party_/$partyId/add")({
  parent: partyParent,
  component: AddExpense,
  pendingComponent: PartyPendingComponent,

  validateSearch: (search): AddExpenseSearchParams => {
    return expenseEditorSearchSchema
      .extend({ template: optionalNonemptySearchTextSchema })
      .parse(search);
  },

  loaderDeps: ({ search }) => ({ template: search.template }),
  async loader({ context, params, location, deps }) {
    const { party } = await guardParticipatingInParty(params.partyId, context, location);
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
  const { exchangeRates } = Route.useLoaderData();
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

  // Track photos for gallery - updates when form changes
  const [photos, setPhotos] = useState<string[]>([]);

  // Custom-only affects the picker; direct add URLs intentionally fall back to Blank.
  const [initialExpense] = useState(() => ({
    defaultValues: resolveExpenseTemplateValues({
      currentParticipantId: participant.id,
      now: new Date(),
      party,
      templateId: search.template,
      exchangeRates,
    }),
    isPrefilled: Boolean(search.template && party.expenseTemplates?.[search.template]),
  }));

  async function onCreateExpense(values: ExpenseEditorFormValues) {
    try {
      // Create shares based on the form values
      const shares: Expense["shares"] = {};

      // Use the shares directly from the form
      Object.entries(values.shares).forEach(([participantId, share]) => {
        shares[participantId] = share;
      });

      toast.loading(t`Adding expense...`, {
        id: "add-expense",
      });

      const expense = await addExpenseToParty({
        name: values.name,
        paidAt: values.paidAt,
        paidBy: { [values.paidBy]: convertToUnits(values.amount) },
        ...getExpenseConversionFields(values),
        shares,
        photos: values.photos,
      });

      trackEvent("expense_created");

      if (initialExpense.isPrefilled) trackEvent("expense_template_used");
      await navigate({
        to: "/party/$partyId/expense/$expenseId",
        replace: true,
        params: {
          partyId,
          expenseId: expense.id,
        },
      });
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
        isPrefilled={initialExpense.isPrefilled}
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

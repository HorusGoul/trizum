import { parentAt } from "#src/lib/routeParents.ts";
import type { AppSearch } from "#src/lib/routerSearch.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { BackButton } from "#src/components/BackButton.js";
import { CardButton } from "@trizum/ui/CardButton";
import { parseQRCodeForPartyId } from "#src/lib/qr.js";
import { RouteQRScanner } from "#src/components/RouteQRScanner.js";
import { useRouteQRScanner } from "#src/components/useRouteQRScanner.js";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useLocation, useNavigate, useRouter } from "@trizum/router";
import { useId } from "react";
import { toast } from "sonner";

interface JoinSearchParams {
  scanning?: boolean;
}

export const Route = createFileRoute("/join")({
  parent: parentAt("/"),
  component: Join,
  validateSearch: (search: AppSearch): JoinSearchParams => ({
    scanning: search.scanning === true || search.scanning === "true",
  }),
});

interface JoinFormValues {
  id: string;
}

function validateQRCode(value: string) {
  const partyId = parseQRCodeForPartyId(value);

  if (!partyId) {
    return t`Not a valid trizum party code`;
  }

  return true as const;
}

function validateId(id: string) {
  const isUrl = id.includes("/");
  const partyId = parseQRCodeForPartyId(id);

  if (!partyId) {
    return isUrl ? t`Invalid trizum party link` : t`Invalid trizum party code`;
  }
}

function Join() {
  const router = useRouter();
  const currentLocation = useLocation();
  const navigate = useNavigate({ from: Route.fullPath });
  const { scanning } = Route.useSearch();

  const { isOpen, openScanner, closeScanner } = useRouteQRScanner({
    scanning,
    currentLocation,
    buildLocation: (options) => router.buildLocation({ ...options, from: Route.fullPath }),
    navigate: ({ search, replace }) => {
      void navigate({ search: (prev) => ({ ...prev, ...search }), replace });
    },
    history: router.history,
  });

  function handleScan(value: string) {
    const partyId = parseQRCodeForPartyId(value);

    // At this point validation already passed, partyId should exist
    if (!partyId) return;

    void navigate({
      to: "/party/$partyId",
      replace: true,
      params: { partyId },
      search: { tab: "expenses" },
    });
  }

  function onJoinParty(value: JoinFormValues) {
    const isUrl = value.id.includes("/");
    const partyId = parseQRCodeForPartyId(value.id);

    if (!partyId) {
      toast.error(isUrl ? t`Invalid trizum party link` : t`Invalid trizum party code`);

      return;
    }

    void navigate({
      to: "/party/$partyId",
      replace: true,
      params: {
        partyId,
      },
      search: {
        tab: "expenses",
      },
    });
  }

  const form = useForm({
    defaultValues: {
      id: "",
    },
    onSubmit: ({ value }) => {
      onJoinParty(value);
    },
  });

  const formId = useId();

  return (
    <>
      <div className="flex min-h-full flex-col">
        <div className="mt-safe container flex h-16 items-center px-2">
          <BackButton />
          <h1 className="max-h-12 truncate px-4 text-xl font-medium">
            <Trans>Join a party</Trans>
          </h1>
        </div>

        {/* Primary action: Scan QR code */}
        <div className="container mt-4 px-4">
          <CardButton onPress={openScanner}>
            <Icon
              icon="lucide.scan-qr-code"
              width={24}
              height={24}
              className="text-neutral-600 dark:text-neutral-400"
            />
            <div className="flex flex-1 flex-col">
              <span className="text-lg font-semibold text-neutral-950 dark:text-neutral-50">
                <Trans>Scan QR code</Trans>
              </span>
              <span className="text-sm text-neutral-600 dark:text-neutral-400">
                <Trans>Use your camera to scan a trizum invite</Trans>
              </span>
            </div>
          </CardButton>
        </div>

        {/* Divider */}
        <div className="container mt-6 flex items-center gap-4 px-4">
          <div className="h-px flex-1 bg-neutral-950/10 dark:bg-white/10" />
          <span className="text-sm text-neutral-500 dark:text-neutral-400">
            <Trans>or enter a link or code</Trans>
          </span>
          <div className="h-px flex-1 bg-neutral-950/10 dark:bg-white/10" />
        </div>

        {/* Secondary action: Manual entry */}
        <form
          id={formId}
          onSubmit={(event) => {
            event.preventDefault();
            void form.handleSubmit();
          }}
          className="container mt-6 flex flex-col gap-4 px-4"
        >
          <form.Field
            name="id"
            validators={{
              onChange: ({ value }) => validateId(value),
            }}
          >
            {(field) => (
              <AppTextField
                label={t`Link or code`}
                description={t`Enter the link or code of the trizum party you want to join`}
                minLength={1}
                name={field.name}
                value={field.state.value}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
                errorMessage={field.state.meta.errors?.join(", ")}
                isInvalid={field.state.meta.isTouched && field.state.meta.errors?.length > 0}
              />
            )}
          </form.Field>

          <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
            {([canSubmit, isSubmitting]) => (
              <Button
                color="accent"
                type="submit"
                isDisabled={!canSubmit || isSubmitting}
                className="gap-2"
              >
                <Trans>Join</Trans>
              </Button>
            )}
          </form.Subscribe>
        </form>
      </div>

      <RouteQRScanner
        isOpen={isOpen}
        onScan={handleScan}
        onClose={closeScanner}
        validate={validateQRCode}
      />
    </>
  );
}

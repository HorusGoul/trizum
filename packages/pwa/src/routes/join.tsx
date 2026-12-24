import { parentAt } from "#src/lib/routeParents.ts";
import type { AppSearch } from "#src/lib/routerSearch.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { PartyEntrySheet } from "#src/components/PartyEntrySheet.tsx";
import { PartyEntry } from "#src/components/PartyEntry.tsx";
import { CardButton } from "@trizum/ui/CardButton";
import { parseQRCodeForPartyId } from "#src/lib/qr.js";
import { RouteQRScanner } from "#src/components/RouteQRScanner.js";
import { useRouteQRScanner } from "#src/components/useRouteQRScanner.js";
import { Icon } from "@trizum/ui/Icon";
import { createFileRoute, useLocation, useNavigate, useRouter } from "@trizum/router";
import { useState } from "react";

interface JoinSearchParams {
  scanning?: boolean;
}

export const Route = createFileRoute("/join")({
  parent: parentAt("/"),
  presentation: "modal",
  component: Join,
  validateSearch: (search: AppSearch): JoinSearchParams => ({
    scanning: search.scanning === true || search.scanning === "true",
  }),
});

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
  const [invite, setInvite] = useState("");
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

  function joinParty(value: string) {
    const partyId = parseQRCodeForPartyId(value);

    if (!partyId) return;

    void navigate({
      to: "/party/$partyId",
      replace: true,
      params: { partyId },
      search: { tab: "expenses" },
    });
  }

  return (
    <>
      {!isOpen && (
        <PartyEntrySheet title={t`Join a party`}>
          <PartyEntry
            name="id"
            label={t`Link or code`}
            placeholder={t`Paste your invite`}
            description={t`Use the link or party code your friend sent you.`}
            value={invite}
            onChange={setInvite}
            error={invite ? validateId(invite) : undefined}
            action={t`Join`}
            onSubmit={() => joinParty(invite)}
          >
            <CardButton
              onPress={openScanner}
              className="min-h-14 items-center gap-3 rounded-2xl bg-neutral-100 px-4 dark:bg-neutral-800"
            >
              <Icon icon="lucide.scan-qr-code" width={26} height={26} />
              <span className="flex-1 text-left text-base font-medium">
                <Trans>Scan QR code</Trans>
              </span>
              <Icon icon="lucide.chevron-right" className="size-5 text-neutral-400" />
            </CardButton>
          </PartyEntry>
        </PartyEntrySheet>
      )}

      <RouteQRScanner
        isOpen={isOpen}
        onScan={joinParty}
        onClose={closeScanner}
        validate={validateQRCode}
      />
    </>
  );
}

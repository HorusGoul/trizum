import type { AppSearch } from "#src/lib/routerSearch.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute, Outlet, useLocation } from "@trizum/router";
import type { Party } from "#src/models/party.js";
import type { PartyList } from "#src/models/partyList.js";
import { PartyListCard, type PartyListCardAction } from "#src/components/PartyListCard.tsx";
import { getOrderedPartySections, isPartyPinned } from "#src/lib/partyListOrdering.ts";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { Menu, MenuItem } from "@trizum/ui/Menu";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import { MenuTrigger, type Key } from "react-aria-components";
import { Popover } from "@trizum/ui/Popover";
import { usePartyList } from "#src/hooks/usePartyList.js";
import { documentCache } from "#src/lib/automerge/suspense-hooks.js";
import { use, useEffect, useRef, useState, type RefObject } from "react";
import { AnimatedTabs } from "@trizum/ui/AnimatedTabs";
import { FloatingHeader } from "@trizum/ui/FloatingHeader";
import { CardLink } from "@trizum/ui/CardLink";
import { ProfileContent } from "#src/components/profile/ProfileContent.tsx";
import { toast } from "sonner";
import { UpdateContext } from "#src/components/UpdateContext.tsx";
import { showUpdateResultFeedback } from "#src/lib/updateResultFeedback.ts";
import { EmptyState } from "#src/routes/index/-components/EmptyState.js";
import { NoActivePartiesCard } from "#src/routes/index/-components/NoActivePartiesCard.js";
import { HomeBanner } from "#src/routes/index/-components/HomeBanner.tsx";
import { useAppSession } from "#src/lib/auth-client.ts";
import { getAuthSessionStatus } from "#src/lib/authSessionStatus.ts";
import { useStackPresentation } from "@trizum/router/stack";

interface HomeSearch {
  premium?: boolean;
}

export const Route = createFileRoute("/_home")({
  validateSearch: (search: AppSearch): HomeSearch => ({
    premium: search.premium === true ? true : undefined,
  }),
  component: Home,
});

function Home() {
  const hasCloudSyncChild = useLocation({
    select: (location) => location.pathname === "/settings/cloud-sync",
  });

  const stackPresentation = useStackPresentation();
  const session = useAppSession();

  // Modal stack entries already have a Home screen underneath. A direct
  // sign-in link still needs its own inert backdrop until the dialog closes.
  if (stackPresentation === "modal") return <Outlet />;

  return (
    <>
      {(!hasCloudSyncChild || getAuthSessionStatus(session) === "signed-out") && (
        <div
          // WebKit can keep the parked screen's inherited visibility after Back.
          className="floating-navigation h-full [[data-stack-screen$=':flow']_&]:visible"
          inert={hasCloudSyncChild}
          aria-hidden={hasCloudSyncChild || undefined}
        >
          <HomeTabs />
        </div>
      )}
      <Outlet />
    </>
  );
}

const homePanel =
  "rounded-none scroll-pt-[calc(var(--navigation-top)+1rem)] scroll-pb-[calc(var(--navigation-bottom)+1rem)] pb-[calc(var(--navigation-bottom)+1rem)]";

function HomeTabs() {
  const { t } = useLingui();
  const partiesPanel = useRef<HTMLDivElement>(null);
  const [selectedTab, setSelectedTab] = useState<Key>("parties");

  return (
    <AnimatedTabs
      variant="floating"
      label={t`Home`}
      selectedTab={selectedTab}
      onSelectedTabChange={setSelectedTab}
      tabs={[
        {
          id: "parties",
          label: t`Parties`,
          icon: "lucide.users",
          panelClassName: homePanel,
          panelRef: partiesPanel,
          node: <Parties panelRef={partiesPanel} />,
        },
        {
          id: "profile",
          label: t`Profile`,
          icon: "lucide.user-round",
          panelClassName: homePanel,
          node: (
            <>
              <FloatingHeader title={t`Profile`} />
              <div className="px-safe-or-3.5 container flex flex-col gap-5 pt-1">
                <ProfileContent />
              </div>
            </>
          ),
        },
      ]}
    />
  );
}

function Parties({ panelRef }: { panelRef: RefObject<HTMLDivElement | null> }) {
  const { partyList, setPartyArchived, setPartyPinned } = usePartyList();

  const { activePartyIds, activeCount, archivedCount, pinnedActiveCount } =
    usePartySections(partyList);

  const showPartyHub = activeCount > 0 || archivedCount > 0;

  function partyCard(partyId: Party["id"]) {
    const actions = createPartyActions({
      isPinned: isPartyPinned(partyList, partyId),
      onTogglePinned: () => togglePartyPinned(partyList, partyId, setPartyPinned),
      onArchive: () => archiveParty(partyId, setPartyArchived),
    });

    return (
      <PartyListCard
        key={partyId}
        actions={actions}
        partyId={partyId}
        currentParticipantId={partyList.participantInParties[partyId] ?? null}
      />
    );
  }

  return (
    <>
      <PartiesHeader showAdd={showPartyHub} panelRef={panelRef} />
      <HomeBanner isVisible={showPartyHub} />
      {!showPartyHub ? (
        <EmptyState />
      ) : activeCount === 0 ? (
        <NoActivePartiesCard />
      ) : (
        <main className="px-safe-or-3.5 container flex flex-col gap-5">
          {pinnedActiveCount > 0 && (
            <section className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 px-1 text-sm font-medium text-neutral-600 dark:text-neutral-400">
                <Icon icon="lucide.pin" width={15} height={15} />
                <Trans context="Party list section">Pinned</Trans>
              </h2>
              {activePartyIds.slice(0, pinnedActiveCount).map(partyCard)}
            </section>
          )}
          {activeCount > pinnedActiveCount && (
            <section className="flex flex-col gap-2">
              <h2 className="px-1 text-sm font-medium text-neutral-600 dark:text-neutral-400">
                <Trans>Recent parties</Trans>
              </h2>
              {activePartyIds.slice(pinnedActiveCount).map(partyCard)}
            </section>
          )}
          {archivedCount > 0 && (
            <CardLink href={{ to: "/archived" }} className="items-center gap-3">
              <Icon icon="lucide.folder-archive" width={20} height={20} />
              <span className="flex-1 font-medium">
                <Trans>Archived parties</Trans>
              </span>
              <span className="text-sm text-neutral-600 dark:text-neutral-400">
                {archivedCount}
              </span>
              <Icon icon="lucide.chevron-right" className="size-4 text-neutral-400" />
            </CardLink>
          )}
        </main>
      )}
    </>
  );
}

function PartiesHeader({
  showAdd,
  panelRef,
}: {
  showAdd: boolean;
  panelRef: RefObject<HTMLDivElement | null>;
}) {
  const { t } = useLingui();
  const { update, isUpdateAvailable, updateAction, isUpdating } = use(UpdateContext);

  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const panel = panelRef.current;

    if (!panel) return;

    const updateGlass = () => setScrolled(panel.scrollTop > 0);
    updateGlass();
    panel.addEventListener("scroll", updateGlass);

    return () => panel.removeEventListener("scroll", updateGlass);
  }, [panelRef]);

  return (
    <header className="pt-safe sticky top-0 z-10 mb-4 shrink-0">
      <div
        aria-hidden="true"
        className="navigation-glass pointer-events-none absolute inset-0 -z-10 rounded-none shadow-none motion-safe:transition-opacity motion-safe:duration-150"
        style={{ opacity: scrolled ? 1 : 0 }}
      />
      <div className="px-safe-or-3.5 container flex h-16 items-center">
        <h1 className="pl-1 text-2xl font-bold tracking-tight">trizum</h1>

        <span
          aria-label="Beta"
          className="text-accent-600 dark:text-accent-400 mb-4 ml-0.5 font-mono text-xs leading-none font-semibold"
        >
          βeta
        </span>

        <div className="flex-1" />

        {isUpdateAvailable ? (
          <IconButton
            icon={updateAction === "download" ? "lucide.download" : "lucide.circle-arrow-down"}
            aria-label={
              updateAction === "download"
                ? t`New version available to download`
                : t`Update available`
            }
            pressAction={async () => {
              const result = await update();
              showUpdateResultFeedback(result);
            }}
            isPending={isUpdating}
            className="size-12"
            iconClassName="motion-safe:animate-pulse duration-1000 ease-in-out"
          />
        ) : null}

        {showAdd && (
          <MenuTrigger>
            <IconButton aria-label={t`Add or create`} icon="lucide.plus" className="size-12" />
            <Popover placement="bottom end" offset={8}>
              <Menu className="min-w-60">
                <MenuItem href={{ to: "/new" }}>
                  <Icon icon="lucide.list-plus" width={20} height={20} className="mr-3" />
                  <Trans>Create a new Party</Trans>
                </MenuItem>
                <MenuItem href={{ to: "/join" }}>
                  <Icon icon="lucide.ampersand" width={20} height={20} className="mr-3" />
                  <Trans>Join a party</Trans>
                </MenuItem>
                <MenuItem href={{ to: "/migrate/tricount" }}>
                  <Icon icon="lucide.import" width={20} height={20} className="mr-3" />
                  <Trans>Import from Tricount</Trans>
                </MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
        )}
      </div>
    </header>
  );
}

function usePartySections(partyList: PartyList) {
  const repo = useRepo();
  const sections = getOrderedPartySections(partyList);

  for (const partyId of [...sections.activePartyIds, ...sections.archivedPartyIds]) {
    documentCache.prefetch(repo, partyId);
  }

  return sections;
}

function createPartyActions({
  isPinned,
  onTogglePinned,
  onArchive,
}: {
  isPinned: boolean;
  onTogglePinned: () => void;
  onArchive: () => void;
}): PartyListCardAction[] {
  return [
    {
      key: "pin",
      icon: isPinned ? "lucide.pin-off" : "lucide.pin",
      label: isPinned ? t`Unpin party` : t`Pin party`,
      onAction: onTogglePinned,
    },
    {
      key: "archive",
      icon: "lucide.archive",
      label: t`Archive party`,
      onAction: onArchive,
    },
  ];
}

function togglePartyPinned(
  partyList: PartyList,
  partyId: Party["id"],
  setPartyPinned: ReturnType<typeof usePartyList>["setPartyPinned"],
) {
  const currentlyPinned = isPartyPinned(partyList, partyId);
  setPartyPinned(partyId, !currentlyPinned);
  trackEvent(currentlyPinned ? "party_unpinned" : "party_pinned");
  toast.success(currentlyPinned ? t`Party unpinned` : t`Party pinned`);
}

function archiveParty(
  partyId: Party["id"],
  setPartyArchived: ReturnType<typeof usePartyList>["setPartyArchived"],
) {
  setPartyArchived(partyId, true);
  trackEvent("party_archived");
  toast.success(t`Party archived`);
}

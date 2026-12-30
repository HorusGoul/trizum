import { consumeLaunch, usePendingLaunch, markSeen } from "#src/components/onboarding/launch.ts";
import type { AppSearch } from "#src/lib/routerSearch.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { createFileRoute, Outlet, useLocation } from "@trizum/router";
import type { Party } from "#src/models/party.js";
import type { PartyList } from "#src/models/partyList.js";
import {
  PartyListCard,
  PartyListGroup,
  type PartyListCardAction,
} from "#src/components/PartyListCard.tsx";
import { getOrderedPartySections, isPartyPinned } from "#src/lib/partyListOrdering.ts";
import { cn } from "@trizum/ui/utils";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { Menu, MenuItem, MenuSurface } from "@trizum/ui/Menu";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import { MenuTrigger, type Key } from "react-aria-components";
import { usePartyList } from "#src/hooks/usePartyList.js";
import { documentCache } from "#src/lib/automerge/suspense-hooks.js";
import { lazy, Suspense, useEffect, use, useRef, useState } from "react";
import { useAddButtonMotion } from "#src/hooks/useAddButtonMotion.ts";
import { FloatingAddButton } from "#src/components/FloatingAddButton.tsx";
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
import { useScrollRestoration } from "#src/hooks/useScrollRestoration.ts";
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

const Introduction = lazy(async () => ({
  default: (await import("#src/components/onboarding/Onboarding.tsx")).Onboarding,
}));

function Home() {
  const hasCloudSyncChild = useLocation({
    select: (location) => location.pathname === "/settings/cloud-sync",
  });

  const stackPresentation = useStackPresentation();
  const session = useAppSession();

  const { partyList } = usePartyList();

  const hasParties =
    Object.values(partyList.parties).some(Boolean) ||
    Object.values(partyList.archivedParties ?? {}).some(Boolean);

  const bypass = hasCloudSyncChild || stackPresentation === "modal" || hasParties;
  const welcome = usePendingLaunch();

  // A sync or account switch can populate Home while the examples are open.
  // Removing the final Party later in this session must not reopen them.
  useEffect(() => {
    if (hasParties) consumeLaunch();
  }, [hasParties]);

  if (welcome && !bypass) {
    return (
      <Suspense fallback={null}>
        <Introduction onSkip={markSeen} />
      </Suspense>
    );
  }

  // Modal stack entries already have a Home screen underneath. A direct
  // sign-in link still needs its own inert backdrop until the dialog closes.
  if (stackPresentation === "modal") return <Outlet />;

  return (
    <>
      {(!hasCloudSyncChild || getAuthSessionStatus(session) === "signed-out") && (
        <div
          // Clip the pager like the party screen to keep Android's viewport scrollbar hidden.
          // WebKit can keep the parked screen's inherited visibility after Back.
          className="floating-navigation h-full overflow-hidden [[data-stack-screen$=':flow']_&]:visible"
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

// Opening a second screen from About evicts Home from the mounted stack.
// Only restore Profile for the history entry the user actually left.
let profileEntry: string | undefined;

function HomeTabs() {
  const { t } = useLingui();
  const entry = useLocation({ select: (location) => location.state.__TSR_key });

  const [selectedTab, setSelectedTab] = useState<Key>(() =>
    entry && entry === profileEntry ? "profile" : "parties",
  );

  const profilePanel = useRef<HTMLDivElement>(null);
  useScrollRestoration({ cacheKey: `profile-tab-${entry}`, scrollElementRef: profilePanel });

  function selectTab(tab: Key) {
    profileEntry = tab === "profile" ? entry : undefined;
    setSelectedTab(tab);
  }

  return (
    <AnimatedTabs
      variant="floating"
      label={t`Home`}
      selectedTab={selectedTab}
      onSelectedTabChange={selectTab}
      tabs={[
        {
          id: "parties",
          label: t`Parties`,
          icon: "lucide.users",
          panelClassName: "relative rounded-none",
          node: <Parties />,
        },
        {
          id: "profile",
          panelRef: profilePanel,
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

function Parties() {
  const { t } = useLingui();
  const { partyList, setPartyArchived, setPartyPinned } = usePartyList();

  const { activePartyIds, activeCount, archivedCount, pinnedActiveCount } =
    usePartySections(partyList);

  const showPartyHub = activeCount > 0 || archivedCount > 0;

  const { style, onListScroll, onScrollEnd } = useAddButtonMotion(!showPartyHub);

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
      {showPartyHub && (
        <div className="absolute inset-x-0 bottom-0 z-10 container">
          <MenuTrigger>
            <FloatingAddButton style={style} label={t`Add or create`} />
            <MenuSurface label={t`Add or create`} title={t`Add or create`}>
              <Menu className="min-w-60">
                <MenuItem href={{ to: "/new" }}>
                  <span className="bg-accent-500/10 text-accent-600 dark:text-accent-400 mr-3 grid size-9 place-items-center rounded-xl md:size-5 md:bg-transparent md:text-inherit dark:md:text-inherit">
                    <Icon icon="lucide.list-plus" width={20} height={20} />
                  </span>
                  <Trans>Create a new Party</Trans>
                </MenuItem>
                <MenuItem href={{ to: "/join" }}>
                  <span className="bg-accent-500/10 text-accent-600 dark:text-accent-400 mr-3 grid size-9 place-items-center rounded-xl md:size-5 md:bg-transparent md:text-inherit dark:md:text-inherit">
                    <Icon icon="lucide.ampersand" width={20} height={20} />
                  </span>
                  <Trans>Join a party</Trans>
                </MenuItem>
                <MenuItem href={{ to: "/migrate/tricount" }}>
                  <span className="bg-accent-500/10 text-accent-600 dark:text-accent-400 mr-3 grid size-9 place-items-center rounded-xl md:size-5 md:bg-transparent md:text-inherit dark:md:text-inherit">
                    <Icon icon="lucide.import" width={20} height={20} />
                  </span>
                  <Trans>Import from Tricount</Trans>
                </MenuItem>
              </Menu>
            </MenuSurface>
          </MenuTrigger>
        </div>
      )}
      <div
        // Keep the offset on Back when opening a party moves its row up the list.
        className={cn(
          homePanel,
          "no-scrollbar isolate flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain [overflow-anchor:none]",
          showPartyHub &&
            "scroll-pb-[calc(var(--navigation-bottom)+5rem)] pb-[calc(var(--navigation-bottom)+5.5rem)]",
        )}
        onScroll={(event) => onListScroll(event.currentTarget)}
        onScrollEnd={onScrollEnd}
      >
        <PartiesHeader hasActiveParties={activeCount > 0} />
        <HomeBanner isVisible={showPartyHub} />
        {!showPartyHub ? (
          <EmptyState />
        ) : activeCount === 0 ? (
          <NoActivePartiesCard />
        ) : (
          <main className="px-safe-or-3.5 container flex flex-col gap-6">
            {pinnedActiveCount > 0 && (
              <section className="flex flex-col gap-2">
                <h2 className="flex items-center gap-2 text-sm font-medium text-neutral-600 dark:text-neutral-400">
                  <Icon icon="lucide.pin" width={16} height={16} aria-hidden="true" />
                  <Trans context="Party list section">Pinned</Trans>
                </h2>
                <PartyListGroup>
                  {activePartyIds.slice(0, pinnedActiveCount).map(partyCard)}
                </PartyListGroup>
              </section>
            )}
            {activeCount > pinnedActiveCount && (
              <section className="flex flex-col gap-2">
                {pinnedActiveCount > 0 && (
                  <h2 className="flex items-center gap-2 text-sm font-medium text-neutral-600 dark:text-neutral-400">
                    <Icon icon="lucide.history" width={16} height={16} aria-hidden="true" />
                    <Trans>Recent parties</Trans>
                  </h2>
                )}
                <PartyListGroup>
                  {activePartyIds.slice(pinnedActiveCount).map(partyCard)}
                </PartyListGroup>
              </section>
            )}
            {archivedCount > 0 && (
              <CardLink href={{ to: "/archived" }} className="items-center gap-3 py-3">
                <Icon
                  icon="lucide.folder-archive"
                  width={20}
                  height={20}
                  className="mx-3.5 shrink-0 text-neutral-600 dark:text-neutral-400"
                />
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
      </div>
    </>
  );
}

function PartiesHeader({ hasActiveParties }: { hasActiveParties: boolean }) {
  const { t } = useLingui();
  const { update, isUpdateAvailable, updateAction, isUpdating } = use(UpdateContext);

  return (
    <header className="pt-safe navigation-edge sticky top-0 z-10 mb-4 shrink-0">
      <div className="px-safe-or-3.5 container flex h-16 items-center">
        <div className={cn("flex-1", !hasActiveParties && "dark:hidden")} />
        <h1 className={cn("text-2xl font-bold tracking-tight", !hasActiveParties && "dark:pl-1")}>
          trizum
        </h1>

        <span
          aria-label="Beta"
          className="text-accent-600 dark:text-accent-400 mb-4 ml-0.5 font-mono text-xs leading-none font-semibold"
        >
          βeta
        </span>

        <div className="flex flex-1 items-center justify-end">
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
        </div>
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

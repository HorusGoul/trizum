import { dismissPartyEntryToast } from "#src/lib/partyEntryToast.ts";
import { Button } from "@trizum/ui/Button";
import { RowLink } from "@trizum/ui/RowLink";
import { parentAt } from "#src/lib/routeParents.ts";
import type { AppSearch } from "#src/lib/routerSearch.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { createFileRoute, redirect, useNavigate } from "@trizum/router";
import { Capacitor } from "@capacitor/core";
import { parseAiInviteSearch, type AiInviteSearch } from "#src/lib/aiInvite.ts";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useIsPresent,
  useMotionValue,
  useReducedMotion,
} from "motion/react";
import { MenuTrigger } from "react-aria-components";
import { IconButton } from "@trizum/ui/IconButton";
import { Popover } from "@trizum/ui/Popover";
import { Menu, MenuItem, MenuSurface } from "@trizum/ui/Menu";
import { Icon } from "@trizum/ui/Icon";
import { usePartyList } from "#src/hooks/usePartyList.js";
import { BackButton } from "#src/components/BackButton.js";
import { cn } from "@trizum/ui/utils";
import { toast } from "sonner";
import { useParty } from "#src/hooks/useParty.js";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { guardParticipatingInParty } from "#src/lib/guards.js";
import { FloatingHeader, FloatingHeaderAction } from "@trizum/ui/FloatingHeader";
import { AnimatedTabs } from "@trizum/ui/AnimatedTabs";
import { Suspense, useEffect, useRef, useState, type Key } from "react";
import { Switch } from "@trizum/ui/Switch";
import { useBalancesSortedBy } from "#src/hooks/useBalancesSortBy.ts";
import { useFeatureFlag } from "#src/hooks/useFeatureFlag.ts";
import { loadVisiblePartyExpenseChunks } from "#src/lib/partyPaginatedExpenses.ts";
import { LATEST_WRAPPED_EDITION, LATEST_WRAPPED_YEAR } from "#src/components/wrapped/editions.ts";
import { Balances } from "./-components/Balances.js";
import { SharePartySheet } from "./-components/SharePartySheet.tsx";
import { LeavePartyDialog } from "./-components/LeavePartyDialog.tsx";
import { ExpenseLog } from "./-components/ExpenseLog.js";

interface PartyByIdSearchParams extends AiInviteSearch {
  tab: "expenses" | "balances";
}

export const Route = createFileRoute("/party/$partyId")({
  parent: parentAt("/"),
  component: PartyById,
  pendingComponent: PartyPendingComponent,
  validateSearch: (search: AppSearch): PartyByIdSearchParams => {
    const tab = search.tab === "balances" ? "balances" : "expenses";

    return { tab, ...parseAiInviteSearch(search) };
  },
  beforeLoad: ({ search, params }) => {
    if (search.entry === "ai" && !Capacitor.isNativePlatform()) {
      throw redirect({
        to: "/party/$partyId/continue",
        params,
        search: { ...search },
        replace: true,
      });
    }
  },
  loader: async ({ context, params: { partyId }, location }) => {
    const { party } = await guardParticipatingInParty(partyId, context, location);

    await loadVisiblePartyExpenseChunks(
      context.repo,
      party.chunkRefs.map((chunkRef) => chunkRef.chunkId),
    );

    return;
  },
});

function PartyById() {
  const params = Route.useParams();
  const { tab: selectedTab } = Route.useSearch();
  const tabProgress = useMotionValue(selectedTab === "balances" ? 1 : 0);

  const { party, partyId, isLoading, setParticipantDetails, recalculateBalances } = useParty(
    params.partyId,
  );

  const { removeParty } = usePartyList();
  const [isShareSheetOpen, setIsShareSheetOpen] = useState(false);
  const [isLeaveDialogOpen, setIsLeaveDialogOpen] = useState(false);
  const navigate = useNavigate();

  const {
    currentParticipant: participant,
    viewingParticipant,
    isViewingAsOther,
    clearViewingParticipant,
    personalMode,
    setViewingPersonalMode,
  } = useViewingParticipant();

  const balancesTabPanelRef = useRef<HTMLDivElement>(null);
  const [balancesSortedBy, setBalancesSortedBy] = useBalancesSortedBy();
  const wrappedEnabled = useFeatureFlag(LATEST_WRAPPED_EDITION.flag);
  const year = LATEST_WRAPPED_YEAR;

  function changeBalancesSort(value: typeof balancesSortedBy) {
    if (value === balancesSortedBy) return;
    setBalancesSortedBy(value);
    trackEvent("balances_sort_changed");
  }

  async function refreshBalances() {
    if (await recalculateBalances()) trackEvent("balances_recalculated");
  }

  async function selectedTabChangeAction(tab: Key) {
    // SAFETY: The tabs rendered by this route have only expenses and balances values; the tab primitive widens them to strings.
    await navigate({
      to: "/party/$partyId",
      params: { partyId },
      search: { tab: tab as "expenses" | "balances" },
      replace: true,
    });

    if (tab !== selectedTab)
      trackEvent(tab === "balances" ? "party_balances_selected" : "party_expenses_selected");
  }

  const { setLastOpenedPartyId } = usePartyList();
  const lastRecordedPartyIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!partyId || lastRecordedPartyIdRef.current === partyId) {
      return;
    }

    lastRecordedPartyIdRef.current = partyId;
    setLastOpenedPartyId(partyId);
  }, [partyId, setLastOpenedPartyId]);

  async function onLeaveParty() {
    if (!partyId) return;
    await navigate({ to: "/", replace: true });
    removeParty(partyId);
    trackEvent("party_left");
    toast.success(t`You left the party!`);
  }

  if (partyId === undefined) {
    return <span>Invalid Party ID</span>;
  }

  if (isLoading) {
    return null;
  }

  if (party === undefined) {
    return <span>404 bruv</span>;
  }

  const partyTitle = [party.symbol, party.name].filter(Boolean).join(" ");
  const participantName = viewingParticipant.name;
  const myName = participant.name;

  function openShareSheet() {
    dismissPartyEntryToast();
    setIsShareSheetOpen(true);
  }

  function onTogglePersonalMode() {
    if (isViewingAsOther) {
      setViewingPersonalMode(!personalMode);

      return;
    }

    setParticipantDetails(participant.id, {
      personalMode: !participant.personalMode,
    });
    trackEvent(participant.personalMode ? "personal_mode_disabled" : "personal_mode_enabled");
  }

  return (
    <div
      className={cn(
        "floating-navigation h-full",
        isViewingAsOther && "[--navigation-extra:3.5rem]",
      )}
    >
      <FloatingHeader
        progress={tabProgress}
        leading={<BackButton />}
        title={partyTitle}
        titleLink={{
          href: { to: "/party/$partyId/settings", params: { partyId } },
          description: t`Party Settings`,
        }}
        banner={
          <LazyMotion features={domAnimation}>
            <AnimatePresence initial={false}>
              {isViewingAsOther && (
                <ViewingAsBanner
                  key={partyId}
                  partyId={partyId}
                  participantName={participantName}
                  myName={myName}
                  onReturn={clearViewingParticipant}
                />
              )}
            </AnimatePresence>
          </LazyMotion>
        }
      >
        <FloatingHeaderAction active={selectedTab === "balances"}>
          <MenuTrigger>
            <IconButton
              icon="lucide.arrow-up-down"
              aria-label={t`Sort balances`}
              className="size-12 shrink-0 data-[focus-visible]:-outline-offset-2"
            />
            <MenuSurface label={t`Sort balances`}>
              <Menu className="min-w-60">
                <MenuItem onAction={() => changeBalancesSort("name")}>
                  <Icon icon="lucide.arrow-down-a-z" width={20} height={20} className="mr-3" />
                  <span className="leading-tight">
                    <Trans>Name</Trans>
                  </span>
                  <div className="flex-1" />
                  {balancesSortedBy === "name" ? (
                    <Icon icon="lucide.check" className="ml-3" />
                  ) : null}
                </MenuItem>

                <MenuItem onAction={() => changeBalancesSort("balance-ascending")}>
                  <Icon
                    icon="lucide.arrow-down-narrow-wide"
                    width={20}
                    height={20}
                    className="mr-3"
                  />
                  <span className="leading-tight">
                    <Trans>Balance, Lowest First</Trans>
                  </span>
                  <div className="flex-1" />
                  {balancesSortedBy === "balance-ascending" ? (
                    <Icon icon="lucide.check" className="ml-3" />
                  ) : null}
                </MenuItem>

                <MenuItem onAction={() => changeBalancesSort("balance-descending")}>
                  <Icon
                    icon="lucide.arrow-up-narrow-wide"
                    width={20}
                    height={20}
                    className="mr-3"
                  />
                  <span className="leading-tight">
                    <Trans>Balance, Highest First</Trans>
                  </span>
                  <div className="flex-1" />
                  {balancesSortedBy === "balance-descending" ? (
                    <Icon icon="lucide.check" className="ml-3" />
                  ) : null}
                </MenuItem>
              </Menu>
            </MenuSurface>
          </MenuTrigger>
        </FloatingHeaderAction>
        <MenuTrigger>
          <IconButton icon="lucide.ellipsis" aria-label={t`Menu`} className="size-12 shrink-0" />
          <Popover placement="bottom end" offset={8}>
            <Menu className="min-w-60">
              <MenuItem
                href={{
                  to: "/party/$partyId/who",
                  params: { partyId },
                }}
              >
                <Icon
                  icon="lucide.user-round-pen"
                  width={20}
                  height={20}
                  className="mr-3 self-start"
                />
                <div className="flex flex-col">
                  <span className="leading-none">
                    <Trans>Viewing as {participantName}</Trans>
                  </span>

                  <span className="mt-2 text-sm leading-none opacity-80">
                    {isViewingAsOther ? (
                      <Trans>You are {myName} · Tap to switch</Trans>
                    ) : (
                      <Trans>Tap to change</Trans>
                    )}
                  </span>
                </div>
              </MenuItem>

              <MenuItem onAction={onTogglePersonalMode}>
                <Icon
                  icon="lucide.user-round-check"
                  width={20}
                  height={20}
                  className="mr-3 self-start"
                />
                <div className="mr-3 flex flex-col">
                  <span className="leading-none">
                    {isViewingAsOther ? (
                      <Trans>Only {participantName}'s expenses</Trans>
                    ) : (
                      <Trans>Personal mode</Trans>
                    )}
                  </span>

                  <span className="mt-2 text-sm leading-none opacity-80">
                    {isViewingAsOther ? (
                      <Trans>Local filter only</Trans>
                    ) : (
                      <Trans>Only show your expenses</Trans>
                    )}
                  </span>
                </div>
                <Switch
                  isSelected={personalMode}
                  onChange={onTogglePersonalMode}
                  isReadOnly={true}
                />
              </MenuItem>

              {wrappedEnabled ? (
                <MenuItem
                  href={{
                    to: "/party/$partyId/wrapped/$year",
                    params: { partyId, year: String(year) },
                  }}
                >
                  <Icon icon="lucide.sparkles" width={20} height={20} className="mr-3 self-start" />
                  <div className="flex flex-col">
                    <span className="leading-none">
                      <Trans comment="Party menu item opening the year-in-review story">
                        {year} Wrapped
                      </Trans>
                    </span>

                    <span className="mt-2 text-sm leading-none opacity-80">
                      <Trans>Replay the group's year</Trans>
                    </span>
                  </div>
                </MenuItem>
              ) : null}

              <MenuItem
                href={{
                  to: "/party/$partyId/stats",
                  params: { partyId },
                }}
              >
                <Icon icon="lucide.users" width={20} height={20} className="mr-3 self-start" />
                <div className="flex flex-col">
                  <span className="leading-none">
                    <Trans>Stats</Trans>
                  </span>

                  <span className="mt-2 text-sm leading-none opacity-80">
                    <Trans>See spending totals and rankings</Trans>
                  </span>
                </div>
              </MenuItem>
              <MenuItem
                href={{
                  to: "/party/$partyId/timeline",
                  params: { partyId },
                }}
              >
                <Icon icon="lucide.history" width={20} height={20} className="mr-3 self-start" />
                <div className="flex flex-col">
                  <span className="leading-none">
                    <Trans>Timeline</Trans>
                  </span>

                  <span className="mt-2 text-sm leading-none opacity-80">
                    <Trans>See changes and restore expenses</Trans>
                  </span>
                </div>
              </MenuItem>

              <MenuItem onAction={openShareSheet}>
                <Icon icon="lucide.share" width={20} height={20} className="mr-3" />
                <span className="leading-tight">
                  <Trans>Share party</Trans>
                </span>
              </MenuItem>

              <MenuItem
                href={{
                  to: "/party/$partyId/settings",
                  params: { partyId },
                }}
              >
                <Icon icon="lucide.settings" width={20} height={20} className="mr-3" />
                <span className="leading-tight">
                  <Trans>Settings</Trans>
                </span>
              </MenuItem>

              <MenuItem
                className="text-danger-600 dark:text-danger-400"
                onAction={() => setIsLeaveDialogOpen(true)}
              >
                <Icon icon="lucide.log-out" width={20} height={20} className="mr-3" />
                <span className="leading-tight">
                  <Trans>Leave party</Trans>
                </span>
              </MenuItem>
            </Menu>
          </Popover>
        </MenuTrigger>
      </FloatingHeader>

      <SharePartySheet
        partyId={partyId}
        partyName={party.name}
        partyTitle={partyTitle}
        isOpen={isShareSheetOpen}
        onOpenChange={setIsShareSheetOpen}
      />

      <LeavePartyDialog
        party={party}
        isOpen={isLeaveDialogOpen}
        onOpenChange={setIsLeaveDialogOpen}
        onConfirmAction={onLeaveParty}
      />

      <div className="h-full overflow-hidden">
        <AnimatedTabs
          variant="floating"
          progress={tabProgress}
          label={partyTitle}
          selectedTab={selectedTab}
          selectionChangeAction={selectedTabChangeAction}
          tabs={[
            {
              id: "expenses",
              label: t`Expenses`,
              node: <ExpenseLog onInvite={openShareSheet} />,
              icon: "lucide.scroll-text",
            },
            {
              id: "balances",
              label: t`Balances`,
              node: (
                <Suspense fallback={null}>
                  <Balances
                    panelRef={balancesTabPanelRef}
                    sortedBy={balancesSortedBy}
                    onRefresh={refreshBalances}
                  />
                </Suspense>
              ),
              panelRef: balancesTabPanelRef,
              panelClassName:
                "navigation-scroll px-safe pt-(--navigation-top) motion-safe:transition-[padding-top] motion-safe:duration-250 motion-safe:ease-out-strong",
              icon: "lucide.scale",
            },
          ]}
        />
      </div>
    </div>
  );
}

// Keep the outgoing names stable while the live perspective changes underneath.
function ViewingAsBanner({
  partyId,
  participantName,
  myName,
  onReturn,
}: {
  partyId: string;
  participantName: string;
  myName: string;
  onReturn: () => void;
}) {
  const present = useIsPresent();
  const reducedMotion = useReducedMotion();

  return (
    <m.div
      className="pointer-events-auto mt-2"
      inert={!present}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.96 }}
      transition={{ duration: reducedMotion ? 0.1 : 0.2, ease: [0.23, 1, 0.32, 1] }}
    >
      <div className="navigation-glass flex h-12 items-center gap-2 p-1.5">
        <RowLink
          href={{ to: "/party/$partyId/who", params: { partyId } }}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-full py-1.5 pr-2 pl-2.5"
        >
          <Icon
            icon="lucide.eye"
            aria-hidden="true"
            className="text-accent-600 dark:text-accent-400 size-4 shrink-0"
          />
          <span className="truncate text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>
              Viewing as{" "}
              <strong className="font-semibold text-neutral-950 dark:text-neutral-50">
                {participantName}
              </strong>
            </Trans>
          </span>
        </RowLink>
        <Button
          color="neutral"
          size="xs"
          className="w-auto max-w-[46%] shrink-0 font-semibold"
          onPress={onReturn}
        >
          <span className="truncate">
            <Trans>Back to {myName}</Trans>
          </span>
        </Button>
      </div>
    </m.div>
  );
}

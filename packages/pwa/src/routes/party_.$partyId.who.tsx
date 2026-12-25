import { useParticipantSearch } from "#src/hooks/useParticipantSearch.ts";
import { ConfirmNamesake, NamesakeDetails } from "#src/components/ConfirmNamesake.tsx";
import { showPartyEntryToast } from "#src/lib/partyEntryToast.ts";
import { ParticipantRadio, ParticipantSearch } from "#src/components/ParticipantPicker.tsx";
import { getDuplicateParticipantNumbers } from "#src/lib/participantNames.ts";
import { ParticipantBadge } from "#src/components/ParticipantBadge.tsx";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { useBackNavigation } from "#src/hooks/useBackNavigation.ts";
import { parentAt } from "#src/lib/routeParents.ts";
import { optionalAppPathSchema } from "#src/lib/routerSearch.ts";
import { Trans, useLingui } from "@lingui/react/macro";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import { useParty } from "#src/hooks/useParty.js";
import { usePartyList } from "#src/hooks/usePartyList.js";
import { usePartyParticipants } from "#src/hooks/usePartyParticipants.js";
import { guardPartyExists } from "#src/lib/guards.js";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import {
  ModalSheet,
  ModalSheetContent,
  ModalSheetDescription,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useNavigate, useRouter } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import {
  abandonPendingJoin,
  abandonPendingSelection,
  getLiveMembership,
  joinPartyAsNewParticipant,
  JoinPartyValidationError,
  selectExistingParticipant as selectExistingPartyParticipant,
  type PendingPartyJoin,
  type PendingPartySelection,
} from "#src/lib/joinParty.ts";
import { createSubmissionState, submitThenNavigate } from "#src/lib/submitThenNavigate.ts";
import { validatePartyParticipantName } from "#src/lib/validation.ts";
import type { Party, PartyParticipant } from "#src/models/party.ts";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { RadioGroup } from "react-aria-components";
import { toast } from "sonner";

interface WhoSearchParams {
  redirectTo?: string;
}

export const Route = createFileRoute("/party_/$partyId/who")({
  // Not the party: someone who has not joined it is sent straight back here from there.
  parent: parentAt("/"),
  component: Who,
  pendingComponent: PartyPendingComponent,
  validateSearch: (search): WhoSearchParams => {
    // Where to go after joining, when it is a path in this app
    return {
      redirectTo: optionalAppPathSchema.parse(search.redirectTo),
    };
  },
  async loader({ context, params }) {
    await guardPartyExists(params.partyId, context);
  },
});

interface WhoFormValues {
  /** The chosen existing participant's ID, or empty before a choice. */
  participantId: string;
}

/** The profile name, when it is usable as a participant name, to suggest for a new one. */
function getSuggestedName(username: string | undefined): string {
  const name = (username ?? "").trim();

  // A legacy profile name too long for a participant would only be rejected.
  return validatePartyParticipantName(name) === null ? name : "";
}

function Who() {
  const { t } = useLingui();
  const params = Route.useParams();
  const search = Route.useSearch();
  const repo = useRepo();
  const { party } = useParty(params.partyId);

  // SAFETY: useParty above already rejected a malformed ID and loaded this party document.
  const [, partyHandle] = useSuspenseDocument<Party>(params.partyId as Party["id"], {
    required: true,
  });

  const { partyList, partyListHandle } = usePartyList();
  const navigate = useNavigate();
  const router = useRouter();
  const goBack = useBackNavigation();
  const partyName = party.name;
  const headingId = useId();
  const newNameInputId = useId();
  const joinHeader = useRef<HTMLElement>(null);
  const joinFooter = useRef<HTMLDivElement>(null);
  const [isAddSelfOpen, setIsAddSelfOpen] = useState(false);
  const [newName, setNewName] = useState(() => getSuggestedName(partyList.username));
  // Once the user edits the name, reopening the sheet keeps their text, such as after a
  // failed save, instead of resetting it to the profile name.
  const [isNewNameEdited, setIsNewNameEdited] = useState(false);
  const [isNewNameTouched, setIsNewNameTouched] = useState(false);
  const [isJoiningAsNew, setIsJoiningAsNew] = useState(false);
  const newNameError = validatePartyParticipantName(newName);
  const showNewNameError = isNewNameTouched && newNameError !== null;
  // Changes synchronously, so a second tap cannot add the user twice, even while the
  // navigation away from this page is still pending.
  const submissionRef = useRef(createSubmissionState<void>());
  const pendingJoinRef = useRef<PendingPartyJoin | null>(null);
  // A failed profile flush leaves the membership written in memory; the retry must still
  // count as joining (analytics and welcome toast) rather than as switching identity, and
  // picking someone else gives the first participant its own details back.
  const pendingSelectionRef = useRef<PendingPartySelection | null>(null);
  const [isJoinRetained, setIsJoinRetained] = useState(false);
  // The participant a join as someone new added before it failed. It is not offered as an
  // existing participant: it is the user's own unfinished join, which picking someone else
  // removes.
  const [pendingJoinParticipantId, setPendingJoinParticipantId] = useState<string | null>(null);

  const [pendingSelectionParticipantId, setPendingSelectionParticipantId] = useState<string | null>(
    null,
  );

  const [hasPendingJoiningSelection, setHasPendingJoiningSelection] = useState(false);
  const [isPendingJoinCleanupFailed, setIsPendingJoinCleanupFailed] = useState(false);

  // From the first tap until storing or opening the party fails, so nothing changes while
  // either is in flight.
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [failedSwitchId, setFailedSwitchId] = useState<string>();
  // Set once the choice is stored and only opening the party failed: a retry only opens it,
  // so the choice can no longer be changed.
  const [isStored, setIsStored] = useState(false);
  const isLocked = isSubmitting || isStored;

  // Read live, so a membership synced from another device while this page is open counts.
  const liveMembership = getLiveMembership(partyList, party);
  const hasLiveMembership = liveMembership !== undefined;

  const isOwnPendingMembership =
    liveMembership !== undefined &&
    (liveMembership.id === pendingJoinParticipantId ||
      liveMembership.id === pendingSelectionParticipantId);

  const hasSyncedOtherMembership = liveMembership !== undefined && !isOwnPendingMembership;

  const needsToJoin =
    !hasLiveMembership || (isJoinRetained && (isLocked || !hasSyncedOtherMembership));

  const hasPendingJoinAttempt = pendingJoinParticipantId !== null || hasPendingJoiningSelection;

  const shouldAbandonJoinOnSync =
    hasSyncedOtherMembership && !isAddSelfOpen && !isLocked && hasPendingJoinAttempt;

  const isWaitingForJoinCleanup = shouldAbandonJoinOnSync && !isPendingJoinCleanupFailed;

  useEffect(() => {
    if (!shouldAbandonJoinOnSync) return;

    let cancelled = false;

    async function cleanupAbandonedJoin() {
      setIsPendingJoinCleanupFailed(false);

      try {
        if (pendingJoinRef.current) {
          await abandonPendingJoin({ repo, partyHandle, partyListHandle, pendingJoinRef });
        }

        if (pendingSelectionRef.current?.isJoining) {
          const syncedMembershipId = getLiveMembership(
            partyListHandle.doc(),
            partyHandle.doc(),
          )?.id;

          await abandonPendingSelection({
            repo,
            partyHandle,
            partyListHandle,
            pendingSelectionRef,
            keepDetailsForParticipantId: syncedMembershipId,
          });
        }

        if (!cancelled) setIsJoinRetained(false);
      } catch {
        // Leave cleanup refs intact if storage is still failing so a later switch can retry.
        if (!cancelled) setIsPendingJoinCleanupFailed(true);
      } finally {
        if (!cancelled) {
          setPendingJoinParticipantId(pendingJoinRef.current?.participantId ?? null);
          setPendingSelectionParticipantId(
            pendingSelectionRef.current?.writtenParticipantId ?? null,
          );
          setHasPendingJoiningSelection(pendingSelectionRef.current?.isJoining === true);
        }
      }
    }

    void cleanupAbandonedJoin();

    return () => {
      cancelled = true;
    };
  }, [shouldAbandonJoinOnSync, repo, partyHandle, partyListHandle]);

  async function leave() {
    if (search.redirectTo) {
      await navigate({ href: search.redirectTo, replace: true });

      return;
    }

    if (!needsToJoin && router.canGoBack()) {
      goBack();

      return;
    }

    await navigate({ to: "..", replace: true });
  }

  async function submitThenLeave(submit: () => Promise<void>) {
    setIsPendingJoinCleanupFailed(false);
    setIsSubmitting(true);

    try {
      await submitThenNavigate(submissionRef.current, { submit, navigate: leave });
    } catch (error) {
      setIsSubmitting(false);

      if (submissionRef.current.completed) setIsStored(true);

      if (error instanceof JoinPartyValidationError) {
        setIsNewNameTouched(true);
        document.getElementById(newNameInputId)?.focus();

        return;
      }

      if (submissionRef.current.completed) {
        toast.error(t`Could not open the party`);
      } else if (needsToJoin) {
        toast.error(t`Could not join the party`);
      } else {
        // A failed flush can leave the new identity selected in memory. Keep a retry
        // available even though that row now represents the current participant.
        setFailedSwitchId(pendingSelectionRef.current?.writtenParticipantId);
        toast.error(t`Could not save your identity change`);
      }
    } finally {
      setPendingJoinParticipantId(pendingJoinRef.current?.participantId ?? null);
      setPendingSelectionParticipantId(pendingSelectionRef.current?.writtenParticipantId ?? null);
      setHasPendingJoiningSelection(pendingSelectionRef.current?.isJoining === true);
    }
  }

  function openAddSelf() {
    if (!isNewNameEdited) {
      setNewName(getSuggestedName(partyListHandle.doc().username));
      setIsNewNameTouched(false);
    }

    setIsAddSelfOpen(true);
  }

  async function joinAsNewParticipant() {
    const submission = submissionRef.current;

    if (submission.isBusy) return;

    const currentMembership = getLiveMembership(partyListHandle.doc(), partyHandle.doc());

    // A membership written by an attempt that did not finish is this device's own.
    const isAlreadyMember =
      currentMembership !== undefined &&
      currentMembership.id !== pendingJoinRef.current?.participantId &&
      pendingSelectionRef.current?.writtenParticipantId !== currentMembership.id;

    // The name is only needed when the user is actually added.
    if (!submission.completed && !isAlreadyMember && newNameError) {
      setIsNewNameTouched(true);
      document.getElementById(newNameInputId)?.focus();

      return;
    }

    setIsJoinRetained(true);
    setIsJoiningAsNew(true);

    try {
      await submitThenLeave(async () => {
        const joined = await joinPartyAsNewParticipant({
          repo,
          partyHandle,
          partyListHandle,
          name: newName,
          pendingJoinRef,
          pendingSelectionRef,
        });

        const participantName = joined.name;

        if (joined.status === "joined") {
          showPartyEntryToast(t({ message: `Welcome to the party, ${participantName}!` }));
        } else {
          showPartyEntryToast(t({ message: `You're already in this party as ${participantName}` }));
        }
      });
    } finally {
      // Still busy while the app moves into the party; released only when that failed.
      if (!submission.isBusy) setIsJoiningAsNew(false);
    }
  }

  async function selectExistingParticipant(participantId: string, confirmedName?: string) {
    if (submissionRef.current.isBusy) return;

    const pendingSelection = pendingSelectionRef.current;

    // A retry after a failed flush still counts as joining, so "add myself" stays available.
    if (needsToJoin && (!hasLiveMembership || pendingSelection?.isJoining)) setIsJoinRetained(true);

    await submitThenLeave(async () => {
      if (!needsToJoin && pendingSelectionRef.current?.isJoining) {
        const syncedMembershipId = getLiveMembership(partyListHandle.doc(), partyHandle.doc())?.id;

        await abandonPendingSelection({
          repo,
          partyHandle,
          partyListHandle,
          pendingSelectionRef,
          keepDetailsForParticipantId: syncedMembershipId,
        });
      }

      const selected = await selectExistingPartyParticipant({
        repo,
        partyHandle,
        partyListHandle,
        participantId,
        confirmedName,
        pendingSelectionRef,
        pendingJoinRef,
      });

      const participantName = selected.name;

      if (selected.status === "joined") {
        showPartyEntryToast(t({ message: `Welcome to the party, ${participantName}!` }));
      } else if (selected.status === "already-member") {
        showPartyEntryToast(t({ message: `You're already in this party as ${participantName}` }));
      } else {
        showPartyEntryToast(t`You're now ${participantName} in this party`);
      }
    });
  }

  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const form = useForm({
    defaultValues: {
      participantId: liveMembership?.id ?? "",
    } satisfies WhoFormValues,
    onSubmit: async ({ value }) => {
      if (!value.participantId) return;

      if (!submissionRef.current.completed && duplicateNumbers.has(value.participantId)) {
        setConfirmingId(value.participantId);

        return;
      }

      await selectExistingParticipant(value.participantId);
    },
  });

  const formId = useId();

  const { active: activeParticipants } = usePartyParticipants();

  const participants = activeParticipants.filter(
    (participant) => participant.id !== pendingJoinParticipantId,
  );

  const { query, setQuery, showSearch, visible } = useParticipantSearch(participants);
  const duplicateNumbers = getDuplicateParticipantNumbers(participants);
  const confirming = participants.find((participant) => participant.id === confirmingId);

  if (!needsToJoin && !isAddSelfOpen) {
    return (
      <PerspectiveSwitcher
        party={party}
        duplicateNumbers={duplicateNumbers}
        participants={participants}
        leave={leave}
        switchIdentity={selectExistingParticipant}
        failedSwitchId={failedSwitchId}
        isLocked={isLocked || isWaitingForJoinCleanup}
        isStored={isStored}
      />
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader
        ref={joinHeader}
        titleId={headingId}
        title={t`Who are you?`}
        subtitle={
          showSearch ? (
            <form.Subscribe selector={(state) => state.values.participantId}>
              {(id) => (
                <output className="block truncate text-sm font-medium text-neutral-600 empty:hidden dark:text-neutral-400">
                  {participants.find((person) => person.id === id)?.name}
                </output>
              )}
            </form.Subscribe>
          ) : null
        }
      >
        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting, state.isDirty]}>
          {([canSubmit, isSubmitting, isDirty]) =>
            canSubmit && isDirty ? (
              <Suspense fallback={null}>
                <IconButton
                  icon="lucide.check"
                  className="size-12 shrink-0"
                  aria-label={isSubmitting ? t`Submitting...` : t`Save`}
                  color="accent"
                  type="submit"
                  form={formId}
                  isDisabled={isSubmitting}
                />
              </Suspense>
            ) : null
          }
        </form.Subscribe>
      </ScreenHeader>

      <div className="container flex flex-1 flex-col gap-2 px-4">
        <div className="mb-4 flex flex-col gap-2 px-1 pt-2">
          <p className="text-neutral-600 dark:text-neutral-400">
            <Trans>
              Pick your name to join{" "}
              <span className="font-medium text-neutral-950 dark:text-neutral-50">{partyName}</span>
              , so you see the expenses and balances that matter to you.
            </Trans>
          </p>
        </div>

        {showSearch ? (
          <ParticipantSearch value={query} onChange={setQuery} isDisabled={isLocked} />
        ) : null}

        <form
          id={formId}
          onFocusCapture={({ target }) => {
            const row = target.closest("label");

            if (!row) return;

            // Native focus scrolling sees only the hidden radio, not its label or sticky bars.
            requestAnimationFrame(() => {
              if (document.activeElement !== target || !joinFooter.current) return;

              const { top, bottom } = row.getBoundingClientRect();
              const lowerEdge = joinFooter.current.getBoundingClientRect().top;

              const upperEdge = Math.max(
                0,
                joinHeader.current?.getBoundingClientRect().bottom ?? 0,
              );

              if (bottom > lowerEdge) window.scrollBy(0, bottom - lowerEdge);
              else if (top < upperEdge) window.scrollBy(0, top - upperEdge);
            });
          }}
          onSubmit={(event) => {
            event.preventDefault();
            void form.handleSubmit();
          }}
        >
          <form.Field name="participantId">
            {(field) => (
              <RadioGroup
                aria-labelledby={headingId}
                // Reset React Aria's last focused radio when filtering it out. Keep the
                // actual selection in the form so clearing the filter restores the check.
                key={query}
                value={visible.find((person) => person.id === field.state.value)?.id ?? null}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
                isDisabled={isLocked}
                className="surface flex flex-col divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10"
              >
                {visible.map((participant) => (
                  <ParticipantRadio
                    key={participant.id}
                    value={participant.id}
                    name={participant.name}
                    description={
                      <NamesakeDetails
                        party={party}
                        participantId={participant.id}
                        option={duplicateNumbers.get(participant.id)}
                      />
                    }
                  />
                ))}
              </RadioGroup>
            )}
          </form.Field>
          {showSearch && visible.length === 0 ? (
            <output className="block py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
              <Trans>No matching participants</Trans>
            </output>
          ) : null}
        </form>

        <div
          ref={joinFooter}
          className="pb-safe-offset-6 navigation-footer sticky bottom-0 -mx-4 mt-auto flex flex-col gap-3 px-4 pt-4"
        >
          <div className="flex items-center gap-3">
            <span aria-hidden className="h-px flex-1 bg-neutral-950/10 dark:bg-white/10" />
            <span className="text-sm text-neutral-500 dark:text-neutral-400">
              <Trans>Not on the list?</Trans>
            </span>
            <span aria-hidden className="h-px flex-1 bg-neutral-950/10 dark:bg-white/10" />
          </div>

          <Button
            color="neutral"
            size="lg"
            className="gap-3 px-5 font-semibold"
            aria-haspopup="dialog"
            isDisabled={isLocked}
            onPress={openAddSelf}
          >
            <Icon icon="lucide.user-plus" className="size-5 shrink-0" />
            <span className="flex-1 text-start">
              <Trans>Join as someone new</Trans>
            </span>
            <Icon
              icon="lucide.chevron-right"
              className="size-5 shrink-0 text-neutral-400 dark:text-neutral-500"
            />
          </Button>
        </div>
      </div>

      {confirming && (
        <ConfirmNamesake
          name={confirming.name}
          details={
            <NamesakeDetails
              party={party}
              participantId={confirming.id}
              option={duplicateNumbers.get(confirming.id)}
            />
          }
          onDismiss={() => setConfirmingId(null)}
          onConfirm={() => {
            setConfirmingId(null);
            void selectExistingParticipant(confirming.id, confirming.name);
          }}
        />
      )}

      <ModalSheet
        isOpen={isAddSelfOpen}
        onOpenChange={(open) => {
          if (!isJoiningAsNew) setIsAddSelfOpen(open);
        }}
        isDismissable={!isJoiningAsNew && !isLocked}
      >
        <ModalSheetHeader>
          <ModalSheetSection className="flex flex-col gap-1 pt-1">
            <ModalSheetTitle className="text-2xl font-bold">
              <Trans>Join as someone new</Trans>
            </ModalSheetTitle>
            <ModalSheetDescription className="text-base">
              <Trans>Everyone in {partyName} will see this name.</Trans>
            </ModalSheetDescription>
          </ModalSheetSection>
        </ModalSheetHeader>
        <ModalSheetContent>
          <ModalSheetSection>
            <form
              noValidate
              className="flex flex-col gap-5 pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                void joinAsNewParticipant();
              }}
            >
              <AppTextField
                id={newNameInputId}
                label={t`Your name`}
                isRequired
                validationBehavior="aria"
                value={newName}
                onChange={(value) => {
                  setNewName(value);
                  setIsNewNameEdited(true);
                }}
                onBlur={() => {
                  if (newName.trim()) setIsNewNameTouched(true);
                }}
                autoComplete="name"
                // eslint-disable-next-line jsx-a11y/no-autofocus -- The sheet opens to type this name.
                autoFocus
                isDisabled={isLocked}
                errorMessage={showNewNameError ? (newNameError ?? undefined) : undefined}
                isInvalid={showNewNameError}
                className="[&_input]:h-12 [&_input]:text-base"
              />

              <Button
                color="accent"
                size="lg"
                type="submit"
                className="font-semibold"
                isPending={isJoiningAsNew}
              >
                <Trans>Join party</Trans>
              </Button>
            </form>
          </ModalSheetSection>
        </ModalSheetContent>
      </ModalSheet>
    </div>
  );
}

function PerspectiveSwitcher({
  party,
  duplicateNumbers,
  participants,
  leave,
  switchIdentity,
  failedSwitchId,
  isLocked,
  isStored,
}: {
  party: Party;
  duplicateNumbers: ReadonlyMap<string, number>;
  participants: PartyParticipant[];
  leave: () => Promise<void>;
  switchIdentity: (id: string) => Promise<void>;
  failedSwitchId?: string;
  isLocked: boolean;
  isStored: boolean;
}) {
  const { t } = useLingui();
  const headingId = useId();

  const {
    currentParticipant: me,
    viewingParticipant,
    isViewingAsOther,
    setViewingParticipant,
    clearViewingParticipant,
  } = useViewingParticipant();

  const [selectedId, setSelectedId] = useState(viewingParticipant.id);
  const { query, setQuery, showSearch, visible } = useParticipantSearch(participants);
  const [confirming, setConfirming] = useState(false);
  const selected = participants.find((person) => person.id === selectedId) ?? me;
  const name = selected.name;
  const myName = me.name;
  const partyName = party.name;

  function view() {
    setViewingParticipant(selected.id);
    showPartyEntryToast(t`Viewing as ${name}`);
    void leave();
  }

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader titleId={headingId} title={t`Switch perspective`} />
      <div className="container flex flex-1 flex-col gap-2 px-4">
        <div className="mb-3 flex flex-col gap-2 px-1 pt-2">
          <p className="text-neutral-600 dark:text-neutral-400">
            <Trans>
              You're {myName} in {partyName}. Pick someone to view their balances and expenses.
            </Trans>
          </p>
        </div>
        {showSearch ? <ParticipantSearch value={query} onChange={setQuery} /> : null}
        <RadioGroup
          aria-labelledby={headingId}
          value={selected.id}
          onChange={setSelectedId}
          isDisabled={isLocked}
          className="surface flex flex-col divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10"
        >
          {visible.map((person) => (
            <ParticipantRadio
              key={person.id}
              value={person.id}
              name={person.name}
              description={
                <NamesakeDetails
                  party={party}
                  participantId={person.id}
                  option={duplicateNumbers.get(person.id)}
                />
              }
            >
              <ParticipantBadge participantId={person.id} showYou />
            </ParticipantRadio>
          ))}
        </RadioGroup>
        {visible.length === 0 ? (
          <output className="py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
            <Trans>No matching participants</Trans>
          </output>
        ) : null}
      </div>
      <div className="pb-safe-offset-4 navigation-footer sticky bottom-0 container mt-4 flex flex-col gap-2 px-4 pt-3 text-center">
        {isStored ? (
          <Button
            color="accent"
            size="lg"
            className="px-5 font-semibold"
            onPress={() => void leave()}
          >
            <Trans>Open party</Trans>
          </Button>
        ) : selected.id !== me.id ? (
          <>
            <Button
              color="accent"
              size="lg"
              className="gap-2 px-5 font-semibold"
              onPress={view}
              isDisabled={isLocked}
            >
              <Icon icon="lucide.eye" className="size-5 shrink-0" />
              <span className="flex min-w-0 items-center whitespace-pre">
                <Trans>
                  View as <span className="truncate">{name}</span> (read-only)
                </Trans>
              </span>
            </Button>
            <Button
              color="neutral"
              size="lg"
              className="px-5 font-semibold"
              aria-haspopup="dialog"
              isDisabled={isLocked}
              onPress={() => setConfirming(true)}
            >
              <span className="truncate">
                <Trans>Switch my identity to {name}</Trans>
              </span>
            </Button>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              <Trans>
                Switching identity changes the default payer and who receives your payment details.
              </Trans>
            </p>
          </>
        ) : failedSwitchId === me.id ? (
          <Button
            color="accent"
            size="lg"
            className="px-5 font-semibold"
            isPending={isLocked}
            onPress={() => void switchIdentity(me.id)}
          >
            <Trans>Retry</Trans>
          </Button>
        ) : isViewingAsOther ? (
          <Button
            color="accent"
            size="lg"
            className="px-5 font-semibold"
            isDisabled={isLocked}
            onPress={() => {
              clearViewingParticipant();
              void leave();
            }}
          >
            <span className="truncate">
              <Trans>Back to my view ({myName})</Trans>
            </span>
          </Button>
        ) : (
          <p className="py-3 text-neutral-600 dark:text-neutral-400">
            <Trans>Viewing as yourself ({myName})</Trans>
          </p>
        )}
      </div>
      <ModalSheet
        aria-label={t`Switch identity to ${name}?`}
        isOpen={confirming && selected.id !== me.id}
        onOpenChange={setConfirming}
        isDismissable={!isLocked}
      >
        <ModalSheetHeader>
          <ModalSheetSection>
            <ModalSheetTitle className="text-2xl font-bold wrap-anywhere">
              <Trans>Switch identity to {name}?</Trans>
            </ModalSheetTitle>
            <NamesakeDetails
              party={party}
              participantId={selected.id}
              option={duplicateNumbers.get(selected.id)}
            />
            <ModalSheetDescription>
              <Trans>This changes who you are in this party across your devices.</Trans>
            </ModalSheetDescription>
          </ModalSheetSection>
        </ModalSheetHeader>
        <ModalSheetContent>
          <ModalSheetSection className="flex flex-col gap-3 pt-3">
            <ul className="mb-2 flex flex-col gap-3 rounded-2xl bg-neutral-100 p-3.5 text-sm text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
              <li className="flex items-start gap-3">
                <Icon
                  icon="lucide.wallet"
                  className="mt-0.5 size-4 shrink-0 text-neutral-500 dark:text-neutral-400"
                />
                <span className="wrap-anywhere">
                  <Trans>
                    Future changes to your payment details and avatar will sync to {name}.
                  </Trans>
                </span>
              </li>
              <li className="flex items-start gap-3">
                <Icon
                  icon="lucide.receipt-text"
                  className="mt-0.5 size-4 shrink-0 text-neutral-500 dark:text-neutral-400"
                />
                <span className="wrap-anywhere">
                  <Trans>{name} will be the default payer for new expenses.</Trans>
                </span>
              </li>
              <li className="flex items-start gap-3">
                <Icon
                  icon="lucide.users"
                  className="mt-0.5 size-4 shrink-0 text-neutral-500 dark:text-neutral-400"
                />
                <span className="wrap-anywhere">
                  <Trans>Others will see you as {name} when you edit an expense.</Trans>
                </span>
              </li>
            </ul>
            <Button
              color="accent"
              size="lg"
              className="px-5 font-semibold"
              isPending={isLocked}
              onPress={() => {
                setConfirming(false);
                void switchIdentity(selected.id);
              }}
            >
              <span className="truncate">
                <Trans>Switch identity to {name}</Trans>
              </span>
            </Button>
            <Button
              color="neutral"
              size="lg"
              className="px-5 font-semibold"
              isDisabled={isLocked}
              onPress={() => setConfirming(false)}
            >
              <Trans>Cancel</Trans>
            </Button>
          </ModalSheetSection>
        </ModalSheetContent>
      </ModalSheet>
    </div>
  );
}

import { parentAt } from "#src/lib/routeParents.ts";
import { optionalSearchTextSchema } from "#src/lib/routerSearch.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { BackButton } from "#src/components/BackButton.js";
import { useParty } from "#src/hooks/useParty.js";
import { usePartyList } from "#src/hooks/usePartyList.js";
import { usePartyParticipants } from "#src/hooks/usePartyParticipants.js";
import { guardPartyExists } from "#src/lib/guards.js";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { cn } from "@trizum/ui/utils";
import { useForm } from "@tanstack/react-form";
import { createFileRoute, useNavigate } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import {
  joinPartyAsNewParticipant,
  JoinPartyValidationError,
  type PendingPartyJoin,
} from "#src/lib/joinParty.ts";
import { createProfileParticipant } from "#src/lib/createParty.ts";
import { markOnboardingCompleted } from "#src/lib/onboardingState.ts";
import { validatePartyParticipantName } from "#src/lib/validation.ts";
import type { Party } from "#src/models/party.ts";
import { Suspense, useId, useRef, useState, type ReactNode } from "react";
import { Radio, RadioGroup } from "react-aria-components";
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
    // Save redirectTo path search param if it exists
    return {
      redirectTo: optionalSearchTextSchema.parse(search.redirectTo),
    };
  },
  async loader({ context, params }) {
    await guardPartyExists(params.partyId, context);
  },
});

interface WhoFormValues {
  participantId: string;
}

/** The choice for someone not on the list yet. Participant IDs are UUIDs, so it never clashes. */
const NEW_PARTICIPANT = "new-participant";

function Who() {
  const params = Route.useParams();
  const search = Route.useSearch();
  const repo = useRepo();
  const { party, setParticipantDetails } = useParty(params.partyId);

  // SAFETY: useParty above already rejected a malformed ID and loaded this party document.
  const [, partyHandle] = useSuspenseDocument<Party>(params.partyId as Party["id"], {
    required: true,
  });

  const { partyList, partyListHandle, addPartyToList } = usePartyList();
  const navigate = useNavigate();
  const partyName = party.name;
  const newNameInputId = useId();
  const [newName, setNewName] = useState(() => partyList.username.trim());
  const [isNewNameTouched, setIsNewNameTouched] = useState(false);
  const newNameError = validatePartyParticipantName(newName);
  // Set synchronously, so a second tap cannot add the user twice.
  const isJoiningRef = useRef(false);
  const pendingJoinRef = useRef<PendingPartyJoin | null>(null);

  const [needsToJoin] = useState(
    () =>
      partyList.parties[party.id] !== true ||
      partyList.participantInParties?.[party.id] === undefined,
  );

  function leave() {
    if (search.redirectTo) {
      void navigate({ href: search.redirectTo, replace: true });

      return;
    }

    void navigate({ to: "..", replace: true });
  }

  async function joinAsNewParticipant() {
    if (isJoiningRef.current) return;

    if (newNameError) {
      setIsNewNameTouched(true);
      document.getElementById(newNameInputId)?.focus();

      return;
    }

    isJoiningRef.current = true;

    try {
      const joined = await joinPartyAsNewParticipant({
        repo,
        partyHandle,
        partyListHandle,
        name: newName,
        pendingJoinRef,
      });

      const participantName = joined.name;

      markOnboardingCompleted();
      toast.success(t({ message: `Welcome to the party, ${participantName}!` }));
      leave();
    } catch (error) {
      if (error instanceof JoinPartyValidationError) {
        setIsNewNameTouched(true);

        return;
      }

      toast.error(t`Could not join the party`);
    } finally {
      isJoiningRef.current = false;
    }
  }

  async function onSaveSettings(values: WhoFormValues) {
    if (values.participantId === NEW_PARTICIPANT) {
      await joinAsNewParticipant();

      return;
    }

    if (isJoiningRef.current) return;

    const participant = party.participants[values.participantId];
    const participantName = participant.name;
    const currentPartyList = partyListHandle.doc();
    const previousParticipantId = currentPartyList.participantInParties?.[party.id];

    const isJoining =
      currentPartyList.parties[party.id] !== true || previousParticipantId === undefined;

    isJoiningRef.current = true;

    try {
      if (isJoining) {
        const detached = createProfileParticipant(
          participant.id,
          participantName,
          currentPartyList,
        );

        setParticipantDetails(participant.id, {
          phone: detached.phone,
          paymentMethods: detached.paymentMethods,
          avatarId: detached.avatarId,
        });
        await repo.flush([partyHandle.documentId]);
      }

      addPartyToList(party.id, participant.id);
      await repo.flush([partyListHandle.documentId]);

      if (isJoining) {
        trackEvent("party_joined");
        markOnboardingCompleted();
        toast.success(t({ message: `Welcome to the party, ${participantName}!` }));
      } else {
        if (previousParticipantId !== participant.id) trackEvent("party_participant_switched");
        toast.success(t({ message: `You're now seeing the party as ${participantName}` }));
      }

      leave();
    } catch {
      toast.error(t`Could not join the party`);
    } finally {
      isJoiningRef.current = false;
    }
  }

  const form = useForm({
    defaultValues: {
      participantId: partyList.participantInParties?.[party.id] ?? "",
    },
    onSubmit: async ({ value }) => {
      await onSaveSettings(value);
    },
  });

  const formId = useId();

  const { active: participants } = usePartyParticipants();

  return (
    <div className="flex min-h-full flex-col">
      <div className="mt-safe container flex h-16 items-center px-2">
        <BackButton />

        <h1 className="max-h-12 truncate px-4 text-xl font-medium">
          <Trans>Who are you?</Trans>
        </h1>

        <div className="flex-1" />

        <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting, state.isDirty]}>
          {([canSubmit, isSubmitting, isDirty]) =>
            canSubmit && isDirty ? (
              <Suspense fallback={null}>
                <IconButton
                  icon="lucide.check"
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
      </div>

      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
        className="container mt-2 flex flex-col gap-4 px-2"
      >
        <p className="px-2 whitespace-pre-wrap text-neutral-600 dark:text-neutral-400">
          {needsToJoin ? (
            <Trans>
              To join the <span className="font-medium">{partyName}</span>, please select who you
              are so that we can show you the expenses and stats that matter to you.
            </Trans>
          ) : (
            <Trans>
              Update who you are in this party so that we can show you the expenses and stats that
              matter to you.
            </Trans>
          )}
        </p>

        <form.Field name="participantId">
          {(field) => (
            <RadioGroup
              value={field.state.value}
              onChange={field.handleChange}
              onBlur={field.handleBlur}
              className="flex flex-col gap-2"
            >
              {participants.map((participant) => (
                <ParticipantRadio key={participant.id} value={participant.id}>
                  {participant.name}
                </ParticipantRadio>
              ))}

              {needsToJoin ? (
                <ParticipantRadio value={NEW_PARTICIPANT}>
                  <Trans>I'm not on this list — add myself</Trans>
                </ParticipantRadio>
              ) : null}
            </RadioGroup>
          )}
        </form.Field>

        <form.Subscribe selector={(state) => state.values.participantId}>
          {(participantId) =>
            participantId === NEW_PARTICIPANT ? (
              <div className="surface flex flex-col gap-2 rounded-2xl p-4">
                <AppTextField
                  id={newNameInputId}
                  label={t`Your name`}
                  description={t`Everyone in the party will see this name`}
                  value={newName}
                  onChange={setNewName}
                  onBlur={() => setIsNewNameTouched(true)}
                  autoComplete="name"
                  errorMessage={isNewNameTouched ? (newNameError ?? undefined) : undefined}
                  isInvalid={isNewNameTouched && newNameError !== null}
                />
              </div>
            ) : null
          }
        </form.Subscribe>
      </form>

      <div className="h-16 shrink-0" />
    </div>
  );
}

function ParticipantRadio({ value, children }: { value: string; children: ReactNode }) {
  return (
    <Radio
      value={value}
      className={({ isFocusVisible, isSelected, isPressed }) =>
        cn(
          "surface group relative flex cursor-default rounded-2xl px-4 py-3 outline-hidden transition-colors",
          isSelected && "ring-2 ring-accent-500 ring-inset dark:ring-accent-400",
          isFocusVisible &&
            "ring-2 ring-accent-500 ring-offset-2 ring-offset-neutral-100 dark:ring-accent-400 dark:ring-offset-black",
          isPressed && "bg-neutral-50 dark:bg-neutral-800",
        )
      }
    >
      {({ isSelected }) => (
        <div className="flex w-full items-center justify-between gap-3">
          <div className="flex shrink-0 items-center">
            <Icon
              icon={isSelected ? "lucide.circle-check" : "lucide.circle"}
              className={
                isSelected
                  ? "text-accent-500 dark:text-accent-400"
                  : "text-neutral-400 dark:text-neutral-500"
              }
            />
          </div>
          <div className="flex flex-1 flex-col">
            <div className="text-lg font-semibold">{children}</div>
          </div>
        </div>
      )}
    </Radio>
  );
}

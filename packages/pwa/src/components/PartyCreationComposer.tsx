import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { IconButton } from "@trizum/ui/IconButton";
import { RowButton } from "@trizum/ui/RowButton";
import { FieldError } from "@trizum/ui/fields/Field";
import { Input, TextArea, TextField } from "@trizum/ui/fields/TextField";
import { cn } from "@trizum/ui/utils";
import { useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { EmojiPicker } from "#src/components/EmojiPicker.tsx";
import { InitialAvatar } from "#src/components/InitialAvatar.tsx";
import { CurrencyPickerRow, PartyPresetChips } from "#src/components/PartyDetailsControls.tsx";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import {
  createPartyAndJoin,
  CreatePartyValidationError,
  getParticipantNamesError,
  splitParticipantNames,
  type CreatedPartyResult,
  type PendingPartyCreation,
} from "#src/lib/createParty.ts";
import { getDefaultCurrencyCode, getNameAfterPreset } from "#src/lib/currencies.ts";
import { focusInputIntoView } from "#src/lib/focusInputIntoView.ts";
import { createSubmissionState, submitThenNavigate } from "#src/lib/submitThenNavigate.ts";
import type { CurrencyCode } from "#src/lib/money.ts";
import {
  validatePartyDescription,
  validatePartyParticipantName,
  validatePartyTitle,
} from "#src/lib/validation.ts";
import { DEFAULT_PARTY_SYMBOL } from "#src/models/party.ts";

export type { CreatedPartyResult } from "#src/lib/createParty.ts";

interface DraftFriend {
  id: string;
  name: string;
}

export interface PartyCreationComposerProps {
  /**
   * Called once the party and the creator's membership are stored on this device, usually to
   * navigate into it. The form stays locked until it settles; when it rejects, submitting
   * again calls it again with the same party instead of creating another one.
   */
  onCreated: (result: CreatedPartyResult) => void | Promise<void>;
}

/** Strips the field fill and ring from an input that sits on a surface or the canvas. */
const framelessInput =
  "h-auto rounded-none bg-transparent px-0 py-0 dark:bg-transparent data-[focused]:ring-0 data-[invalid]:ring-0 dark:data-[focused]:ring-0 dark:data-[invalid]:ring-0 data-[invalid]:data-[focused]:ring-0 dark:data-[invalid]:data-[focused]:ring-0";

const rowDivider = "divide-y divide-neutral-950/5 dark:divide-white/10";

/**
 * Party details and members in one form. The party name and the creator's name are
 * required: everyone in the party sees the creator's name. Anyone else can be added now
 * or invited later.
 */
export function PartyCreationComposer({ onCreated }: PartyCreationComposerProps) {
  const { t } = useLingui();
  const repo = useRepo();
  const { partyList, partyListHandle } = usePartyList();
  const nameInputId = useId();
  const descriptionInputId = useId();
  const creatorNameInputId = useId();
  const friendInputId = useId();
  const whoHeadingId = useId();

  const [name, setName] = useState("");
  // Whether the name was filled by a preset, so another preset may replace it.
  const [isNameFromPreset, setIsNameFromPreset] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [symbol, setSymbol] = useState(DEFAULT_PARTY_SYMBOL);
  const [currency, setCurrency] = useState<CurrencyCode>(getDefaultCurrencyCode);
  const [isDescriptionOpen, setIsDescriptionOpen] = useState(false);
  const [description, setDescription] = useState("");

  const [creatorName, setCreatorName] = useState(() => {
    const profileName = (partyList.username ?? "").trim();

    // A legacy profile name too long for a participant would block creating the party.
    return validatePartyParticipantName(profileName) === null ? profileName : "";
  });

  const [creatorNameTouched, setCreatorNameTouched] = useState(false);
  const [friends, setFriends] = useState<DraftFriend[]>([]);
  const [friendDraft, setFriendDraft] = useState("");
  const [friendError, setFriendError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  // Set once the party is stored and only opening it failed: a retry only opens it, so
  // edits would be silently ignored and the fields stay locked instead.
  const [isStored, setIsStored] = useState(false);
  // Locked from the first tap: edits made while the party is stored or opened would be lost.
  const isFormLocked = isCreating || isStored;
  // Changes synchronously, so a second tap cannot create a second party, even while the
  // navigation into the first one is still pending.
  const submissionRef = useRef(createSubmissionState<CreatedPartyResult>());
  const pendingCreationRef = useRef<PendingPartyCreation | null>(null);

  const nameError = validatePartyTitle(name);
  const descriptionError = validatePartyDescription(description);
  const showNameError = nameTouched && nameError !== null;
  const creatorNameError = validatePartyParticipantName(creatorName);
  const showCreatorNameError = creatorNameTouched && creatorNameError !== null;

  function focusField(id: string) {
    document.getElementById(id)?.focus();
  }

  /** Adds the typed names, or keeps them with an error when one is too long. */
  function addFriends() {
    const names = splitParticipantNames(friendDraft);
    const error = getParticipantNamesError(friendDraft);

    if (error) {
      setFriendError(error);

      return;
    }

    if (names.length === 0) {
      focusField(friendInputId);

      return;
    }

    setFriends((current) => [
      ...current,
      ...names.map((friendName) => ({ id: crypto.randomUUID(), name: friendName })),
    ]);
    setFriendDraft("");
  }

  function removeFriend(id: string) {
    setFriends((current) => current.filter((friend) => friend.id !== id));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const submission = submissionRef.current;

    if (submission.isBusy) return;

    // Once the party is stored, submitting again only retries opening it.
    if (!submission.completed) {
      setNameTouched(true);
      setCreatorNameTouched(true);

      if (nameError) {
        focusField(nameInputId);

        return;
      }

      if (isDescriptionOpen && descriptionError) {
        focusField(descriptionInputId);

        return;
      }

      if (creatorNameError) {
        focusField(creatorNameInputId);

        return;
      }

      const pendingError = getParticipantNamesError(friendDraft);

      if (pendingError) {
        setFriendError(pendingError);
        focusField(friendInputId);

        return;
      }
    }

    // Names still typed in the "add friend" field join the list with their own IDs, so a
    // retry after a failed save keeps them instead of adding them again under new IDs.
    const pendingNames = submission.completed ? [] : splitParticipantNames(friendDraft);

    const submittedFriends =
      pendingNames.length > 0
        ? [
            ...friends,
            ...pendingNames.map((friendName) => ({ id: crypto.randomUUID(), name: friendName })),
          ]
        : friends;

    if (pendingNames.length > 0) {
      setFriends(submittedFriends);
      setFriendDraft("");
    }

    setIsCreating(true);

    try {
      await submitThenNavigate(submission, {
        submit: () =>
          createPartyAndJoin({
            repo,
            partyListHandle,
            pendingCreationRef,
            values: {
              name,
              symbol,
              description: isDescriptionOpen ? description : "",
              currency,
              creatorName,
              otherParticipants: submittedFriends,
            },
          }),
        navigate: onCreated,
      });
      // The form stays pending while the app moves into the new party.
    } catch (error) {
      setIsCreating(false);

      if (submission.completed) setIsStored(true);

      if (error instanceof CreatePartyValidationError) {
        if (error.field === "participants") {
          setFriendError(error.message);
        } else if (error.field === "creatorName") {
          setCreatorNameTouched(true);
          focusField(creatorNameInputId);
        } else {
          toast.error(error.message);
        }

        return;
      }

      toast.error(
        submission.completed ? t`Could not open the party` : t`Could not create the party`,
      );
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void onSubmit(event);
      }}
      className="flex flex-1 flex-col"
      noValidate
    >
      <div className="flex flex-col gap-6 pb-6">
        <section aria-label={t`Party details`} className="flex flex-col gap-4 pt-2">
          <EmojiPicker
            variant="hero"
            aria-label={t`Symbol`}
            value={symbol}
            onChange={setSymbol}
            isDisabled={isFormLocked}
          />

          <TextField
            id={nameInputId}
            aria-label={t`Party name`}
            maxLength={50}
            isRequired
            validationBehavior="aria"
            isDisabled={isFormLocked}
            value={name}
            onChange={(value) => {
              setName(value);
              setIsNameFromPreset(false);
            }}
            onBlur={() => {
              if (name) setNameTouched(true);
            }}
            isInvalid={showNameError}
            className="flex flex-col gap-1"
          >
            <Input
              placeholder={t`Party name`}
              className={cn(
                framelessInput,
                "text-3xl leading-tight font-bold tracking-tight text-neutral-950 placeholder:text-neutral-500 dark:text-neutral-50 dark:placeholder:text-neutral-400",
              )}
            />
            <FieldError>{showNameError ? nameError : undefined}</FieldError>
          </TextField>

          <PartyPresetChips
            className="-mx-4 px-4"
            isDisabled={isFormLocked}
            onSelect={(preset) => {
              const nextName = getNameAfterPreset(name, preset, isNameFromPreset);

              setSymbol(preset.symbol);
              setName(nextName);

              if (nextName !== name) setIsNameFromPreset(true);
            }}
          />
        </section>

        <section
          aria-label={t`Party settings`}
          className={cn("surface overflow-hidden rounded-3xl", rowDivider)}
        >
          <CurrencyPickerRow value={currency} onChange={setCurrency} isDisabled={isFormLocked} />

          {isDescriptionOpen ? (
            <TextField
              id={descriptionInputId}
              aria-label={t`Description`}
              maxLength={500}
              isDisabled={isFormLocked}
              value={description}
              onChange={setDescription}
              isInvalid={descriptionError !== null}
              className="flex flex-col gap-1.5 px-4 py-3 transition-[opacity,translate] duration-200 ease-out starting:-translate-y-1 starting:opacity-0"
            >
              <span
                aria-hidden
                className="text-sm font-medium text-neutral-600 dark:text-neutral-400"
              >
                <Trans>Description</Trans>
              </span>
              <TextArea
                placeholder={t`Add a note or description…`}
                // eslint-disable-next-line jsx-a11y/no-autofocus -- The field appears because the user asked to add a description.
                autoFocus
                rows={2}
                className={cn(
                  framelessInput,
                  "min-h-11 resize-none py-0 text-base leading-snug text-neutral-950 dark:text-neutral-50",
                )}
              />
              <FieldError>{descriptionError ?? undefined}</FieldError>
            </TextField>
          ) : (
            <RowButton
              className="flex min-h-14 items-center gap-3 px-4 py-3"
              isDisabled={isFormLocked}
              onPress={() => setIsDescriptionOpen(true)}
            >
              <span className="flex-1 text-base text-neutral-950 dark:text-neutral-50">
                <Trans>Description</Trans>
              </span>
              <span className="text-base text-neutral-400 dark:text-neutral-500">
                <Trans>Optional</Trans>
              </span>
            </RowButton>
          )}
        </section>

        <section aria-labelledby={whoHeadingId} className="surface overflow-hidden rounded-3xl">
          <div className="flex flex-col gap-0.5 px-4 pt-4 pb-2">
            <h2
              id={whoHeadingId}
              className="text-lg font-semibold text-neutral-950 dark:text-neutral-50"
            >
              <Trans>Who's in?</Trans>
            </h2>
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              <Trans>Add friends now or invite them later</Trans>
            </p>
          </div>

          <div className={rowDivider}>
            <TextField
              id={creatorNameInputId}
              aria-label={t`Your name`}
              autoComplete="name"
              isRequired
              validationBehavior="aria"
              isDisabled={isFormLocked}
              value={creatorName}
              onChange={setCreatorName}
              onBlur={() => {
                if (creatorName.trim()) setCreatorNameTouched(true);
              }}
              isInvalid={showCreatorNameError}
              className="flex flex-col gap-1 px-4 py-3"
            >
              <div className="flex items-center gap-3">
                <InitialAvatar name={creatorName} className="size-9 text-sm" />
                <Input
                  placeholder={t`Your name`}
                  className={cn(
                    framelessInput,
                    "min-w-0 flex-1 py-1.5 text-base text-neutral-950 dark:text-neutral-50",
                  )}
                />
                <span className="bg-accent-500/15 text-accent-600 dark:text-accent-400 shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold">
                  <Trans>You</Trans>
                </span>
              </div>
              <FieldError className="pl-12">
                {showCreatorNameError ? creatorNameError : undefined}
              </FieldError>
            </TextField>

            {friends.length > 0 ? (
              <ul aria-label={t`People in this party`} className={rowDivider}>
                {friends.map(({ id, name: friendName }) => (
                  <li key={id} className="flex items-center gap-3 py-1.5 pr-2 pl-4">
                    <InitialAvatar name={friendName} className="size-9 text-sm" />
                    <span className="min-w-0 flex-1 truncate text-base text-neutral-950 dark:text-neutral-50">
                      {friendName}
                    </span>
                    <IconButton
                      icon="lucide.x"
                      aria-label={t`Remove ${friendName}`}
                      className="size-10 shrink-0 text-neutral-500 dark:text-neutral-400"
                      iconClassName="size-4"
                      isDisabled={isFormLocked}
                      onPress={() => removeFriend(id)}
                    />
                  </li>
                ))}
              </ul>
            ) : null}

            <TextField
              id={friendInputId}
              aria-label={t`Add a friend`}
              isDisabled={isFormLocked}
              value={friendDraft}
              onChange={(value) => {
                setFriendDraft(value);
                setFriendError(null);
              }}
              isInvalid={friendError !== null}
              className="flex flex-col gap-1 py-1.5 pr-4 pl-2"
            >
              <div className="flex items-center gap-1">
                <IconButton
                  icon="lucide.plus"
                  aria-label={t`Add friend`}
                  className="size-11 shrink-0 text-neutral-600 dark:text-neutral-400"
                  iconClassName="size-5"
                  slot={null}
                  isDisabled={isFormLocked}
                  onPress={addFriends}
                />
                <Input
                  placeholder={t`Add friend`}
                  enterKeyHint="done"
                  className={cn(
                    framelessInput,
                    "min-w-0 flex-1 py-1.5 text-base text-neutral-950 dark:text-neutral-50",
                  )}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;

                    // Enter confirms an IME composition (such as Japanese input), not the name.
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return;

                    event.preventDefault();
                    const input = event.currentTarget;
                    addFriends();
                    window.requestAnimationFrame(() => focusInputIntoView(input));
                  }}
                />
              </div>
              <FieldError className="pl-12">{friendError ?? undefined}</FieldError>
            </TextField>
          </div>
        </section>
      </div>

      <div className="pb-safe-offset-4 sticky bottom-0 -mx-4 mt-auto bg-neutral-100 px-4 pt-3 dark:bg-black">
        <Button
          color="accent"
          size="lg"
          type="submit"
          className="font-semibold"
          isPending={isCreating}
        >
          <Trans>Create party</Trans>
        </Button>
      </div>
    </form>
  );
}

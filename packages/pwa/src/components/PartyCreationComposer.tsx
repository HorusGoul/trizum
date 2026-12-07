import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { cn } from "@trizum/ui/utils";
import { useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AppEmojiField } from "#src/components/AppEmojiField.tsx";
import { CurrencyQuickPicker, PartyPresetChips } from "#src/components/PartyDetailsControls.tsx";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import {
  createPartyAndJoin,
  CreatePartyValidationError,
  getOptionalParticipantNameError,
  getParticipantNamesError,
  splitParticipantNames,
  type CreatedPartyResult,
  type PendingPartyCreation,
} from "#src/lib/createParty.ts";
import { getDefaultCurrencyCode, getNameAfterPreset } from "#src/lib/currencies.ts";
import { focusInputIntoView } from "#src/lib/focusInputIntoView.ts";
import type { CurrencyCode } from "#src/lib/money.ts";
import { validatePartyDescription, validatePartyTitle } from "#src/lib/validation.ts";
import { DEFAULT_PARTY_SYMBOL } from "#src/models/party.ts";

export type { CreatedPartyResult } from "#src/lib/createParty.ts";

interface DraftFriend {
  id: string;
  name: string;
}

export interface PartyCreationComposerProps {
  /** Called once the party and the creator's membership are stored on this device. */
  onCreated: (result: CreatedPartyResult) => void;
  submitLabel?: string;
  /** Tighter spacing and no description, for onboarding steps. */
  compact?: boolean;
  autoFocusName?: boolean;
  showPresets?: boolean;
}

/**
 * Party details and members in one form. Only the name is required: the creator joins
 * as themselves, and anyone else can be added now or invited later.
 */
export function PartyCreationComposer({
  onCreated,
  submitLabel,
  compact = false,
  autoFocusName = false,
  showPresets = true,
}: PartyCreationComposerProps) {
  const repo = useRepo();
  const { partyList, partyListHandle } = usePartyList();
  const nameInputId = useId();
  const creatorNameInputId = useId();
  const friendInputId = useId();

  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [symbol, setSymbol] = useState(DEFAULT_PARTY_SYMBOL);
  const [currency, setCurrency] = useState<CurrencyCode>(getDefaultCurrencyCode);
  const [isDescriptionOpen, setIsDescriptionOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [creatorName, setCreatorName] = useState(() => partyList.username.trim());
  const [friends, setFriends] = useState<DraftFriend[]>([]);
  const [friendDraft, setFriendDraft] = useState("");
  const [friendError, setFriendError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  // Set synchronously, so a second tap before the next render cannot create a second party.
  const isCreatingRef = useRef(false);
  const pendingCreationRef = useRef<PendingPartyCreation | null>(null);

  const nameError = validatePartyTitle(name);
  const descriptionError = validatePartyDescription(description);
  const showNameError = nameTouched && nameError !== null;
  const creatorNameError = getOptionalParticipantNameError(creatorName);

  /** Adds the typed names, or keeps them with an error when one is too long. */
  function addFriends() {
    const names = splitParticipantNames(friendDraft);
    const error = getParticipantNamesError(friendDraft);

    if (error) {
      setFriendError(error);

      return;
    }

    if (names.length === 0) return;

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

    if (isCreatingRef.current) return;

    setNameTouched(true);

    if (nameError || descriptionError) {
      document.getElementById(nameInputId)?.focus();

      return;
    }

    if (creatorNameError) {
      document.getElementById(creatorNameInputId)?.focus();

      return;
    }

    const pendingError = getParticipantNamesError(friendDraft);

    if (pendingError) {
      setFriendError(pendingError);
      document.getElementById(friendInputId)?.focus();

      return;
    }

    isCreatingRef.current = true;
    setIsCreating(true);

    try {
      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        pendingCreationRef,
        values: {
          name,
          symbol,
          description: isDescriptionOpen ? description : "",
          currency,
          creatorName,
          otherParticipants: friends,
          pendingParticipantName: friendDraft,
        },
      });

      onCreated(result);
    } catch (error) {
      if (error instanceof CreatePartyValidationError) {
        if (error.field === "participants") setFriendError(error.message);
        else toast.error(error.message);

        return;
      }

      toast.error(t`Could not create the party`);
    } finally {
      isCreatingRef.current = false;
      setIsCreating(false);
    }
  }

  return (
    <form
      onSubmit={(event) => {
        void onSubmit(event);
      }}
      className={cn("flex flex-col", compact ? "gap-3" : "gap-4")}
      noValidate
    >
      <section
        aria-label={t`Party details`}
        className={cn("surface flex flex-col rounded-3xl p-4", compact ? "gap-3" : "gap-4")}
      >
        {showPresets ? (
          <PartyPresetChips
            className="-mx-4 px-4"
            onSelect={(preset) => {
              setSymbol(preset.symbol);
              setName((current) => getNameAfterPreset(current, preset));
            }}
          />
        ) : null}

        <div className="flex items-start gap-2">
          <AppEmojiField label={t`Symbol`} visuallyHideLabel value={symbol} onChange={setSymbol} />
          <AppTextField
            id={nameInputId}
            label={t`Party name`}
            placeholder={t`Lisbon weekend`}
            maxLength={50}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- Callers opt in when the name is the first thing to type on a dedicated screen.
            autoFocus={autoFocusName}
            value={name}
            onChange={setName}
            onBlur={() => {
              if (name) setNameTouched(true);
            }}
            errorMessage={showNameError ? (nameError ?? undefined) : undefined}
            isInvalid={showNameError}
            className="flex-1"
          />
        </div>

        <CurrencyQuickPicker value={currency} onChange={setCurrency} />

        {compact ? null : isDescriptionOpen ? (
          <AppTextField
            label={t`Description`}
            placeholder={t`What is this party about?`}
            maxLength={500}
            textArea
            // eslint-disable-next-line jsx-a11y/no-autofocus -- The field appears because the user asked to add a description.
            autoFocus
            value={description}
            onChange={setDescription}
            errorMessage={descriptionError ?? undefined}
            isInvalid={descriptionError !== null}
          />
        ) : (
          <Button
            color="transparent"
            size="sm"
            className="w-auto gap-1.5 self-start px-3 font-medium text-neutral-600 dark:text-neutral-400"
            onPress={() => setIsDescriptionOpen(true)}
          >
            <Icon icon="lucide.plus" className="size-4" />
            <Trans>Add a description</Trans>
          </Button>
        )}
      </section>

      <section
        aria-labelledby={`${friendInputId}-heading`}
        className={cn("surface flex flex-col rounded-3xl p-4", compact ? "gap-3" : "gap-4")}
      >
        <div className="flex flex-col gap-1">
          <h2 id={`${friendInputId}-heading`} className="text-lg font-semibold">
            <Trans>Who's in?</Trans>
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>Add people now or share an invite link later.</Trans>
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-start gap-2">
            <span className="bg-accent-500/15 text-accent-700 dark:text-accent-300 mt-2.5 shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold">
              <Trans>You</Trans>
            </span>
            <AppTextField
              id={creatorNameInputId}
              aria-label={t`Your name`}
              placeholder={t`Your name (optional)`}
              value={creatorName}
              onChange={setCreatorName}
              errorMessage={creatorNameError ?? undefined}
              isInvalid={creatorNameError !== null}
              className="flex-1"
            />
          </div>

          {friends.length > 0 ? (
            <ul aria-label={t`People in this party`} className="flex flex-col gap-2">
              {friends.map(({ id, name: friendName }) => (
                <li
                  key={id}
                  className="flex h-12 items-center gap-2 rounded-2xl bg-neutral-100 pr-1 pl-4 dark:bg-neutral-800"
                >
                  <span className="flex-1 truncate">{friendName}</span>
                  <IconButton
                    icon="lucide.x"
                    aria-label={t`Remove ${friendName}`}
                    className="h-10 w-10 shrink-0"
                    onPress={() => removeFriend(id)}
                  />
                </li>
              ))}
            </ul>
          ) : null}

          <div className="flex items-start gap-2">
            <AppTextField
              id={friendInputId}
              aria-label={t`Add a friend`}
              placeholder={t`Add a friend`}
              value={friendDraft}
              onChange={(value) => {
                setFriendDraft(value);
                setFriendError(null);
              }}
              errorMessage={friendError ?? undefined}
              isInvalid={friendError !== null}
              className="flex-1"
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;

                event.preventDefault();
                const input = event.currentTarget;
                addFriends();
                window.requestAnimationFrame(() => focusInputIntoView(input));
              }}
            />
            <IconButton
              icon="lucide.plus"
              aria-label={t`Add friend`}
              color="neutral"
              className="shrink-0"
              isDisabled={!friendDraft.trim()}
              onPress={addFriends}
            />
          </div>
        </div>
      </section>

      <Button
        color="accent"
        size="lg"
        type="submit"
        className="font-semibold"
        isPending={isCreating}
      >
        {submitLabel ?? <Trans>Create party</Trans>}
      </Button>
    </form>
  );
}

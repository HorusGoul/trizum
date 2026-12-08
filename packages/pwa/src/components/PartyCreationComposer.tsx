import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { RowButton } from "@trizum/ui/RowButton";
import { FieldError } from "@trizum/ui/fields/Field";
import { Input, TextArea, TextField } from "@trizum/ui/fields/TextField";
import { cn } from "@trizum/ui/utils";
import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { EmojiPicker } from "#src/components/EmojiPicker.tsx";
import { InitialAvatar } from "#src/components/InitialAvatar.tsx";
import { CurrencyPickerRow, PartyPresetChips } from "#src/components/PartyDetailsControls.tsx";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import {
  createPartyAndJoin,
  CreatePartyValidationError,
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

/** A friend row. Its ID is the participant ID the friend is stored under. */
interface DraftFriend {
  id: string;
  name: string;
}

function createEmptyFriendRow(): DraftFriend {
  return { id: crypto.randomUUID(), name: "" };
}

/** Keeps one empty row at the end of the list, where the next friend is typed. */
function withTrailingEmptyRow(rows: DraftFriend[]): DraftFriend[] {
  return rows.at(-1)?.name === "" ? rows : [...rows, createEmptyFriendRow()];
}

/**
 * Splits a row holding several comma-separated names, as an IME may commit, into one row
 * per name. The first name keeps the row's ID.
 */
function splitFriendRows(rows: DraftFriend[]): DraftFriend[] {
  return withTrailingEmptyRow(
    rows.flatMap((row) => {
      if (!/[,\n]/.test(row.name)) return [row];

      const [first = "", ...rest] = splitParticipantNames(row.name);

      return [
        { id: row.id, name: first },
        ...rest.map((friendName) => ({ id: crypto.randomUUID(), name: friendName })),
      ];
    }),
  );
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
  const friendInputIdPrefix = useId();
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
  // Every row is a friend as soon as it has a name; the last row is always empty.
  const [friendRows, setFriendRows] = useState<DraftFriend[]>(() => [createEmptyFriendRow()]);
  // Rows left or submitted with a name, which show their validation error.
  const [touchedFriendIds, setTouchedFriendIds] = useState<ReadonlySet<string>>(() => new Set());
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
  // A row to focus once it is rendered, such as the next row after a pasted list.
  const friendToFocusRef = useRef<string | null>(null);
  const isComposingRef = useRef(false);

  useLayoutEffect(() => {
    const id = friendToFocusRef.current;

    if (id === null) return;

    const input = getFriendInput(id);

    if (!input) return;

    friendToFocusRef.current = null;
    focusInputIntoView(input);
    input.setSelectionRange(input.value.length, input.value.length);
  });

  const nameError = validatePartyTitle(name);
  const descriptionError = validatePartyDescription(description);
  const showNameError = nameTouched && nameError !== null;
  const creatorNameError = validatePartyParticipantName(creatorName);
  const showCreatorNameError = creatorNameTouched && creatorNameError !== null;

  function focusField(id: string) {
    document.getElementById(id)?.focus();
  }

  function getFriendInputId(id: string) {
    return `${friendInputIdPrefix}-${id}`;
  }

  function getFriendInput(id: string) {
    const element = document.getElementById(getFriendInputId(id));

    return element instanceof HTMLInputElement ? element : null;
  }

  function getFriendError(row: DraftFriend) {
    const trimmed = row.name.trim();

    return trimmed ? validatePartyParticipantName(trimmed) : null;
  }

  function touchFriends(ids: string[]) {
    setTouchedFriendIds((current) => new Set([...current, ...ids]));
  }

  function changeFriendName(id: string, value: string) {
    if (isComposingRef.current || !/[,\n]/.test(value)) {
      setFriendRows((current) =>
        withTrailingEmptyRow(current.map((row) => (row.id === id ? { ...row, name: value } : row))),
      );

      return;
    }

    // A comma ends a name: "Blair, Casey" becomes two rows, and the caret moves past them.
    const [first = "", ...rest] = splitParticipantNames(value);
    const added = rest.map((friendName) => ({ id: crypto.randomUUID(), name: friendName }));
    const index = friendRows.findIndex((row) => row.id === id);

    if (index === -1) return;

    const endsWithComma = /[,\n]\s*$/.test(value) && first !== "";
    const trailingRows = friendRows.slice(index + 1);
    const nextRowAfterSplit = trailingRows[0];

    const needsNewEmptyRow =
      endsWithComma && (!nextRowAfterSplit || nextRowAfterSplit.name.trim() !== "");

    const insertedEmpty = needsNewEmptyRow ? [{ id: crypto.randomUUID(), name: "" }] : [];

    const next = withTrailingEmptyRow([
      ...friendRows.slice(0, index),
      { id, name: first },
      ...added,
      ...insertedEmpty,
      ...trailingRows,
    ]);

    const lastIndex = index + added.length;

    setFriendRows(next);
    friendToFocusRef.current = (endsWithComma ? next[lastIndex + 1] : next[lastIndex])?.id ?? null;
  }

  /** Drops a row left empty, except the last one, where the next friend is typed. */
  function leaveFriendRow(id: string) {
    const row = friendRows.find((friend) => friend.id === id);

    if (!row) return;

    if (row.name.trim()) {
      touchFriends([id]);

      return;
    }

    setFriendRows((current) =>
      withTrailingEmptyRow(
        current.filter(
          (friend, index) => index === current.length - 1 || friend.id !== id || friend.name.trim(),
        ),
      ),
    );
  }

  function removeFriend(id: string) {
    setFriendRows((current) => withTrailingEmptyRow(current.filter((friend) => friend.id !== id)));
  }

  function focusNextFriend(index: number) {
    const next = friendRows[index + 1];
    const input = next && getFriendInput(next.id);

    if (input) focusInputIntoView(input);
  }

  /** Points at the first friend whose name cannot be saved, or returns `false`. */
  function focusInvalidFriend(rows: DraftFriend[]) {
    const invalid = rows.find((row) => getFriendError(row) !== null);

    if (!invalid) return false;

    touchFriends(rows.flatMap((row) => (row.name.trim() ? [row.id] : [])));

    const input = getFriendInput(invalid.id);

    // A row split from pasted names only exists after the next render.
    if (input) input.focus();
    else friendToFocusRef.current = invalid.id;

    return true;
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
    }

    // Rows keep the IDs they got when typed, so a retry after a failed save stores the same
    // participants. A row still holding several names, as an IME may commit, is split first.
    const rows = submission.completed ? friendRows : splitFriendRows(friendRows);

    if (!submission.completed) setFriendRows(rows);

    if (!submission.completed && focusInvalidFriend(rows)) return;

    const submittedFriends = rows
      .map((row) => ({ id: row.id, name: row.name.trim() }))
      .filter((row) => row.name.length > 0);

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
          if (!focusInvalidFriend(rows)) toast.error(error.message);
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
              <div className="grid grid-cols-[minmax(0,1fr)]">
                <span
                  aria-hidden="true"
                  className="invisible col-start-1 row-start-1 min-h-11 min-w-0 text-base leading-snug [overflow-wrap:anywhere] whitespace-pre-wrap"
                >
                  {`${description}\u00A0`}
                </span>
                <TextArea
                  placeholder={t`Add a note or description…`}
                  // eslint-disable-next-line jsx-a11y/no-autofocus -- The field appears because the user asked to add a description.
                  autoFocus
                  rows={1}
                  className={cn(
                    framelessInput,
                    "col-start-1 row-start-1 min-h-11 min-w-0 resize-none overflow-hidden py-0 text-base leading-snug [overflow-wrap:anywhere] text-neutral-950 dark:text-neutral-50",
                  )}
                />
              </div>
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

            <ul aria-label={t`People in this party`} className={rowDivider}>
              {friendRows.map((row, index) => {
                const friendName = row.name.trim();
                const isTrailingEmpty = index === friendRows.length - 1 && row.name === "";
                const friendError = getFriendError(row);
                const showFriendError = touchedFriendIds.has(row.id) && friendError !== null;

                return (
                  <li key={row.id}>
                    <TextField
                      id={getFriendInputId(row.id)}
                      aria-label={isTrailingEmpty ? t`Add a friend` : t`Friend name`}
                      autoComplete="off"
                      isDisabled={isFormLocked}
                      value={row.name}
                      onChange={(value) => changeFriendName(row.id, value)}
                      onBlur={() => leaveFriendRow(row.id)}
                      isInvalid={showFriendError}
                      className="flex flex-col gap-1 py-1.5 pr-2 pl-4"
                    >
                      <div className="flex min-h-10 items-center gap-3">
                        {isTrailingEmpty ? (
                          <span
                            aria-hidden="true"
                            className="flex size-9 shrink-0 items-center justify-center text-neutral-500 dark:text-neutral-400"
                          >
                            <Icon icon="lucide.plus" className="size-5" />
                          </span>
                        ) : (
                          <InitialAvatar name={row.name} className="size-9 text-sm" />
                        )}
                        <Input
                          placeholder={isTrailingEmpty ? t`Add friend` : undefined}
                          enterKeyHint={isTrailingEmpty ? "done" : "next"}
                          className={cn(
                            framelessInput,
                            "min-w-0 flex-1 py-1.5 text-base text-neutral-950 placeholder:text-neutral-500 dark:text-neutral-50 dark:placeholder:text-neutral-400",
                          )}
                          onCompositionStart={() => {
                            isComposingRef.current = true;
                          }}
                          onCompositionEnd={(event) => {
                            isComposingRef.current = false;
                            changeFriendName(row.id, event.currentTarget.value);
                          }}
                          onKeyDown={(event) => {
                            if (event.key !== "Enter") return;

                            // Enter confirms an IME composition (such as Japanese input), not the name.
                            if (event.nativeEvent.isComposing || event.keyCode === 229) return;

                            event.preventDefault();

                            if (!isTrailingEmpty) focusNextFriend(index);
                          }}
                        />
                        {friendName ? (
                          <IconButton
                            icon="lucide.x"
                            aria-label={t`Remove ${friendName}`}
                            className="size-10 shrink-0 text-neutral-500 dark:text-neutral-400"
                            iconClassName="size-4"
                            slot={null}
                            isDisabled={isFormLocked}
                            onPress={() => removeFriend(row.id)}
                          />
                        ) : null}
                      </div>
                      <FieldError className="pl-12">
                        {showFriendError ? friendError : undefined}
                      </FieldError>
                    </TextField>
                  </li>
                );
              })}
            </ul>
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

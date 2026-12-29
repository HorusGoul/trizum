import { useLingui } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { FieldError } from "@trizum/ui/fields/Field";
import { Input, TextField } from "@trizum/ui/fields/TextField";
import { cn } from "@trizum/ui/utils";
import { useLayoutEffect, useRef, useState } from "react";
import { InitialAvatar } from "#src/components/InitialAvatar.tsx";
import { splitParticipantNames } from "#src/lib/createParty.ts";
import { validatePartyParticipantName } from "#src/lib/validation.ts";

/** Strips the field fill and ring from an input that sits on a surface or the canvas. */
const framelessInput =
  "h-auto rounded-none bg-transparent px-0 py-0 dark:bg-transparent data-[focused]:ring-0 data-[invalid]:ring-0 dark:data-[focused]:ring-0 dark:data-[invalid]:ring-0 data-[invalid]:data-[focused]:ring-0 dark:data-[invalid]:data-[focused]:ring-0";

/** A friend row. Its ID is the participant ID the friend is stored under. */
export interface DraftFriend {
  id: string;
  name: string;
}

function createEmptyFriendRow(): DraftFriend {
  return { id: crypto.randomUUID(), name: "" };
}

/** Keeps one empty row at the end of the list, where the next friend is typed. */
function withTrailingEmptyRow(rows: DraftFriend[]): DraftFriend[] {
  return rows.at(-1)?.name.trim() === "" ? rows : [...rows, createEmptyFriendRow()];
}

/** The first name keeps the row's participant ID. */
function splitFriendRow(row: DraftFriend): DraftFriend[] {
  if (!/[,\n]/.test(row.name)) return [row];

  const [first = "", ...rest] = splitParticipantNames(row.name);

  return [{ id: row.id, name: first }, ...rest.map((name) => ({ id: crypto.randomUUID(), name }))];
}

/** Split any names still together at submission, for example during IME composition. */
function splitFriendRows(rows: DraftFriend[]): DraftFriend[] {
  return withTrailingEmptyRow(rows.flatMap(splitFriendRow));
}

function getFriendInputId(id: string) {
  return `friend-${id}`;
}

function getFriendInput(id: string) {
  const element = document.getElementById(getFriendInputId(id));

  return element instanceof HTMLInputElement ? element : null;
}

function getFriendError(row: DraftFriend) {
  const trimmed = row.name.trim();

  return trimmed ? validatePartyParticipantName(trimmed) : null;
}

// eslint-disable-next-line react/only-export-components -- Both forms use the same row helpers and input IDs as the list.
export { createEmptyFriendRow, framelessInput, getFriendError, getFriendInput, splitFriendRows };

interface FriendRowsProps {
  /** Includes the empty row for adding the next friend. */
  rows: DraftFriend[];
  onChange: (rows: DraftFriend[]) => void;
  isDisabled?: boolean;
  showErrors?: boolean;
  /** Keep controls below the list in place when a cleared field loses focus. */
  reuseClearedRow?: boolean;
  /** Creation validates only names present when the user tried to continue. */
  submittedIds?: ReadonlySet<string>;
  onInputFocus?: (input: HTMLInputElement) => void;
}

export function FriendRows({
  rows,
  onChange,
  isDisabled = false,
  showErrors = false,
  reuseClearedRow = false,
  submittedIds,
  onInputFocus,
}: FriendRowsProps) {
  const { t } = useLingui();
  const [touchedIds, setTouchedIds] = useState<ReadonlySet<string>>(() => new Set());
  const friendToFocusRef = useRef<string | null>(null);
  const isComposingRef = useRef(false);

  useLayoutEffect(() => {
    const id = friendToFocusRef.current;

    if (id === null) return;

    const input = getFriendInput(id);

    if (!input) return;

    friendToFocusRef.current = null;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  });

  function changeFriendName(index: number, value: string) {
    const row = rows[index];

    if (!row) return;

    const edited = { ...row, name: value };

    if (isComposingRef.current || !/[,\n]/.test(value)) {
      const updated = rows.map((friend, i) => (i === index ? edited : friend));

      onChange(
        reuseClearedRow && !value.trim()
          ? updated.filter((friend, i) => i === index || friend.name.trim())
          : withTrailingEmptyRow(updated),
      );

      return;
    }

    const names = splitFriendRow(edited);
    const advance = /[,\n]\s*$/.test(value) && names[0]?.name !== "";
    const following = rows.slice(index + 1);

    // A trailing separator starts a new name without overwriting the next friend.
    if (advance && following[0]?.name.trim() !== "") following.unshift(createEmptyFriendRow());

    const next = withTrailingEmptyRow([...rows.slice(0, index), ...names, ...following]);

    friendToFocusRef.current = (advance ? following[0] : names.at(-1))?.id ?? null;
    onChange(next);
  }

  function removeFriend(id: string) {
    onChange(withTrailingEmptyRow(rows.filter((friend) => friend.id !== id)));
  }

  function leaveFriendRow(row: DraftFriend, isTrailingEmpty: boolean) {
    if (row.name.trim()) {
      setTouchedIds((current) => new Set(current).add(row.id));
    } else if (!isTrailingEmpty) {
      removeFriend(row.id);
    }
  }

  return (
    <ul
      aria-label={t`People in this party`}
      className="divide-y divide-neutral-950/5 dark:divide-white/10"
    >
      {rows.map((row, index) => {
        const friendName = row.name.trim();
        const isTrailingEmpty = index === rows.length - 1 && friendName === "";
        const friendError = getFriendError(row);

        const showFriendError =
          friendError !== null &&
          (showErrors || touchedIds.has(row.id) || submittedIds?.has(row.id) === true);

        return (
          <li key={row.id}>
            <TextField
              id={getFriendInputId(row.id)}
              aria-label={isTrailingEmpty ? t`Add a friend` : t`Friend name`}
              autoComplete="off"
              isDisabled={isDisabled}
              value={row.name}
              onChange={(value) => changeFriendName(index, value)}
              onBlur={() => leaveFriendRow(row, isTrailingEmpty)}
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
                    "min-w-0 flex-1 scroll-mt-6 scroll-mb-32 py-1.5 text-base text-neutral-950 placeholder:text-neutral-500 dark:text-neutral-50 dark:placeholder:text-neutral-400",
                  )}
                  onFocus={(event) => onInputFocus?.(event.currentTarget)}
                  onPaste={(event) => {
                    // A single-line input strips line breaks before onChange sees them.
                    const text = event.clipboardData.getData("text/plain");

                    if (isDisabled || isComposingRef.current || !/[\r\n]/.test(text)) return;

                    event.preventDefault();

                    const { value, selectionStart, selectionEnd } = event.currentTarget;
                    const before = value.slice(0, selectionStart ?? value.length);
                    const after = value.slice(selectionEnd ?? value.length);

                    changeFriendName(index, before + text.replace(/\r\n?/g, "\n") + after);
                  }}
                  onCompositionStart={() => {
                    isComposingRef.current = true;
                  }}
                  onCompositionEnd={(event) => {
                    isComposingRef.current = false;
                    changeFriendName(index, event.currentTarget.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;

                    // Enter confirms an IME composition (such as Japanese input), not the name.
                    if (event.nativeEvent.isComposing || event.keyCode === 229) return;

                    event.preventDefault();

                    const next = rows[index + 1];

                    if (next) getFriendInput(next.id)?.focus();
                  }}
                />
                {friendName ? (
                  <IconButton
                    icon="lucide.x"
                    aria-label={t`Remove ${friendName}`}
                    className="size-10 shrink-0 text-neutral-500 dark:text-neutral-400"
                    iconClassName="size-4"
                    slot={null}
                    isDisabled={isDisabled}
                    onPress={() => removeFriend(row.id)}
                  />
                ) : null}
              </div>
              <FieldError className="pl-12">{showFriendError ? friendError : undefined}</FieldError>
            </TextField>
          </li>
        );
      })}
    </ul>
  );
}

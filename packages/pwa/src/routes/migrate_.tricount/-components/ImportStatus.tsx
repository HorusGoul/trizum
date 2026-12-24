import { useParticipantSearch } from "#src/hooks/useParticipantSearch.ts";
import { Trans, useLingui } from "@lingui/react/macro";
import { useId, useState } from "react";
import { ProgressBar, RadioGroup } from "react-aria-components";
import { IconButton } from "@trizum/ui/IconButton";
import { Icon } from "@trizum/ui/Icon";
import { TrizumSpinner } from "@trizum/ui/TrizumSpinner";
import { ParticipantRadio, ParticipantSearch } from "#src/components/ParticipantPicker.tsx";
import { getDuplicateParticipantNumbers } from "#src/lib/participantNames.ts";
import type { Party } from "#src/models/party.ts";
import type { MigrationData } from "#src/models/migration.ts";
import { OpenImportedParty } from "./OpenImportedParty.js";

function focusHeading(element: HTMLHeadingElement | null) {
  element?.focus();
}

export type ImportOutcome =
  | { type: "importing"; data: MigrationData; name: string; progress: number }
  | { type: "success"; data: MigrationData; partyId: Party["id"] };

export function ImportStatus({
  state,
  participantId,
  onSelect,
}: {
  state: ImportOutcome;
  participantId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const { t } = useLingui();
  const headingId = useId();
  const [locked, setLocked] = useState(false);

  const participants = Object.values(state.data.party.participants).filter(
    (person) => !person.isArchived,
  );

  const duplicates = getDuplicateParticipantNumbers(participants);
  const { query, setQuery, showSearch, visible } = useParticipantSearch(participants);
  const selected = participants.find((person) => person.id === participantId);
  const complete = state.type === "success";

  return (
    <main className="pt-safe-offset-5 mx-auto flex min-h-full w-full max-w-lg flex-col gap-6">
      <div className="px-safe-or-4 flex flex-col gap-5">
        <div className="flex items-center gap-2">
          {complete ? (
            <Icon
              icon="lucide.circle-check"
              className="text-accent-500 dark:text-accent-400 shrink-0"
            />
          ) : (
            <TrizumSpinner size={24} className="shrink-0 motion-reduce:animate-none!" />
          )}
          <h1
            tabIndex={-1}
            ref={focusHeading}
            className="text-lg font-semibold tracking-tight outline-none"
            aria-live="polite"
          >
            {complete ? <Trans>Import complete</Trans> : <Trans>Importing from Tricount</Trans>}
          </h1>
        </div>
        <div className="surface rounded-3xl p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="min-w-0 text-xl font-semibold tracking-tight wrap-anywhere">
              {state.data.party.name}
            </p>
            <span className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
              {state.data.party.currency}
            </span>
          </div>
          <ProgressBar
            aria-label={t`Import from Tricount`}
            value={complete ? 100 : state.progress * 100}
            className="my-3 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-700"
          >
            {({ percentage }) => (
              <div
                className="bg-accent-500 dark:bg-accent-400 h-full rounded-full"
                style={{ width: `${percentage}%` }}
              />
            )}
          </ProgressBar>
          <p className="truncate text-sm text-neutral-600 dark:text-neutral-400">
            {complete ? <Trans>Expenses</Trans> : state.name}
            {complete && (
              <span className="float-right font-medium tabular-nums">
                {state.data.expenses.length}
              </span>
            )}
          </p>
        </div>
        {participants.length > 0 && (
          <section
            onFocusCapture={({ target }) => {
              const row = target.closest("label");

              if (row) row.scrollIntoView({ block: "nearest" });
            }}
            className="flex flex-col gap-3"
          >
            <div className="flex min-h-11 items-center justify-between gap-2">
              <h2 id={headingId} className="text-2xl font-semibold tracking-tight">
                <Trans>Who are you?</Trans>
              </h2>
              {selected && (
                <IconButton
                  icon="lucide.x"
                  className="size-11 shrink-0"
                  aria-label={t`Clear selection`}
                  isDisabled={locked}
                  onPress={() => onSelect(null)}
                />
              )}
            </div>
            {showSearch && (
              <ParticipantSearch value={query} onChange={setQuery} isDisabled={locked} />
            )}
            <RadioGroup
              aria-labelledby={headingId}
              key={query}
              value={visible.find((person) => person.id === participantId)?.id ?? null}
              onChange={onSelect}
              isDisabled={locked}
              className="surface flex flex-col divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10 [&_label]:scroll-mb-32"
            >
              {visible.map((person) => {
                const option = duplicates.get(person.id);

                return (
                  <ParticipantRadio
                    key={person.id}
                    value={person.id}
                    name={person.name}
                    description={
                      option ? (
                        <span className="text-sm text-neutral-600 dark:text-neutral-400">
                          <Trans>Option {option}</Trans>
                        </span>
                      ) : undefined
                    }
                  />
                );
              })}
            </RadioGroup>
            {visible.length === 0 && (
              <output className="py-3 text-center text-sm text-neutral-600 dark:text-neutral-400">
                <Trans>No matching participants</Trans>
              </output>
            )}
          </section>
        )}
      </div>
      <div className="navigation-footer px-safe-or-4 pb-safe-offset-4 sticky bottom-0 mt-auto flex flex-col gap-2 pt-3">
        {!complete && (
          <p className="text-center text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>Keep the app open until the import finishes.</Trans>
          </p>
        )}
        <OpenImportedParty
          partyId={complete ? state.partyId : undefined}
          participant={selected}
          option={selected && duplicates.get(selected.id)}
          onLockChange={setLocked}
        />
      </div>
    </main>
  );
}

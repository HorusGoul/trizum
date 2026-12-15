import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { createFileRoute, useNavigate } from "@trizum/router";
import { CardButton } from "@trizum/ui/CardButton";
import { Icon } from "@trizum/ui/Icon";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { Suspense, useState } from "react";
import { BackButton } from "#src/components/BackButton.tsx";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import { documentCache, useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { getOrderedPartySections } from "#src/lib/partyListOrdering.ts";
import { parentAt } from "#src/lib/routeParents.ts";
import { optionalNonemptySearchTextSchema } from "#src/lib/routerSearch.ts";
import { receiptHandoff } from "#src/lib/sharedReceipt.ts";
import type { Party } from "#src/models/party.ts";

export const Route = createFileRoute("/share-receipt")({
  parent: parentAt("/"),
  validateSearch: (search) => ({ receipt: optionalNonemptySearchTextSchema.parse(search.receipt) }),
  component: ShareReceipt,
});

function ShareReceipt() {
  const { receipt } = Route.useSearch();
  const photo = receiptHandoff.read(receipt);
  const { partyList } = usePartyList();
  const repo = useRepo();
  const [query, setQuery] = useState("");
  const { activePartyIds } = getOrderedPartySections(partyList);

  const ids = activePartyIds.filter(
    (id) => partyList.parties[id] && partyList.participantInParties[id],
  );

  for (const id of ids) documentCache.prefetch(repo, id);

  return (
    <div className="pb-safe-offset-8 container flex flex-col gap-3 px-2">
      <div className="mt-safe flex h-16 items-center">
        <BackButton />
        <h1 className="px-4 text-xl font-medium">
          <Trans>Choose a party</Trans>
        </h1>
      </div>
      {!photo ? (
        <p className="px-4">
          <Trans>This photo is no longer available. Share it again to start a new expense.</Trans>
        </p>
      ) : (
        <>
          <div className="surface flex items-center gap-4 rounded-3xl p-4">
            <img
              className="h-28 w-24 rounded-2xl object-cover"
              src={photo.image}
              alt={t`Shared photo`}
            />
            <div>
              <h2 className="text-lg font-semibold">
                <Trans>1 photo</Trans>
              </h2>
              <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
                <Trans>Your party will see this photo when you save the expense.</Trans>
              </p>
            </div>
          </div>
          {ids.length === 0 ? (
            <p className="px-4">
              <Trans>Create or join a party, then share the photo again.</Trans>
            </p>
          ) : (
            <>
              <AppTextField
                label={t`Search parties`}
                value={query}
                onChange={setQuery}
                className="mx-2 [&_input]:text-base"
              />
              <div className="flex flex-col gap-3">
                {ids.map((id) => (
                  <Suspense key={id} fallback={<div className="surface h-20 rounded-3xl" />}>
                    <Destination
                      id={id}
                      participantId={partyList.participantInParties[id]}
                      receipt={photo.id}
                      query={query.trim().toLocaleLowerCase()}
                    />
                  </Suspense>
                ))}
                <p className="hidden px-4 only:block">
                  <Trans>No matching parties</Trans>
                </p>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Destination({
  id,
  participantId,
  receipt,
  query,
}: {
  id: Party["id"];
  participantId: string;
  receipt: string;
  query: string;
}) {
  const [party] = useSuspenseDocument<Party>(id);
  const navigate = useNavigate();

  if (!party || !party.participants[participantId] || party.participants[participantId].isArchived)
    return null;

  const others = Object.values(party.participants)
    .filter((p) => !p.isArchived && p.id !== participantId)
    .map((p) => p.name);

  if (query && ![party.name, ...others].some((name) => name.toLocaleLowerCase().includes(query)))
    return null;

  return (
    <CardButton
      className="items-center"
      onPress={() => {
        if (receiptHandoff.select(receipt, id))
          void navigate({
            to: "/party/$partyId/add",
            params: { partyId: id },
            search: { receipt },
            replace: true,
          });
      }}
    >
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-xl dark:bg-neutral-800">
        {party.symbol || party.name.charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="line-clamp-2 text-lg font-semibold tracking-tight">{party.name}</span>
        {others.length > 0 ? (
          <span className="mt-1 flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
            <Icon icon="lucide.users" className="size-4 shrink-0" />
            <span className="truncate">{others.join(", ")}</span>
          </span>
        ) : null}
      </span>
      <Icon icon="lucide.chevron-right" className="size-4 shrink-0" />
    </CardButton>
  );
}

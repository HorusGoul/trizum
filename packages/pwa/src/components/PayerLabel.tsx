import { Suspense } from "react";
import { InitialAvatar } from "./InitialAvatar.tsx";
import { useAvatarUrl } from "#src/hooks/useMediaFile.ts";
import type { PartyParticipant } from "#src/models/party.ts";

type Payer = Pick<PartyParticipant, "name" | "avatarId">;

export function PayerLabel({ participant, label }: { participant?: Payer; label: string }) {
  const fallback = <InitialAvatar name={participant?.name ?? ""} className="size-full text-xs" />;

  return (
    <span className="inline-flex max-w-full min-w-0 items-center gap-2 align-middle">
      <span aria-hidden="true" className="size-6 shrink-0 in-[[role=option]]:size-8">
        {participant?.avatarId ? (
          <Suspense fallback={fallback}>
            <PayerPhoto avatarId={participant.avatarId} fallback={fallback} />
          </Suspense>
        ) : (
          fallback
        )}
      </span>
      <span className="min-w-0 wrap-anywhere in-[button]:truncate">{label}</span>
    </span>
  );
}

function PayerPhoto({
  avatarId,
  fallback,
}: {
  avatarId: NonNullable<Payer["avatarId"]>;
  fallback: React.ReactNode;
}) {
  const url = useAvatarUrl(avatarId);

  return url ? <img src={url} alt="" className="size-full rounded-full object-cover" /> : fallback;
}

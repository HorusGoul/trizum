import { ExternalLinkRow } from "#src/components/ExternalLinkRow.tsx";
import type { ExternalHref } from "#src/lib/externalHref.ts";
import horusGoul from "../-assets/horusgoul.jpg";
import marionauta from "../-assets/marionauta.jpg";

const avatars = { HorusGoul: horusGoul, marionauta };

interface ContributorProps {
  username: keyof typeof avatars;
  website?: ExternalHref;
}

export function Contributor({ username, website }: ContributorProps) {
  return (
    <ExternalLinkRow
      href={website ?? `https://github.com/${username}`}
      avatar={avatars[username]}
      label={`@${username}`}
    />
  );
}

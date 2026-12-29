import type { ReactNode } from "react";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { RowLink } from "@trizum/ui/RowLink";
import type { ExternalHref } from "#src/lib/externalHref.ts";

type ExternalLinkRowProps = {
  href: ExternalHref;
  label: ReactNode;
  description?: string;
} & ({ icon: IconProps["icon"]; avatar?: never } | { avatar: string; icon?: never });

export function ExternalLinkRow({ href, icon, avatar, label, description }: ExternalLinkRowProps) {
  return (
    <RowLink
      href={href}
      {...(href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener noreferrer" })}
      className="flex min-h-14 items-center gap-3 px-4 py-3"
    >
      {icon !== undefined ? (
        <Icon icon={icon} width={20} height={20} className="shrink-0" />
      ) : (
        <img src={avatar} alt="" className="size-7 shrink-0 rounded-full object-cover" />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere]">
        <span className="leading-tight font-medium">{label}</span>
        {description && (
          <span className="text-sm leading-snug text-neutral-600 dark:text-neutral-400">
            {description}
          </span>
        )}
      </span>
      <Icon
        icon="lucide.external-link"
        width={16}
        height={16}
        className="shrink-0 text-neutral-500 dark:text-neutral-400"
      />
    </RowLink>
  );
}

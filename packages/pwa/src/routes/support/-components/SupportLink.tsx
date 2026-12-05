import type { ExternalHref } from "#src/lib/externalHref.ts";
import { CardLink } from "@trizum/ui/CardLink";
import { Icon, type IconProps } from "@trizum/ui/Icon";

interface SupportLinkProps {
  href: ExternalHref;
  icon: IconProps["icon"];
  title: string;
  description: string;
  linkText: string;
  isExternal?: boolean;
}

export function SupportLink({
  href,
  icon,
  title,
  description,
  linkText,
  isExternal,
}: SupportLinkProps) {
  const linkProps = isExternal ? { target: "_blank" as const, rel: "noopener noreferrer" } : {};

  return (
    <CardLink href={href} {...linkProps}>
      <div className="shrink-0">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-neutral-100 dark:bg-neutral-800">
          <Icon
            icon={icon}
            width={24}
            height={24}
            className="text-neutral-700 dark:text-neutral-300"
          />
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1">
        <h3 className="font-semibold text-neutral-950 dark:text-neutral-50">{title}</h3>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">{description}</p>
        <span className="text-accent-600 dark:text-accent-400 mt-1 inline-flex items-center gap-1 text-sm font-medium">
          {linkText}
          {isExternal && (
            <Icon
              icon="lucide.external-link"
              width={14}
              height={14}
              className="text-accent-500 dark:text-accent-400"
            />
          )}
        </span>
      </div>
    </CardLink>
  );
}

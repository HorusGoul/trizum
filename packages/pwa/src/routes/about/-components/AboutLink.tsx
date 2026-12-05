import type { ComponentProps, ReactNode } from "react";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { RowLink } from "@trizum/ui/RowLink";

interface AboutLinkProps {
  /** A router destination, or an absolute URL that opens in a new tab. */
  href: NonNullable<ComponentProps<typeof RowLink>["href"]>;
  icon?: IconProps["icon"];
  label: ReactNode;
}

export function AboutLink({ href, icon, label }: AboutLinkProps) {
  const isExternal = !(href instanceof Object);

  return (
    <RowLink
      href={href}
      {...(isExternal ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className="flex min-h-13 items-center gap-3 px-4 py-3 text-neutral-950 dark:text-neutral-50"
    >
      {icon && <Icon icon={icon} width={20} height={20} />}
      <span className="flex-1">{label}</span>
      {isExternal && (
        <Icon
          icon="lucide.external-link"
          width={16}
          height={16}
          className="text-neutral-400 dark:text-neutral-500"
        />
      )}
    </RowLink>
  );
}

import { useRef, type ComponentProps, type ReactNode } from "react";
import { useLocation } from "@trizum/router";
import { useScrollRestoration } from "#src/hooks/useScrollRestoration.ts";
import { FloatingHeader } from "@trizum/ui/FloatingHeader";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { RowButton } from "@trizum/ui/RowButton";
import { RowLink } from "@trizum/ui/RowLink";
import { dismissSettingsFeedback } from "#src/lib/settingsFeedback.ts";
import { BackButton } from "../BackButton.tsx";

export function ProfileScreen({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const entry = useLocation({ select: (location) => location.state.__TSR_key });
  const panel = useRef<HTMLDivElement>(null);
  useScrollRestoration({ cacheKey: `profile-screen-${entry}`, scrollElementRef: panel });

  return (
    <div
      ref={panel}
      className="no-scrollbar flex h-full scroll-pt-[calc(var(--safe-area-inset-top)+5rem)] flex-col overflow-y-auto"
    >
      <FloatingHeader title={title} leading={<BackButton />} className="dark:bg-black">
        {action}
      </FloatingHeader>
      <div className="px-safe-or-3.5 pb-safe-offset-8 container flex flex-col gap-5 pt-1">
        {children}
      </div>
    </div>
  );
}

export function ProfileGroup({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      {title && (
        <h2 className="px-1 text-sm font-medium text-neutral-600 dark:text-neutral-400">{title}</h2>
      )}
      <div className="surface divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
        {children}
      </div>
    </section>
  );
}

interface RowContent {
  icon: IconProps["icon"];
  title: string;
  description?: ReactNode;
  value?: ReactNode;
}

type RowProps = RowContent &
  (
    | { href: NonNullable<ComponentProps<typeof RowLink>["href"]> }
    | { onPress: () => void; isDisabled?: boolean; tone?: "danger" }
    | { readOnly: true }
  );

export function ProfileRow(props: RowProps) {
  const { icon, title, description, value } = props;

  const className =
    "flex min-h-14 items-center gap-3 px-4 py-3 select-none [-webkit-touch-callout:none]";

  const content = (
    <>
      <Icon icon={icon} width={20} height={20} className="shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere]">
        <span className="leading-tight font-medium">{title}</span>
        {description && (
          <span className="text-sm leading-snug text-neutral-600 dark:text-neutral-400">
            {description}
          </span>
        )}
      </span>
      {value && <span className="text-sm text-neutral-600 dark:text-neutral-400">{value}</span>}
      {!("readOnly" in props) && <Chevron />}
    </>
  );

  if ("readOnly" in props)
    return <div className="flex min-h-14 items-center gap-3 px-4 py-3">{content}</div>;

  if ("href" in props)
    return (
      <RowLink className={className} href={props.href} onPress={dismissSettingsFeedback}>
        {content}
      </RowLink>
    );

  return (
    <RowButton
      className={className}
      tone={props.tone}
      isDisabled={props.isDisabled}
      onPress={props.onPress}
    >
      {content}
    </RowButton>
  );
}

export function Chevron() {
  return (
    <Icon
      icon="lucide.chevron-right"
      width={18}
      height={18}
      className="shrink-0 text-neutral-400 dark:text-neutral-500"
    />
  );
}

import { Trans, useLingui } from "@lingui/react/macro";
import { Avatar } from "@trizum/ui/Avatar";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { RowButton } from "@trizum/ui/RowButton";
import { Select, SelectItem, SelectListBox, SelectSurface, SelectValue } from "@trizum/ui/Select";
import { SwitchField } from "@trizum/ui/SwitchField";
import { Suspense, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useAppearance, setAppearance } from "#src/lib/appearance.ts";
import { SUPPORTED_LOCALES } from "#src/lib/locales.ts";
import { useAvatarUrl } from "#src/hooks/useMediaFile.ts";
import type { MediaFile } from "#src/models/media.ts";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { dismissSettingsFeedback } from "#src/lib/settingsFeedback.ts";
import { useAppSession } from "#src/lib/auth-client.ts";
import { getAuthSessionStatus } from "#src/lib/authSessionStatus.ts";
import { OfflineAccountNotice } from "../OfflineAccountNotice.tsx";
import { UpdateRow } from "./UpdateRow.tsx";
import { Chevron, ProfileGroup, ProfileRow } from "./ProfileLayout.tsx";
import { PremiumRow } from "./PremiumRow.tsx";
import { ProfileSheet, type Editor } from "./ProfileSheet.tsx";

export function ProfileContent() {
  const { t } = useLingui();
  const { partyList, savePreference } = usePartyList();
  const [editor, setEditor] = useState<{ type: Editor; key: number } | null>(null);
  const name = partyList.username?.trim();
  const appearance = useAppearance();
  const languageNames = { system: t`System`, en: t`English`, es: t`Español` };

  function changePreference(values: Parameters<typeof savePreference>[0]) {
    dismissSettingsFeedback();
    void savePreference(values).catch(() => {
      toast.error(t`Could not save your preference. Please try again.`);
    });
  }

  function openEditor(next: Editor) {
    dismissSettingsFeedback();
    // The row can be tapped again before the previous sheet finishes closing.
    setEditor((previous) => ({ type: next, key: (previous?.key ?? 0) + 1 }));
  }

  const initials = name ? (
    <Avatar name={name} className="size-14 text-xl" />
  ) : (
    <span className="flex size-14 items-center justify-center rounded-full bg-neutral-100 dark:bg-neutral-800">
      <Icon icon="lucide.user-round" />
    </span>
  );

  return (
    <>
      <OfflineAccountNotice />
      <ProfileGroup>
        <RowButton
          className="flex items-center gap-3.5 px-4 py-5 select-none"
          onPress={() => openEditor("identity")}
        >
          <span aria-hidden="true" className="shrink-0">
            {partyList.avatarId ? (
              <Suspense fallback={initials}>
                <ProfilePhoto id={partyList.avatarId} fallback={initials} />
              </Suspense>
            ) : (
              initials
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-xl font-semibold tracking-tight">
              {name || t`Your name`}
            </span>
            <span className="text-sm text-neutral-600 dark:text-neutral-400">
              <Trans>Edit profile</Trans>
            </span>
          </span>
          <Chevron />
        </RowButton>
        <AccountRow />
      </ProfileGroup>
      <ProfileGroup title={t`Payments`}>
        <ProfileRow
          icon="lucide.wallet"
          title={t`Get paid`}
          description={t`Choose how to get paid`}
          href={{ to: "/settings/payment-methods" }}
        />
      </ProfileGroup>
      <ProfileGroup title={t`Preferences`}>
        <PreferenceSelect
          label={t`Language`}
          icon="lucide.globe"
          value={partyList.locale ?? "system"}
          choices={["system", ...SUPPORTED_LOCALES]}
          labels={languageNames}
          onChange={(key) => changePreference({ locale: key === "system" ? undefined : key })}
        />
        <PreferenceSelect
          label={t`Appearance`}
          icon="lucide.sun-moon"
          value={appearance}
          choices={["automatic", "light", "dark"]}
          labels={{ automatic: t`Automatic`, light: t`Light`, dark: t`Dark` }}
          icons={{ automatic: "lucide.contrast", light: "lucide.sun", dark: "lucide.moon" }}
          onChange={(key) => {
            dismissSettingsFeedback();
            setAppearance(key);
          }}
        />
        <ProfileRow
          icon="lucide.palette"
          title={t`Accent color`}
          value={<span className="bg-accent-500 block size-5 rounded-full" />}
          onPress={() => openEditor("accent")}
        />
        <SwitchField
          className="relative min-h-14 px-4 py-3"
          label={
            <span className="flex items-center gap-3 text-base leading-tight">
              <Icon icon="lucide.smartphone" width={20} height={20} className="shrink-0" />
              <Trans>Open last party</Trans>
            </span>
          }
          isSelected={partyList.openLastPartyOnLaunch ?? false}
          onChange={(openLastPartyOnLaunch) => changePreference({ openLastPartyOnLaunch })}
        />
        <PremiumRow onBrowserHelp={() => openEditor("premium")} />
        <ProfileRow icon="lucide.shield" title={t`Privacy`} onPress={() => openEditor("privacy")} />
      </ProfileGroup>
      <ProfileGroup title={t`Support`}>
        <ProfileRow
          icon="lucide.history"
          title={t`Replay onboarding`}
          href={{ to: "/onboarding" }}
        />
        <ProfileRow icon="lucide.info" title={t`About trizum`} href={{ to: "/about" }} />
        <UpdateRow />
      </ProfileGroup>
      {editor && (
        <ProfileSheet
          key={`${partyList.id}-${editor.key}`}
          editor={editor.type}
          onDismiss={() => setEditor((current) => (current === editor ? null : current))}
        />
      )}
    </>
  );
}

function PreferenceSelect<K extends string>({
  label,
  icon,
  value,
  choices,
  labels,
  icons,
  onChange,
}: {
  label: string;
  icon: IconProps["icon"];
  value: K;
  choices: readonly K[];
  labels: Record<K, string>;
  icons?: Record<K, IconProps["icon"]>;
  onChange: (value: K) => void;
}) {
  return (
    <Select
      aria-label={label}
      value={value}
      onChange={(key) => {
        const choice = choices.find((id) => id === key);

        if (choice) onChange(choice);
      }}
    >
      <RowButton className="flex min-h-14 items-center gap-3 px-4 py-3 select-none">
        <Icon icon={icon} width={20} height={20} />
        <span className="flex-1 font-medium">{label}</span>
        <SelectValue className="flex-none text-sm text-neutral-600 dark:text-neutral-400">
          {labels[value]}
        </SelectValue>
        <Icon
          icon="lucide.chevron-down"
          width={18}
          height={18}
          className="text-neutral-400 dark:text-neutral-500"
        />
      </RowButton>
      <SelectSurface label={label} placement="bottom end" className="w-48">
        <SelectListBox>
          {choices.map((id) => (
            <SelectItem key={id} id={id} textValue={labels[id]} className="gap-3">
              {icons && <Icon icon={icons[id]} className="size-5 shrink-0" />}
              {labels[id]}
            </SelectItem>
          ))}
        </SelectListBox>
      </SelectSurface>
    </Select>
  );
}

function ProfilePhoto({ id, fallback }: { id: MediaFile["id"]; fallback: ReactNode }) {
  const url = useAvatarUrl(id);

  return url ? <Avatar url={url} alt="" className="size-14" /> : fallback;
}

function AccountRow() {
  const { t } = useLingui();
  const session = useAppSession();
  const status = getAuthSessionStatus(session);

  if (status === "pending")
    return <ProfileRow readOnly icon="lucide.shield-check" title={t`Checking account…`} />;

  if (status === "signed-out") {
    return (
      <ProfileRow
        icon="lucide.log-in"
        title={t`Sign in`}
        description={t`Access your parties on other devices`}
        href={{ to: "/settings/cloud-sync", search: { returnTo: "/settings" } }}
      />
    );
  }

  return (
    <ProfileRow
      icon="lucide.shield-check"
      title={t`Account`}
      description={
        status === "unavailable"
          ? t`Your account could not be checked. Connect to the internet and try again.`
          : session.data?.user.email
      }
      href={{ to: "/settings/cloud-sync" }}
    />
  );
}

import { Trans, useLingui } from "@lingui/react/macro";
import { Avatar } from "@trizum/ui/Avatar";
import { Icon } from "@trizum/ui/Icon";
import { RowButton } from "@trizum/ui/RowButton";
import { Suspense, use, useState } from "react";
import { useMediaFile } from "#src/hooks/useMediaFile.ts";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { dismissSettingsFeedback } from "#src/lib/settingsFeedback.ts";
import { useAppSession } from "#src/lib/auth-client.ts";
import { getAuthSessionStatus } from "#src/lib/authSessionStatus.ts";
import { OfflineAccountNotice } from "../OfflineAccountNotice.tsx";
import { UpdateContext } from "../UpdateContext.tsx";
import { Chevron, ProfileGroup, ProfileRow } from "./ProfileLayout.tsx";
import { PremiumRow } from "./PremiumRow.tsx";
import { languageNames } from "./languageNames.ts";
import { ProfileSheet, type Editor } from "./ProfileSheet.tsx";

export function ProfileContent() {
  const { t } = useLingui();
  const { partyList } = usePartyList();
  const { checkForUpdate } = use(UpdateContext);
  const [editor, setEditor] = useState<Editor | null>(null);
  const name = partyList.username?.trim();

  function openEditor(next: Editor) {
    dismissSettingsFeedback();
    setEditor(next);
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
                <ProfilePhoto id={partyList.avatarId} />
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
          description={t`Manage payment methods`}
          href={{ to: "/settings/payment-methods" }}
        />
      </ProfileGroup>
      <ProfileGroup title={t`Preferences`}>
        <ProfileRow
          icon="lucide.globe"
          title={t`Language`}
          value={languageNames()[partyList.locale ?? "system"]}
          onPress={() => openEditor("language")}
        />
        <ProfileRow
          icon="lucide.palette"
          title={t`Accent color`}
          value={<span className="bg-accent-500 block size-5 rounded-full" />}
          onPress={() => openEditor("accent")}
        />
        <ProfileRow
          icon="lucide.smartphone"
          title={t`Open last party`}
          value={partyList.openLastPartyOnLaunch ? t`On` : t`Off`}
          onPress={() => openEditor("startup")}
        />
        <PremiumRow onBrowserHelp={() => openEditor("premium")} />
        <ProfileRow icon="lucide.shield" title={t`Privacy`} onPress={() => openEditor("privacy")} />
      </ProfileGroup>
      <ProfileGroup title={t`Support`}>
        <ProfileRow icon="lucide.info" title={t`About trizum`} href={{ to: "/about" }} />
        <ProfileRow
          icon="lucide.refresh-cw"
          title={t`Check for updates`}
          onPress={checkForUpdate}
        />
      </ProfileGroup>
      {editor && (
        <ProfileSheet
          key={`${partyList.id}-${editor}`}
          editor={editor}
          onDismiss={() => setEditor(null)}
        />
      )}
    </>
  );
}

function ProfilePhoto({ id }: { id: string }) {
  const { url } = useMediaFile(id);

  return <Avatar url={url} alt="" className="size-14" />;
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

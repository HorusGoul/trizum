import { t } from "@lingui/core/macro";
import type { LinkedAuthAccount } from "#src/lib/auth-client.ts";
import { Icon } from "@trizum/ui/Icon";
import { ProfileGroup, ProfileRow } from "./profile/ProfileLayout.tsx";

export function CloudSyncAccountSettings({
  email,
  hasPasswordAccount,
  isAuthPending,
  isDeleteAccountPending,
  linkedProviderIds,
  onConnectApple,
  onConnectGoogle,
  onDeleteAccount,
  onPasswordLink,
  onSignOut,
  passwordResetMessage,
}: {
  email: string;
  hasPasswordAccount: boolean;
  isAuthPending: boolean;
  isDeleteAccountPending: boolean;
  linkedProviderIds: Set<LinkedAuthAccount["providerId"]>;
  onConnectApple: () => void;
  onConnectGoogle: () => void;
  onDeleteAccount: () => void;
  onPasswordLink: () => void;
  onSignOut: () => void;
  passwordResetMessage: string | null;
}) {
  return (
    <>
      <ProfileGroup title={t`Signed in`}>
        <ProfileRow readOnly icon="lucide.mail" title={email} />
      </ProfileGroup>
      <ProfileGroup title={t`Sign-in methods`}>
        {(["apple", "google"] as const).map((provider) => {
          const title = provider === "apple" ? t`Apple` : t`Google`;
          const icon = provider === "apple" ? "brand.apple" : "brand.google";

          return linkedProviderIds.has(provider) ? (
            <ProfileRow
              key={provider}
              readOnly
              icon={icon}
              title={title}
              description={t`Connected`}
              value={<Icon icon="lucide.check" className="text-accent-600 dark:text-accent-400" />}
            />
          ) : (
            <ProfileRow
              key={provider}
              icon={icon}
              title={title}
              description={t`Add a sign-in method`}
              isDisabled={isAuthPending}
              onPress={provider === "apple" ? onConnectApple : onConnectGoogle}
            />
          );
        })}
        <ProfileRow
          icon="lucide.key-round"
          title={t`Password`}
          description={
            passwordResetMessage ??
            (hasPasswordAccount ? t`Email a password reset link` : t`Set up password sign-in`)
          }
          isDisabled={isAuthPending}
          onPress={onPasswordLink}
        />
      </ProfileGroup>
      <ProfileGroup title={t`This device`}>
        <ProfileRow
          icon="lucide.log-out"
          title={t`Sign out`}
          description={t`Stop syncing on this device`}
          isDisabled={isAuthPending}
          onPress={onSignOut}
        />
      </ProfileGroup>
      <ProfileGroup title={t`Account`}>
        <ProfileRow
          tone="danger"
          icon="lucide.trash-2"
          title={t`Delete account`}
          description={t`Permanently delete your account`}
          isDisabled={isDeleteAccountPending}
          onPress={onDeleteAccount}
        />
      </ProfileGroup>
    </>
  );
}

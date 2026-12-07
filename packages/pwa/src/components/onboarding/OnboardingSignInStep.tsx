import { t } from "@lingui/core/macro";
import { Plural, Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { useReducer, useRef, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { CloudSyncSwitchDialog } from "#src/components/CloudSyncDialogs.tsx";
import {
  CloudSyncSignInForm,
  type AuthPendingAction,
} from "#src/components/CloudSyncSignInForm.tsx";
import { useCloudSyncAccountState } from "#src/hooks/useCloudSyncAccountState.ts";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import {
  authClient,
  getAuthRedirectUrl,
  getAuthResultUser,
  requestMagicLinkEmail,
  requestPasswordResetEmail,
  signInWithSocialAuthAccount,
  useAppSession,
  type AuthSessionUser,
  type SocialAuthProvider,
} from "#src/lib/auth-client.ts";
import { getAuthSessionStatus } from "#src/lib/authSessionStatus.ts";
import {
  isEmailFieldErrorMessage,
  isPasswordFieldErrorMessage,
} from "#src/lib/cloudSyncRouteState.ts";
import { getFailureMessage } from "#src/lib/failureMessage.ts";
import { clearNativeAuthToken } from "#src/lib/nativeAuthSession.ts";
import { StepTitle } from "./prototypes/OnboardingChrome.tsx";

type SignInMode = "magic-link" | "password" | "password-reset";

interface SignInState {
  mode: SignInMode;
  email: string;
  password: string;
  error: string | null;
  emailError: string | null;
  passwordError: string | null;
  magicLinkMessage: string | null;
  passwordResetMessage: string | null;
  pendingAction: AuthPendingAction | null;
  optimisticUser: AuthSessionUser | null;
}

type SignInAction =
  | { type: "modeChanged"; mode: SignInMode }
  | { type: "emailChanged"; value: string }
  | { type: "passwordChanged"; value: string }
  | { type: "started"; action: AuthPendingAction }
  | { type: "failed"; message: string }
  | { type: "settled" }
  | { type: "magicLinkSent"; message: string }
  | { type: "passwordResetSent"; message: string }
  | { type: "signedIn"; user: AuthSessionUser | undefined }
  | { type: "signedOut" };

const initialSignInState: SignInState = {
  mode: "magic-link",
  email: "",
  password: "",
  error: null,
  emailError: null,
  passwordError: null,
  magicLinkMessage: null,
  passwordResetMessage: null,
  pendingAction: null,
  optimisticUser: null,
};

const clearedFeedback = {
  error: null,
  emailError: null,
  passwordError: null,
  magicLinkMessage: null,
  passwordResetMessage: null,
} satisfies Partial<SignInState>;

function signInReducer(state: SignInState, action: SignInAction): SignInState {
  switch (action.type) {
    case "modeChanged":
      return { ...state, ...clearedFeedback, mode: action.mode };
    case "emailChanged":
      return { ...state, email: action.value, error: null, emailError: null, passwordError: null };
    case "passwordChanged":
      return { ...state, password: action.value, error: null, passwordError: null };
    case "started":
      return { ...state, ...clearedFeedback, pendingAction: action.action };
    case "failed":
      if (isEmailFieldErrorMessage(action.message)) {
        return { ...state, emailError: action.message };
      }

      if (isPasswordFieldErrorMessage(action.message)) {
        return { ...state, passwordError: action.message };
      }

      return { ...state, error: action.message };
    case "settled":
      return { ...state, pendingAction: null };
    case "magicLinkSent":
      return { ...state, magicLinkMessage: action.message };
    case "passwordResetSent":
      return { ...state, passwordResetMessage: action.message };
    case "signedIn":
      return { ...state, password: "", optimisticUser: action.user ?? state.optimisticUser };
    case "signedOut":
      return { ...initialSignInState, mode: state.mode, email: state.email };
  }
}

export interface OnboardingSignInStepProps {
  /** The party the user just created or joined, shown as what sync will protect. */
  partySummary?: { name: string; symbol: string; participantCount: number };
  /** Where web sign-in redirects (social and magic links) come back to. */
  returnTo: string;
  onContinueWithoutAccount: () => void;
  onSignedInComplete: () => void;
  /**
   * The user chose to use their account's existing cloud data on this device. The active
   * profile is now that one, which may not contain the party from this onboarding.
   */
  onCloudDataActivated: () => void;
  headline?: ReactNode;
  subtitle?: ReactNode;
  /** Label of the button that skips signing in. Defaults to "Continue without signing in". */
  continueLabel?: ReactNode;
}

/**
 * The last onboarding step: offers trizum cloud sign-in to back up and sync the party,
 * and always lets the user continue without an account.
 */
export function OnboardingSignInStep({
  partySummary,
  returnTo,
  onContinueWithoutAccount,
  onSignedInComplete,
  onCloudDataActivated,
  headline,
  subtitle,
  continueLabel,
}: OnboardingSignInStepProps) {
  const { partyList } = usePartyList();
  const session = useAppSession();
  const [state, dispatch] = useReducer(signInReducer, initialSignInState);
  const user = session.data?.user ?? state.optimisticUser;
  const isPending = state.pendingAction !== null;
  const sessionStatus = getAuthSessionStatus(session);
  const isSignInSuccessVisibleRef = useRef(false);

  const {
    activateCloudSyncOnDevice,
    clearCloudSyncState,
    isCloudSyncSwitchOpen,
    retryAccountState,
    syncStatus,
  } = useCloudSyncAccountState({
    isOffline: session.isOffline,
    isSignInSuccessVisibleRef,
    // The device switched to the account's existing cloud data; nothing is left to set up.
    onCloudDataActivated: () => onCloudDataActivated(),
    partyList,
    userId: user?.id,
  });

  function fail(message: string | undefined, fallback: string) {
    dispatch({ type: "failed", message: message ?? fallback });
  }

  function onSignedIn(signedInUser: AuthSessionUser | undefined) {
    if (signedInUser) trackEvent("auth_signed_in");
    toast.success(t`Signed in`);
    dispatch({ type: "signedIn", user: signedInUser });
    void session.refetch();
  }

  async function onSocialSignIn(provider: SocialAuthProvider) {
    dispatch({ type: "started", action: provider });

    try {
      trackEvent("auth_social_sign_in_requested");
      const result = await signInWithSocialAuthAccount(provider, returnTo);

      if (result?.error) {
        dispatch({ type: "failed", message: result.error.message ?? t`Authentication failed` });
      } else {
        const redirectUrl = getAuthRedirectUrl(result.data);

        if (redirectUrl) window.location.replace(redirectUrl);
        else onSignedIn(getAuthResultUser(result.data));
      }
    } catch (error) {
      fail(getFailureMessage(error), t`Authentication failed`);
    }

    dispatch({ type: "settled" });
  }

  async function onMagicLinkSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    dispatch({ type: "started", action: "magic-link" });

    try {
      await requestMagicLinkEmail({
        email: state.email,
        name: partyList.username.trim() || state.email,
        returnTo,
      });
      dispatch({ type: "magicLinkSent", message: t`Check your email for the sign-in link` });
      trackEvent("auth_magic_link_requested");
      toast.success(t`Sign-in link sent`);
    } catch (error) {
      fail(getFailureMessage(error), t`Could not send sign-in link`);
    }

    dispatch({ type: "settled" });
  }

  async function onPasswordSignInSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    dispatch({ type: "started", action: "password" });

    try {
      const result = await authClient.signIn.email({
        email: state.email,
        password: state.password,
        rememberMe: true,
      });

      if (result.error) {
        dispatch({ type: "failed", message: result.error.message ?? t`Authentication failed` });
      } else {
        onSignedIn(getAuthResultUser(result.data));
      }
    } catch (error) {
      fail(getFailureMessage(error), t`Authentication failed`);
    }

    dispatch({ type: "settled" });
  }

  async function onPasswordResetSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    dispatch({ type: "started", action: "password-reset" });

    try {
      await requestPasswordResetEmail(state.email);
      trackEvent("auth_password_reset_requested");
      dispatch({ type: "passwordResetSent", message: t`Check your email for the password link` });
      toast.success(t`Password email sent`);
    } catch (error) {
      fail(getFailureMessage(error), t`Could not send password email`);
    }

    dispatch({ type: "settled" });
  }

  async function onSignOut() {
    try {
      const result = await authClient.signOut();

      if (result.error) {
        toast.error(result.error.message ?? t`Could not sign out`);

        return;
      }

      trackEvent("auth_signed_out");
      clearNativeAuthToken();
      // Forget the optimistic user and the pending switch, so the step offers sign-in again.
      dispatch({ type: "signedOut" });
      clearCloudSyncState();
      await session.refetch();
    } catch {
      toast.error(t`Could not sign out`);
    }
  }

  const summary = partySummary ? <PartySummaryCard {...partySummary} /> : null;
  const openLabel = partySummary ? <Trans>Open party</Trans> : <Trans>Continue</Trans>;

  // Checked before the account: a remembered account cannot sync while offline.
  if (session.isOffline) {
    return (
      <StepLayout
        icon="lucide.wifi-off"
        headline={<Trans>Saved on this device</Trans>}
        subtitle={
          user ? (
            <Trans>
              You're offline. Your party is saved on this device and syncs to trizum cloud when
              you're back online.
            </Trans>
          ) : (
            <Trans>
              You're offline. Your party is saved on this device. You can sign in to trizum cloud
              later from Settings.
            </Trans>
          )
        }
      >
        {summary}
        <Button
          color="accent"
          size="lg"
          className="font-semibold"
          onPress={user ? onSignedInComplete : onContinueWithoutAccount}
        >
          {openLabel}
        </Button>
      </StepLayout>
    );
  }

  if (user) {
    const email = user.email;

    const switchDialog = (
      <CloudSyncSwitchDialog
        isOpen={isCloudSyncSwitchOpen}
        onSignOut={() => {
          void onSignOut();
        }}
        onUseCloudData={() => {
          void activateCloudSyncOnDevice();
        }}
      />
    );

    if (syncStatus === "synced") {
      return (
        <StepLayout
          icon="lucide.cloud-check"
          headline={<Trans>Synced to trizum cloud</Trans>}
          subtitle={
            <Trans>Signed in as {email}. Your parties are backed up on every device.</Trans>
          }
        >
          {summary}
          <Button color="accent" size="lg" className="font-semibold" onPress={onSignedInComplete}>
            {openLabel}
          </Button>
          {switchDialog}
        </StepLayout>
      );
    }

    if (syncStatus === "failed") {
      return (
        <StepLayout
          icon="lucide.cloud-off"
          headline={<Trans>Saved on this device</Trans>}
          subtitle={
            <Trans>
              Signed in as {email}, but sync could not be set up yet. Your party is safe on this
              device.
            </Trans>
          }
        >
          {summary}
          <Button color="accent" size="lg" className="font-semibold" onPress={retryAccountState}>
            <Trans>Retry sync</Trans>
          </Button>
          <Button color="transparent" onPress={onSignedInComplete}>
            <Trans>Continue without syncing</Trans>
          </Button>
          {switchDialog}
        </StepLayout>
      );
    }

    return (
      <StepLayout
        icon="lucide.cloud-upload"
        headline={<Trans>Setting up sync…</Trans>}
        subtitle={<Trans>Signed in as {email}. Backing up your parties to trizum cloud.</Trans>}
      >
        {summary}
        <Button color="accent" size="lg" className="font-semibold" isPending>
          <Trans>Setting up sync…</Trans>
        </Button>
        {/* Leaving stops waiting; trizum cloud in Settings finishes setting up sync later. */}
        <Button color="transparent" onPress={onSignedInComplete}>
          <Trans>Continue without waiting</Trans>
        </Button>
        {switchDialog}
      </StepLayout>
    );
  }

  return (
    <StepLayout
      icon="lucide.cloud"
      headline={headline ?? <Trans>Keep your party safe</Trans>}
      subtitle={
        subtitle ?? (
          <Trans>
            Sign in to back up your parties and use trizum on all your devices. It's optional.
          </Trans>
        )
      }
    >
      {summary}

      <div className="surface flex flex-col gap-4 rounded-3xl p-4">
        {sessionStatus === "pending" ? (
          <output className="text-sm text-neutral-600 dark:text-neutral-400">
            <Trans>Checking account…</Trans>
          </output>
        ) : (
          <CloudSyncSignInForm
            authState={{
              email: state.email,
              emailError: state.emailError,
              error: state.error,
              magicLinkMessage: state.magicLinkMessage,
              password: state.password,
              passwordError: state.passwordError,
              passwordResetMessage: state.passwordResetMessage,
              pendingAction: state.pendingAction,
            }}
            mode={state.mode}
            onAuthEmailChange={(value) => dispatch({ type: "emailChanged", value })}
            onAuthPasswordChange={(value) => dispatch({ type: "passwordChanged", value })}
            onBackToSignIn={() => dispatch({ type: "modeChanged", mode: "magic-link" })}
            onForgotPassword={() => dispatch({ type: "modeChanged", mode: "password-reset" })}
            onMagicLinkSubmit={(event) => {
              void onMagicLinkSubmit(event);
            }}
            onPasswordResetSubmit={(event) => {
              void onPasswordResetSubmit(event);
            }}
            onPasswordSignInSubmit={(event) => {
              void onPasswordSignInSubmit(event);
            }}
            onSocialSignIn={(provider) => {
              void onSocialSignIn(provider);
            }}
            onTryAnotherEmail={() => dispatch({ type: "modeChanged", mode: "magic-link" })}
            onUseMagicLink={() => dispatch({ type: "modeChanged", mode: "magic-link" })}
            onUsePassword={() => dispatch({ type: "modeChanged", mode: "password" })}
            status={{
              isPending,
              isPasswordSignInEnabled: true,
              isSignInSuccessVisible: false,
            }}
          />
        )}
      </div>

      <Button color="transparent" isDisabled={isPending} onPress={onContinueWithoutAccount}>
        {continueLabel ?? <Trans>Continue without signing in</Trans>}
      </Button>
    </StepLayout>
  );
}

function StepLayout({
  icon,
  headline,
  subtitle,
  children,
}: {
  icon: IconProps["icon"];
  headline: ReactNode;
  subtitle: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-3 px-2 pt-2 text-center">
        <span className="surface flex size-14 items-center justify-center rounded-full text-neutral-700 dark:text-neutral-200">
          <Icon icon={icon} width={28} height={28} />
        </span>
        <StepTitle className="text-2xl font-semibold">{headline}</StepTitle>
        <p aria-live="polite" className="text-neutral-600 dark:text-neutral-400">
          {subtitle}
        </p>
      </div>
      {children}
    </div>
  );
}

function PartySummaryCard({
  name,
  symbol,
  participantCount,
}: {
  name: string;
  symbol: string;
  participantCount: number;
}) {
  return (
    <div className="surface flex items-center gap-3 rounded-3xl p-4">
      <span
        aria-hidden
        className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-neutral-100 text-2xl dark:bg-neutral-800"
      >
        {symbol}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-semibold text-neutral-950 dark:text-neutral-50">{name}</span>
        <span className="text-sm text-neutral-600 dark:text-neutral-400">
          {participantCount === 1 ? (
            <Trans>Just you for now</Trans>
          ) : (
            <Plural value={participantCount} one="# person" other="# people" />
          )}
        </span>
      </div>
    </div>
  );
}

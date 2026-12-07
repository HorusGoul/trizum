import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { Icon, type IconProps } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import {
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { AppEmojiField } from "#src/components/AppEmojiField.tsx";
import { OnboardingJoinStep } from "#src/components/onboarding/OnboardingJoinStep.tsx";
import { OnboardingPartySignIn } from "#src/components/onboarding/OnboardingPartySignIn.tsx";
import { CurrencyQuickPicker, PartyPresetChips } from "#src/components/PartyDetailsControls.tsx";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import {
  createPartyAndJoin,
  CreatePartyValidationError,
  getOptionalParticipantNameError,
  getParticipantNamesError,
  splitParticipantNames,
  type PendingPartyCreation,
} from "#src/lib/createParty.ts";
import { getDefaultCurrencyCode, getNameAfterPreset } from "#src/lib/currencies.ts";
import { focusInputIntoView } from "#src/lib/focusInputIntoView.ts";
import type { CurrencyCode } from "#src/lib/money.ts";
import { validatePartyTitle } from "#src/lib/validation.ts";
import { DEFAULT_PARTY_SYMBOL } from "#src/models/party.ts";
import {
  BackStepButton,
  DemoSymbol,
  FeatureTip,
  ProgressBar,
  StepHeading,
  StepTitle,
  StepTransition,
  Wordmark,
  YouBadge,
} from "./OnboardingChrome.tsx";
import {
  JOIN_STEP,
  parseStep,
  SIGN_IN_STEP,
  stepSpring,
  toggleSpring,
  useDemoMoney,
  useStepDirection,
  type OnboardingPrototypeProps,
} from "./onboardingShared.ts";

const STEPS = ["welcome", "create-details", "create-people", JOIN_STEP, SIGN_IN_STEP] as const;

/** Each step's place in the flow; joining is an alternative to the first creation step. */
const STEP_POSITIONS: Record<(typeof STEPS)[number], number> = {
  welcome: 0,
  "create-details": 1,
  join: 1,
  "create-people": 2,
  signin: 3,
};

const MAX_PARTY_NAME_LENGTH = 50;

interface DraftFriend {
  id: string;
  name: string;
}

/**
 * Onboarding as a short conversation: one question per screen with a progress bar,
 * each step teaching one thing trizum does well.
 *
 * The draft lives here, above the steps, so stepping back and forth keeps every field.
 */
export function ConversationalWizardOnboarding({
  scanner,
  step: requestedStep,
  partyId,
  onStepChange,
  onStepBack,
  onPartyCreated,
  onFinishToParty,
  onCloudDataActivated,
  onJoinPartyId,
  onSkipToHome,
  onSignInExistingAccount,
  buildSignInReturnTo,
}: OnboardingPrototypeProps) {
  const repo = useRepo();
  const { partyList, partyListHandle } = usePartyList();
  const nameInputId = useId();
  const creatorNameInputId = useId();
  const friendInputId = useId();

  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [symbol, setSymbol] = useState(DEFAULT_PARTY_SYMBOL);
  const [currency, setCurrency] = useState<CurrencyCode>(getDefaultCurrencyCode);
  const [creatorName, setCreatorName] = useState(() => partyList.username.trim());
  const [friends, setFriends] = useState<DraftFriend[]>([]);
  const [friendDraft, setFriendDraft] = useState("");
  const [friendError, setFriendError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  // Set synchronously, so a second tap before the next render cannot create a second party.
  const isCreatingRef = useRef(false);
  const pendingCreationRef = useRef<PendingPartyCreation | null>(null);

  const nameError = validatePartyTitle(name);
  const showNameError = nameTouched && nameError !== null;
  const creatorNameError = getOptionalParticipantNameError(creatorName);

  const parsedStep = parseStep(requestedStep, STEPS);
  const needsDetailsFallback = parsedStep === "create-people" && nameError !== null;

  // Steps that need what came before fall back to it: a reload loses the draft, and the
  // sign-in step needs a party.
  const step =
    parsedStep === SIGN_IN_STEP && !partyId
      ? STEPS[0]
      : needsDetailsFallback
        ? "create-details"
        : parsedStep;

  // Replace the URL when reloading `create-people` without a draft, so typing the first
  // character of the party name does not immediately jump back to `create-people`.
  useEffect(() => {
    if (needsDetailsFallback) {
      onStepChange("create-details", { replace: true });
    }
  }, [needsDetailsFallback, onStepChange]);

  const direction = useStepDirection(STEP_POSITIONS[step]);

  function onDetailsSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNameTouched(true);

    if (nameError) {
      document.getElementById(nameInputId)?.focus();

      return;
    }

    onStepChange("create-people");
  }

  /** Adds the typed names, or keeps them with an error when one is too long. */
  function addFriends(draft = friendDraft) {
    const names = splitParticipantNames(draft);
    const error = getParticipantNamesError(draft);

    if (error) {
      setFriendDraft(draft);
      setFriendError(error);

      return;
    }

    setFriendDraft("");
    setFriendError(null);

    if (names.length === 0) return;

    setFriends((current) => [
      ...current,
      ...names.map((friendName) => ({ id: crypto.randomUUID(), name: friendName })),
    ]);
  }

  async function onPeopleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isCreatingRef.current) return;

    if (creatorNameError) {
      document.getElementById(creatorNameInputId)?.focus();

      return;
    }

    const pendingError = getParticipantNamesError(friendDraft);

    if (pendingError) {
      setFriendError(pendingError);
      document.getElementById(friendInputId)?.focus();

      return;
    }

    isCreatingRef.current = true;
    setIsCreating(true);

    try {
      const result = await createPartyAndJoin({
        repo,
        partyListHandle,
        pendingCreationRef,
        values: {
          name,
          symbol,
          currency,
          creatorName,
          otherParticipants: friends,
          pendingParticipantName: friendDraft,
        },
      });

      onPartyCreated(result);
    } catch (error) {
      if (error instanceof CreatePartyValidationError) {
        if (error.field === "name" || error.field === "description") {
          setNameTouched(true);
          onStepBack("create-details");
        } else if (error.field === "participants") {
          setFriendError(error.message);
        } else {
          toast.error(error.message);
        }

        return;
      }

      toast.error(t`Could not create the party`);
    } finally {
      isCreatingRef.current = false;
      setIsCreating(false);
    }
  }

  return (
    <div className="relative flex flex-1 flex-col">
      <StepTransition stepKey={step} direction={direction} className="flex flex-1 flex-col">
        {step === "welcome" ? (
          <WelcomeStep
            onCreate={() => onStepChange("create-details")}
            onJoin={() => onStepChange(JOIN_STEP)}
            onSkip={onSkipToHome}
            onSignIn={onSignInExistingAccount}
          />
        ) : step === "create-details" ? (
          <WizardStep progress={1 / 3} onBack={() => onStepBack("welcome")}>
            <form onSubmit={onDetailsSubmit} noValidate className="flex flex-1 flex-col gap-5">
              <StepHeading
                title={<Trans>What are you splitting?</Trans>}
                subtitle={<Trans>Name your party. You can change it any time.</Trans>}
              />

              <div className="surface flex flex-col gap-4 rounded-3xl p-4">
                <div className="flex items-start gap-2">
                  <AppEmojiField
                    label={t`Symbol`}
                    visuallyHideLabel
                    value={symbol}
                    onChange={setSymbol}
                  />
                  <AppTextField
                    id={nameInputId}
                    label={t`Party name`}
                    placeholder={t`Lisbon weekend`}
                    maxLength={MAX_PARTY_NAME_LENGTH}
                    value={name}
                    onChange={setName}
                    onBlur={() => {
                      if (name) setNameTouched(true);
                    }}
                    errorMessage={showNameError ? (nameError ?? undefined) : undefined}
                    isInvalid={showNameError}
                    className="flex-1"
                  />
                </div>

                <PartyPresetChips
                  className="-mx-4 px-4"
                  onSelect={(preset) => {
                    setSymbol(preset.symbol);
                    setName((current) => getNameAfterPreset(current, preset));
                  }}
                />

                <CurrencyQuickPicker value={currency} onChange={setCurrency} />
              </div>

              <FeatureTip icon="lucide.globe">
                <Trans>
                  Multi-currency ready — log expenses in any currency and trizum converts
                  automatically.
                </Trans>
              </FeatureTip>

              <WizardDock>
                <Button color="accent" size="lg" type="submit" className="font-semibold">
                  <Trans>Next</Trans>
                </Button>
              </WizardDock>
            </form>
          </WizardStep>
        ) : step === "create-people" ? (
          <WizardStep progress={2 / 3} onBack={() => onStepBack("create-details")}>
            <form
              onSubmit={(event) => {
                void onPeopleSubmit(event);
              }}
              noValidate
              className="flex flex-1 flex-col gap-5"
            >
              <StepHeading
                title={<Trans>Who's coming?</Trans>}
                subtitle={<Trans>Add friends now or share an invite link later.</Trans>}
              />

              <section className="surface flex flex-col gap-3 rounded-3xl p-4">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">
                    <Trans>Your name</Trans>
                  </span>
                  <YouBadge />
                </div>
                <AppTextField
                  id={creatorNameInputId}
                  aria-label={t`Your name`}
                  placeholder={t`Your name (optional)`}
                  value={creatorName}
                  onChange={setCreatorName}
                  errorMessage={creatorNameError ?? undefined}
                  isInvalid={creatorNameError !== null}
                />
              </section>

              <section className="surface flex flex-col gap-3 rounded-3xl p-4">
                <span className="text-sm font-semibold">
                  <Trans>Add friends (optional)</Trans>
                </span>

                {friends.length > 0 ? (
                  <ul aria-label={t`People in this party`} className="flex flex-wrap gap-2">
                    <AnimatePresence initial={false}>
                      {friends.map(({ id, name: friendName }) => (
                        <FriendChip
                          key={id}
                          name={friendName}
                          onRemove={() =>
                            setFriends((current) => current.filter((friend) => friend.id !== id))
                          }
                        />
                      ))}
                    </AnimatePresence>
                  </ul>
                ) : null}

                <div className="flex items-start gap-2">
                  <AppTextField
                    id={friendInputId}
                    aria-label={t`Add a friend`}
                    placeholder={t`Name, then Enter`}
                    value={friendDraft}
                    onChange={(value) => {
                      // A comma finishes a name, like Enter.
                      if (value.includes(",")) {
                        addFriends(value);
                      } else {
                        setFriendDraft(value);
                        setFriendError(null);
                      }
                    }}
                    errorMessage={friendError ?? undefined}
                    isInvalid={friendError !== null}
                    className="flex-1"
                    onKeyDown={(event) => {
                      if (event.key !== "Enter") return;

                      event.preventDefault();
                      const input = event.currentTarget;
                      addFriends();
                      window.requestAnimationFrame(() => focusInputIntoView(input));
                    }}
                  />
                  <IconButton
                    icon="lucide.plus"
                    aria-label={t`Add friend`}
                    color="neutral"
                    className="shrink-0"
                    isDisabled={!friendDraft.trim()}
                    onPress={() => addFriends()}
                  />
                </div>
              </section>

              <FeatureTip icon="lucide.wifi-off">
                <Trans>
                  Works offline too — add expenses anywhere and they sync automatically when you
                  reconnect.
                </Trans>
              </FeatureTip>

              <WizardDock>
                <Button
                  color="accent"
                  size="lg"
                  type="submit"
                  className="font-semibold"
                  isPending={isCreating}
                >
                  <Trans>Create party</Trans>
                </Button>
              </WizardDock>
            </form>
          </WizardStep>
        ) : step === JOIN_STEP ? (
          <WizardStep progress={1 / 2} onBack={() => onStepBack("welcome")}>
            <StepHeading
              title={<Trans>Join a party</Trans>}
              subtitle={<Trans>Scan the QR code or paste the link someone shared with you.</Trans>}
            />
            <OnboardingJoinStep scanner={scanner} onJoinedPartyId={onJoinPartyId} />
            <FeatureTip icon="lucide.refresh-cw">
              <Trans>Changes sync in real time so everyone always sees up-to-date balances.</Trans>
            </FeatureTip>
          </WizardStep>
        ) : partyId ? (
          <WizardStep progress={1}>
            <FeatureRecap />
            <Suspense fallback={null}>
              <OnboardingPartySignIn
                partyId={partyId}
                returnTo={buildSignInReturnTo(partyId)}
                continueLabel={<Trans>Not now, open my party</Trans>}
                onContinueWithoutAccount={() => onFinishToParty(partyId)}
                onSignedInComplete={() => onFinishToParty(partyId)}
                onCloudDataActivated={() => onCloudDataActivated(partyId)}
              />
            </Suspense>
          </WizardStep>
        ) : null}
      </StepTransition>
    </div>
  );
}

function WizardStep({
  progress,
  onBack,
  children,
}: {
  progress: number;
  onBack?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="pb-safe-offset-4 container flex flex-1 flex-col gap-5 px-4">
      <div className="flex h-14 items-center gap-3">
        {onBack ? (
          <span className="-ml-2">
            <BackStepButton onPress={onBack} />
          </span>
        ) : null}
        <ProgressBar value={progress} label={t`Setup progress`} />
      </div>
      {children}
    </div>
  );
}

/** Keeps the step's main action at the bottom of the screen, within thumb reach. */
function WizardDock({ children }: { children: ReactNode }) {
  return <div className="mt-auto flex flex-col gap-2 pt-2">{children}</div>;
}

function FriendChip({ name, onRemove }: { name: string; onRemove: () => void }) {
  const shouldReduceMotion = useReducedMotion() ?? false;

  return (
    <m.li
      layout={!shouldReduceMotion}
      initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
      transition={toggleSpring}
      className="flex h-11 items-center rounded-full bg-neutral-100 pl-3.5 dark:bg-neutral-800"
    >
      <span className="max-w-40 truncate text-sm font-medium">{name}</span>
      <IconButton
        icon="lucide.x"
        aria-label={t`Remove ${name}`}
        // A full 44 × 44 touch target, as tall as the chip.
        className="size-11 shrink-0"
        onPress={onRemove}
      />
    </m.li>
  );
}

function WelcomeStep({
  onCreate,
  onJoin,
  onSkip,
  onSignIn,
}: {
  onCreate: () => void;
  onJoin: () => void;
  onSkip: () => void;
  onSignIn: () => void;
}) {
  return (
    <div className="pb-safe-offset-4 container flex flex-1 flex-col px-4">
      <div className="flex h-14 items-center justify-between">
        <Wordmark />
        <Button color="neutral" size="sm" className="w-auto px-4 font-semibold" onPress={onSignIn}>
          <Trans>Sign in</Trans>
        </Button>
      </div>

      <div className="flex flex-1 flex-col justify-center gap-6 py-4">
        <PartyCardFan />
        <div className="flex flex-col gap-2 text-center">
          <StepTitle className="text-[2rem]">
            <Trans>Split expenses, stay even.</Trans>
          </StepTitle>
          <p className="mx-auto max-w-sm text-base leading-snug text-pretty text-neutral-600 dark:text-neutral-400">
            <Trans>
              Shared costs for trips, dinners and homes. Free, private, and offline-first.
            </Trans>
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Button color="accent" size="lg" className="font-semibold" onPress={onCreate}>
          <Trans>Create a party</Trans>
        </Button>
        <Button color="neutral" size="lg" className="font-semibold" onPress={onJoin}>
          <Trans>Join with a code or QR</Trans>
        </Button>
        <div className="flex items-center justify-center gap-1">
          <ButtonLink
            href={{ to: "/migrate/tricount" }}
            size="sm"
            className="w-auto px-3 font-medium text-neutral-600 dark:text-neutral-400"
          >
            <Trans>Import from Tricount</Trans>
          </ButtonLink>
          <span aria-hidden className="text-neutral-400 dark:text-neutral-500">
            ·
          </span>
          <Button
            color="transparent"
            size="sm"
            className="w-auto px-3 font-medium text-neutral-600 dark:text-neutral-400"
            onPress={onSkip}
          >
            <Trans>Skip</Trans>
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Three example parties fanned like cards in a hand, each with its balance. */
function PartyCardFan() {
  const formatMoney = useDemoMoney();
  const shouldReduceMotion = useReducedMotion() ?? false;

  const amountYouOwe = formatMoney(12);
  const amountOwedToYou = formatMoney(42.5);

  // Top to bottom; each card tucks slightly under the one below it, like a loose deck.
  const cards = [
    {
      symbol: "🏝️",
      name: t`Lisbon Trip`,
      balance: t`You're owed ${amountOwedToYou}`,
      rotate: -2.5,
      x: -8,
      y: -54,
    },
    {
      symbol: "🍕",
      name: t`Friday Dinner`,
      balance: t`You owe ${amountYouOwe}`,
      rotate: 2,
      x: 10,
      y: 0,
    },
    {
      symbol: "🏠",
      name: t`Flatmates`,
      balance: t`All even`,
      rotate: -1,
      x: -4,
      y: 54,
    },
  ];

  return (
    <div aria-hidden className="relative mx-auto h-48 w-full max-w-[17rem]">
      {cards.map((card, position) => (
        <m.div
          key={card.name}
          className="surface absolute inset-x-0 top-1/2 -mt-8 flex h-16 items-center gap-3 rounded-3xl px-3"
          initial={
            shouldReduceMotion
              ? { opacity: 0, rotate: card.rotate, x: card.x, y: card.y }
              : { opacity: 0, rotate: 0, x: 0, y: card.y + 24 }
          }
          animate={{ opacity: 1, rotate: card.rotate, x: card.x, y: card.y }}
          transition={{ ...stepSpring, delay: 0.08 + position * 0.09 }}
        >
          <DemoSymbol symbol={card.symbol} className="size-10" />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-semibold">{card.name}</span>
            <span className="truncate text-xs text-neutral-600 dark:text-neutral-400">
              {card.balance}
            </span>
          </div>
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
            <Icon icon="lucide.cloud-check" width={13} height={13} />
          </span>
        </m.div>
      ))}
    </div>
  );
}

function FeatureRecap() {
  const shouldReduceMotion = useReducedMotion() ?? false;

  const features: { icon: IconProps["icon"]; label: ReactNode }[] = [
    { icon: "lucide.wifi-off", label: <Trans>Offline-first</Trans> },
    { icon: "lucide.arrow-right-left", label: <Trans>Smart settlements</Trans> },
    { icon: "lucide.receipt", label: <Trans>Receipt photos</Trans> },
  ];

  return (
    <ul aria-label={t`What you get`} className="flex flex-wrap justify-center gap-2">
      {features.map(({ icon, label }, position) => (
        <m.li
          key={icon}
          initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
          animate={shouldReduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          transition={{ ...stepSpring, delay: position * 0.06 }}
          className="surface flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-neutral-700 dark:text-neutral-200"
        >
          <Icon icon={icon} width={13} height={13} />
          {label}
        </m.li>
      ))}
    </ul>
  );
}

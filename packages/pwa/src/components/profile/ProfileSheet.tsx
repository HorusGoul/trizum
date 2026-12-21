import { Trans, useLingui } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { ColorSlider, ColorThumb, SliderTrack } from "@trizum/ui/Color";
import { AppTextField } from "@trizum/ui/fields/TextField";
import { Icon } from "@trizum/ui/Icon";
import {
  ModalSheet,
  ModalSheetContent,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";
import { RowButton } from "@trizum/ui/RowButton";
import { SwitchField } from "@trizum/ui/SwitchField";
import { defaultThemeHue, setThemeHue } from "@trizum/ui/theme";
import { useMediaQuery } from "@trizum/ui/useMediaQuery";
import { useState } from "react";
import { showSettingsSaved } from "#src/lib/settingsFeedback.ts";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { useAdvertising } from "#src/lib/advertising/AdvertisingContext.ts";
import { setAnalyticsEnabled } from "#src/lib/analytics.ts";
import { SUPPORTED_LOCALES, type SupportedLocale } from "#src/lib/locales.ts";
import { validatePartyParticipantName } from "#src/lib/validation.ts";
import { languageNames } from "./languageNames.ts";
import { PremiumBrowserInstructions } from "../PremiumBrowserHelp.tsx";
import { AvatarPicker } from "../AvatarPicker.tsx";

export type Editor = "identity" | "language" | "accent" | "startup" | "privacy" | "premium";

export function ProfileSheet({ editor, onDismiss }: { editor: Editor; onDismiss: () => void }) {
  const { t } = useLingui();
  const { partyList, updateSettings } = usePartyList();
  const [open, setOpen] = useState(true);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [username, setUsername] = useState(partyList.username ?? "");
  const [uploading, setUploading] = useState(false);
  const [avatarId, setAvatarId] = useState(partyList.avatarId ?? null);
  const [hue, setHue] = useState(partyList.hue ?? defaultThemeHue);

  const [language, setLanguage] = useState<SupportedLocale | "system">(
    partyList.locale ?? "system",
  );

  const [startup, setStartup] = useState(partyList.openLastPartyOnLaunch ?? false);
  const [touched, setTouched] = useState(false);
  const nameError = username.trim() ? validatePartyParticipantName(username) : t`Name is required`;

  const changed = {
    identity: username.trim() !== partyList.username || avatarId !== (partyList.avatarId ?? null),
    language: language !== (partyList.locale ?? "system"),
    accent: hue !== (partyList.hue ?? defaultThemeHue),
    startup: startup !== (partyList.openLastPartyOnLaunch ?? false),
  };

  const titles = {
    identity: t`Edit profile`,
    language: t`Language`,
    accent: t`Accent color`,
    startup: t`Open last party`,
    privacy: t`Privacy`,
    premium: t`Premium in the mobile app`,
  };

  function cancel() {
    if (editor === "accent") setThemeHue(partyList.hue ?? defaultThemeHue);
    setOpen(false);
  }

  function save() {
    if (editor === "privacy" || editor === "premium" || !changed[editor]) return;

    if (editor === "identity") {
      setTouched(true);

      if (nameError || uploading) return;
      updateSettings({
        username: username.trim(),
        ...(avatarId !== (partyList.avatarId ?? null) && { avatarId }),
      });
    } else if (editor === "language") {
      updateSettings({ locale: language === "system" ? undefined : language });
    } else if (editor === "accent") {
      updateSettings({ hue });
    } else if (editor === "startup") {
      updateSettings({ openLastPartyOnLaunch: startup });
    }

    setOpen(false);
    showSettingsSaved();
  }

  return (
    <ModalSheet
      isOpen={open}
      onOpenChange={cancel}
      onCloseEnd={onDismiss}
      prefersReducedMotion={reducedMotion}
    >
      <ModalSheetHeader>
        <ModalSheetSection>
          <ModalSheetTitle>{titles[editor]}</ModalSheetTitle>
        </ModalSheetSection>
      </ModalSheetHeader>
      <ModalSheetContent>
        <ModalSheetSection inert={!open}>
          {editor === "premium" ? (
            <>
              <PremiumBrowserInstructions />
              <Button color="accent" className="mt-5" onPress={cancel}>
                <Trans>Done</Trans>
              </Button>
            </>
          ) : editor === "privacy" ? (
            <PrivacyOptions onDone={cancel} />
          ) : (
            <form
              className="flex flex-col gap-5 pt-2"
              onSubmit={(event) => {
                event.preventDefault();
                save();
              }}
            >
              {editor === "language" && (
                <div className="flex flex-col">
                  {(["system", ...SUPPORTED_LOCALES] as const).map((locale) => (
                    <RowButton
                      key={locale}
                      type="button"
                      aria-pressed={language === locale}
                      className="flex min-h-13 items-center justify-between rounded-2xl px-3 font-medium"
                      onPress={() => setLanguage(locale)}
                    >
                      {languageNames()[locale]}
                      {language === locale && (
                        <Icon
                          icon="lucide.check"
                          className="text-accent-600 dark:text-accent-400"
                        />
                      )}
                    </RowButton>
                  ))}
                </div>
              )}
              {editor === "identity" && (
                <>
                  <AvatarPicker
                    className="justify-center"
                    value={avatarId}
                    name={username.trim() || undefined}
                    onChange={setAvatarId}
                    isUploading={uploading}
                    onUploadingChange={setUploading}
                  />
                  <AppTextField
                    className="[&_input]:text-base"
                    label={t`Username`}
                    description={t`This name is for new parties. To change it in an existing party, open Participants.`}
                    name="username"
                    value={username}
                    maxLength={50}
                    onBlur={() => setTouched(true)}
                    onChange={(value) => {
                      setTouched(true);
                      setUsername(value);
                    }}
                    errorMessage={nameError ?? undefined}
                    isInvalid={touched && !!nameError}
                  />
                </>
              )}
              {editor === "startup" && (
                <SwitchField
                  label={<Trans>Open last party on launch</Trans>}
                  description={
                    <Trans>Automatically open the last visited party when you open the app</Trans>
                  }
                  isSelected={startup}
                  onChange={setStartup}
                />
              )}
              {editor === "accent" && (
                <ColorSlider
                  aria-label={titles.accent}
                  className="px-2 py-4"
                  channel="hue"
                  value={`hsl(${hue}, 100%, 50%)`}
                  onChange={(color) => {
                    const value = color.getChannelValue("hue");
                    setHue(value);
                    setThemeHue(value);
                  }}
                >
                  <SliderTrack className="w-full">
                    <ColorThumb className="top-1/2" />
                  </SliderTrack>
                </ColorSlider>
              )}
              <div className="flex gap-3">
                <Button size="lg" type="button" className="flex-1" color="neutral" onPress={cancel}>
                  <Trans>Cancel</Trans>
                </Button>
                <Button
                  type="submit"
                  size="lg"
                  className="flex-1"
                  color="accent"
                  isDisabled={
                    !changed[editor] || (editor === "identity" && (uploading || !!nameError))
                  }
                >
                  <Trans>Save</Trans>
                </Button>
              </div>
            </form>
          )}
        </ModalSheetSection>
      </ModalSheetContent>
    </ModalSheet>
  );
}

function PrivacyOptions({ onDone }: { onDone: () => void }) {
  const { partyList, setUsageAnalyticsEnabled } = usePartyList();
  const { privacyOptionsRequired, showPrivacyOptions } = useAdvertising();

  return (
    <div className="flex flex-col gap-4">
      <SwitchField
        label={<Trans>Share usage analytics</Trans>}
        description={<Trans>Help us understand how trizum is used.</Trans>}
        isSelected={partyList.usageAnalyticsEnabled !== false}
        onChange={(enabled) => {
          if (!enabled) setAnalyticsEnabled(false);
          setUsageAnalyticsEnabled(enabled);
        }}
      />
      {privacyOptionsRequired && (
        <Button color="neutral" pressAction={showPrivacyOptions}>
          <Trans>Privacy and cookie settings</Trans>
        </Button>
      )}
      <Button color="accent" onPress={onDone}>
        <Trans>Done</Trans>
      </Button>
    </div>
  );
}

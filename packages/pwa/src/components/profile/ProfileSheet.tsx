import { Trans, useLingui } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";
import { Button } from "@trizum/ui/Button";
import { ColorWheel, ColorThumb, ColorWheelTrack } from "@trizum/ui/Color";
import { AppTextField } from "@trizum/ui/fields/TextField";
import {
  ModalSheet,
  ModalSheetContent,
  ModalSheetHeader,
  ModalSheetSection,
  ModalSheetTitle,
} from "@trizum/ui/ModalSheet";
import { SwitchField } from "@trizum/ui/SwitchField";
import { defaultThemeHue, setThemeHue } from "@trizum/ui/theme";
import { useMediaQuery } from "@trizum/ui/useMediaQuery";
import { useState } from "react";
import { showSettingsSaved } from "#src/lib/settingsFeedback.ts";
import { usePartyList } from "#src/hooks/usePartyList.ts";
import { useAdvertising } from "#src/lib/advertising/AdvertisingContext.ts";
import { setAnalyticsEnabled } from "#src/lib/analytics.ts";
import { validatePartyParticipantName } from "#src/lib/validation.ts";
import { PremiumBrowserInstructions } from "../PremiumBrowserHelp.tsx";
import { AvatarPicker } from "../AvatarPicker.tsx";

export type Editor = "identity" | "accent" | "privacy" | "premium";

export function ProfileSheet({ editor, onDismiss }: { editor: Editor; onDismiss: () => void }) {
  const { t } = useLingui();
  const { partyList, updateSettings } = usePartyList();
  const [open, setOpen] = useState(true);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  // Only write fields edited here. The live document may change while the sheet is open.
  const [initial] = useState(() => ({
    username: partyList.username ?? "",
    avatarId: partyList.avatarId ?? null,
    hue: partyList.hue ?? defaultThemeHue,
  }));

  const [username, setUsername] = useState(initial.username);
  const [uploading, setUploading] = useState(false);
  const [avatarId, setAvatarId] = useState(initial.avatarId);
  const [radius, setRadius] = useState(110);
  const [hue, setHue] = useState(initial.hue);

  const [touched, setTouched] = useState(false);
  const nameError = username.trim() ? validatePartyParticipantName(username) : t`Name is required`;

  const nameChanged = username.trim() !== initial.username.trim();
  const avatarChanged = avatarId !== initial.avatarId;
  const identityChanged = nameChanged || avatarChanged;

  const titles = {
    identity: t`Edit profile`,
    accent: t`Accent color`,
    privacy: t`Privacy`,
    premium: t`Premium in the mobile app`,
  };

  function cancel() {
    if (editor === "accent") setThemeHue(partyList.hue ?? defaultThemeHue);
    setOpen(false);
  }

  function save() {
    if (editor === "identity") {
      setTouched(true);

      if (!identityChanged || nameError || uploading) return;
      updateSettings({
        ...(nameChanged && { username: username.trim() }),
        ...(avatarChanged && { avatarId }),
      });
    } else if (editor === "accent") {
      if (hue !== initial.hue) updateSettings({ hue });
      else setThemeHue(partyList.hue ?? defaultThemeHue);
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
      <ModalSheetContent disableDrag={editor === "accent"}>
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
              {editor === "accent" && (
                <div
                  className="grid place-items-center"
                  ref={(node) => {
                    if (!node) return;

                    const observer = new ResizeObserver(([entry]) =>
                      setRadius(
                        Math.floor(
                          Math.min(entry.contentRect.width / 2, window.innerHeight * 0.22, 184),
                        ),
                      ),
                    );

                    observer.observe(node);

                    return () => observer.disconnect();
                  }}
                >
                  <ColorWheel
                    aria-label={titles.accent}
                    className="relative touch-none"
                    outerRadius={radius}
                    innerRadius={Math.round(radius * 0.69)}
                    value={`hsl(${hue}, 100%, 50%)`}
                    onChange={(color) => {
                      const value = color.getChannelValue("hue");
                      setHue(value);
                      setThemeHue(value);
                    }}
                  >
                    <ColorWheelTrack />
                    <ColorThumb className="size-7" />
                    <span
                      aria-hidden="true"
                      className="bg-accent-500 absolute inset-[23%] flex items-center justify-center rounded-full shadow-inner"
                    >
                      <Icon icon="lucide.check" className="size-10 text-white" />
                    </span>
                  </ColorWheel>
                </div>
              )}
              {editor === "accent" ? (
                <div className="flex flex-col gap-3">
                  <Button type="submit" size="lg" color="accent">
                    <Trans>Save</Trans>
                  </Button>
                  <Button type="button" size="lg" color="neutral" onPress={cancel}>
                    <Trans>Cancel</Trans>
                  </Button>
                </div>
              ) : (
                <div className="flex gap-3">
                  <Button
                    size="lg"
                    type="button"
                    className="flex-1"
                    color="neutral"
                    onPress={cancel}
                  >
                    <Trans>Cancel</Trans>
                  </Button>
                  <Button
                    type="submit"
                    size="lg"
                    className="flex-1"
                    color="accent"
                    isDisabled={!identityChanged || uploading || !!nameError}
                  >
                    <Trans>Save</Trans>
                  </Button>
                </div>
              )}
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

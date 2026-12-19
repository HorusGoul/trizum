import { useLingui } from "@lingui/react/macro";
import { useState } from "react";
import {
  Radio,
  RadioGroup,
  Slider,
  SliderFill,
  SliderOutput,
  SliderThumb,
  SliderTrack,
} from "react-aria-components";
import { FormDescription, Label } from "./fields/Field.js";
import { IconButton } from "./IconButton.js";
import type { SoundPreferences } from "./sounds.js";
import { cn, focusRing } from "./utils.js";

interface SoundEffectsControlProps {
  value: SoundPreferences;
  onChange: (value: SoundPreferences) => void;
}

const profileClassName = cn(
  "flex min-h-11 flex-1 cursor-pointer touch-manipulation items-center justify-center rounded-xl px-2 text-sm font-medium select-none",
  "text-neutral-600 dark:text-neutral-400 data-[selected]:bg-neutral-950 data-[selected]:text-white dark:data-[selected]:bg-neutral-50 dark:data-[selected]:text-neutral-950",
  "forced-colors:data-[selected]:outline-solid",
  focusRing,
);

export function SoundEffectsControl({ value, onChange }: SoundEffectsControlProps) {
  const { t } = useLingui();
  const [draft, setDraft] = useState<number>();
  const volume = draft ?? (value.muted ? 0 : value.volume);

  return (
    <div className="flex flex-col gap-3">
      <Slider
        className="flex flex-col gap-2"
        value={volume / 100}
        maxValue={1}
        step={0.01}
        formatOptions={{ style: "percent" }}
        onChange={(level) => setDraft(Math.round(level * 100))}
        onChangeEnd={(level) => {
          setDraft(undefined);
          const percent = Math.round(level * 100);
          onChange({ ...value, volume: percent || value.volume, muted: percent === 0 });
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <Label>{t({ id: "ui.sounds.label", message: "Sound effects" })}</Label>
          <SliderOutput className="text-sm text-neutral-600 tabular-nums dark:text-neutral-400" />
        </div>
        <div className="surface flex items-center gap-4 rounded-2xl py-1 ps-1 pe-6">
          <IconButton
            type="button"
            sound={false}
            className="size-11 shrink-0"
            icon={
              volume === 0 ? "lucide.volume-x" : volume < 50 ? "lucide.volume-1" : "lucide.volume-2"
            }
            aria-label={
              value.muted
                ? t({ id: "ui.sounds.unmute", message: "Unmute sound effects" })
                : t({ id: "ui.sounds.mute", message: "Mute sound effects" })
            }
            onPress={() => onChange({ ...value, muted: !value.muted })}
          />
          <SliderTrack className="relative flex h-11 flex-1 items-center">
            <div className="relative h-1.5 w-full rounded-full bg-neutral-950/15 dark:bg-white/20">
              <SliderFill className="bg-accent-500 rounded-full" />
            </div>
            <SliderThumb
              className={cn(
                "top-1/2 size-6 rounded-full bg-white shadow-raised forced-colors:bg-[ButtonText]",
                focusRing,
              )}
            />
          </SliderTrack>
        </div>
      </Slider>
      <RadioGroup
        aria-label={t({ id: "ui.sounds.profile", message: "Sound profile" })}
        orientation="horizontal"
        className="flex flex-col gap-2"
        value={value.profile}
        onChange={(profile) => {
          if (profile === "subtle" || profile === "expressive") onChange({ ...value, profile });
        }}
      >
        <div className="surface flex gap-1 rounded-2xl p-1">
          <Radio className={profileClassName} value="subtle">
            {t({ id: "ui.sounds.subtle", message: "Subtle" })}
          </Radio>
          <Radio className={profileClassName} value="expressive">
            {t({ id: "ui.sounds.expressive", message: "Expressive" })}
          </Radio>
        </div>
        <FormDescription>
          {value.profile === "subtle"
            ? t({
                id: "ui.sounds.subtleDescription",
                message: "Sounds for changes and confirmations.",
              })
            : t({
                id: "ui.sounds.expressiveDescription",
                message: "Also plays sounds for buttons and navigation.",
              })}
        </FormDescription>
      </RadioGroup>
    </div>
  );
}

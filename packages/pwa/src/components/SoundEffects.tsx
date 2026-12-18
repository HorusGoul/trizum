import { createContext, use, useEffect, useState, type ReactNode } from "react";
import { z } from "zod";
import { SoundEffectsControl } from "@trizum/ui/SoundEffectsControl";
import { configureSounds, playSound, type SoundPreferences } from "@trizum/ui/sounds";

const storageKey = "trizumSoundEffects:v1";
const preferencesSchema = z.object({ volume: z.int().min(1).max(100), muted: z.boolean() });
const defaults = { volume: 30, muted: false };

function readPreferences(): SoundPreferences {
  try {
    const saved = localStorage.getItem(storageKey);

    return saved ? preferencesSchema.parse(JSON.parse(saved)) : defaults;
  } catch {
    return defaults;
  }
}

const SoundEffectsContext = createContext<{
  value: SoundPreferences;
  onChange: (value: SoundPreferences) => void;
} | null>(null);

export function SoundEffectsProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState(readPreferences);

  useEffect(() => {
    configureSounds(value);

    function onStorage(event: StorageEvent) {
      if (event.key === storageKey || event.key === null) setValue(readPreferences());
    }

    window.addEventListener("storage", onStorage);

    return () => window.removeEventListener("storage", onStorage);
  }, [value]);

  function onChange(next: SoundPreferences) {
    setValue(next);
    configureSounds(next);
    playSound("toggle");

    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Keep the setting for this session when persistent storage is blocked.
    }
  }

  return <SoundEffectsContext value={{ value, onChange }}>{children}</SoundEffectsContext>;
}

export function SoundEffectsSetting() {
  const settings = use(SoundEffectsContext);

  if (!settings) throw new Error("SoundEffectsSetting requires SoundEffectsProvider");

  return <SoundEffectsControl {...settings} />;
}

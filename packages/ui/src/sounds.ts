import { play, setEnabled, setVolume } from "@anaarsonist/ruido";

export interface SoundPreferences {
  /** Last audible volume, from 1 to 100. */
  volume: number;
  muted: boolean;
  profile: "subtle" | "expressive";
}

export const defaultSoundPreferences: SoundPreferences = {
  volume: 30,
  muted: false,
  profile: "subtle",
};

// Ruido shares one lazy audio context per page. Consumers opt in explicitly.
let enabled = false;
let expressive = false;

export function configureSounds({ volume, muted, profile }: SoundPreferences) {
  enabled = !muted && volume > 0;
  expressive = profile === "expressive";
  setEnabled(enabled);
  setVolume(enabled ? volume / 100 : 0);
}

const expressiveCues = { press: "tap", navigate: "select", back: "close" } as const;

export type PressSound = "tap" | "select" | "open" | "type" | keyof typeof expressiveCues;

export function playSound(cue: PressSound | "toggle" | "success") {
  if (!enabled) return;

  try {
    if (cue === "press" || cue === "navigate" || cue === "back") {
      if (expressive) play(expressiveCues[cue], { emphasis: "subtle", volume: 0.35 });

      return;
    }

    // Ruido's subtle select is a single 21ms tone, easily missed on phone speakers.
    play(cue, {
      emphasis: cue === "select" ? "normal" : "subtle",
      volume: cue === "type" ? 0.25 : 1,
    });
  } catch {
    // An unavailable audio device must never interrupt the action it confirms.
  }
}

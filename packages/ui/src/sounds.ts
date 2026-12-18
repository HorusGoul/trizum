import { play, setEnabled, setVolume } from "@anaarsonist/ruido";

export interface SoundPreferences {
  /** Last audible volume, from 1 to 100. */
  volume: number;
  muted: boolean;
}

// Ruido shares one lazy audio context per page. Consumers opt in explicitly.
let enabled = false;

export function configureSounds({ volume, muted }: SoundPreferences) {
  enabled = !muted && volume > 0;
  setEnabled(enabled);
  setVolume(enabled ? volume / 100 : 0);
}

export function playSound(cue: "toggle" | "select" | "success") {
  if (!enabled) return;

  try {
    play(cue, { emphasis: "subtle" });
  } catch {
    // An unavailable audio device must never interrupt the action it confirms.
  }
}

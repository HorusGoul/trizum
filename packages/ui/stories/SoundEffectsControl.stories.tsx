import type { Meta, StoryObj } from "@storybook/react-vite";
import { useEffect, useState } from "react";
import { Button } from "@trizum/ui/Button";
import { SoundEffectsControl } from "@trizum/ui/SoundEffectsControl";
import { configureSounds, playSound, type SoundPreferences } from "@trizum/ui/sounds";
import { SwitchField } from "@trizum/ui/SwitchField";

const meta = {
  title: "Components/Sound effects",
  component: SoundEffectsControl,
} satisfies Meta<typeof SoundEffectsControl>;

export default meta;

function SoundEffectsExample() {
  const [value, setValue] = useState({ volume: 30, muted: false });
  useEffect(() => {
    configureSounds({ volume: 30, muted: false });

    return () => configureSounds({ volume: 30, muted: true });
  }, []);

  function onChange(next: SoundPreferences) {
    setValue(next);
    configureSounds(next);
    playSound("toggle");
  }

  return (
    <div className="flex flex-col gap-6">
      <SoundEffectsControl value={value} onChange={onChange} />
      <SwitchField label="Toggle example" />
      <Button color="neutral" sound="tap">
        Preview tap
      </Button>
      <Button color="neutral" sound="type">
        Preview calculator key
      </Button>
      <Button color="neutral" onPress={() => playSound("success")}>
        Preview success
      </Button>
    </div>
  );
}

export const Default: StoryObj = { render: () => <SoundEffectsExample /> };

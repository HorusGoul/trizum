import type { ComponentProps } from "react";
import { FloatingHeader } from "@trizum/ui/FloatingHeader";
import { BackButton } from "./BackButton.tsx";

type ScreenHeaderProps = Pick<
  ComponentProps<typeof FloatingHeader>,
  "title" | "titleId" | "ref" | "children" | "subtitle" | "scrollOnMobile"
> & {
  onBackPress?: () => void;
};

export function ScreenHeader({ onBackPress, ...props }: ScreenHeaderProps) {
  return (
    <FloatingHeader
      {...props}
      className="screen-header"
      leading={<BackButton onPress={onBackPress} />}
    />
  );
}

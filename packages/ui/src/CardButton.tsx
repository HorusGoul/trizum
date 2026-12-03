import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { cardClassName } from "./Card.styles.js";
import { useIsHeldOpen } from "./useIsHeldOpen.js";
import { cn } from "./utils.js";

/** A standalone card that performs an action. Use `CardLink` when it navigates. */
export function CardButton({ className, ...props }: ButtonProps) {
  const isHeldOpen = useIsHeldOpen(props.slot);

  return (
    <Button
      className={composeRenderProps(className, (className, state) =>
        cn(
          state.defaultClassName,
          cardClassName({ ...state, isPressed: state.isPressed && !isHeldOpen }),
          className,
        ),
      )}
      {...props}
    />
  );
}

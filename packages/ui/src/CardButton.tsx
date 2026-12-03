import { Button, composeRenderProps, type ButtonProps } from "react-aria-components";
import { cardClassName } from "./Card.styles.js";
import { usePressed } from "./usePressed.js";
import { cn } from "./utils.js";

/** A standalone card that performs an action. Use `CardLink` when it navigates. */
export function CardButton({ className, ...props }: ButtonProps) {
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  return (
    <Button
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, cardClassName({ ...state, isPressing }), className),
      )}
      {...props}
      onPressChange={onPressChange}
    />
  );
}

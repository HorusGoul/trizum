import { composeRenderProps, Link, type LinkProps } from "react-aria-components";
import { cardClassName } from "./Card.styles.js";
import { usePressed } from "./usePressed.js";
import { cn } from "./utils.js";

/** A standalone card that navigates inside the app. Use a native anchor for external URLs. */
export function CardLink({ className, ...props }: LinkProps) {
  const [isPressing, onPressChange] = usePressed(props.onPressChange);

  return (
    <Link
      className={composeRenderProps(className, (className, state) =>
        cn(state.defaultClassName, cardClassName({ ...state, isPressing }), className),
      )}
      {...props}
      onPressChange={onPressChange}
    />
  );
}
